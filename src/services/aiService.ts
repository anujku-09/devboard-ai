import { z } from "zod";
import { supabase } from "../lib/supabase";
import { isDateOverdue } from "../utils/time";
import type {
    AiNextTaskItem,
    AiProductivityInsight,
    AiProjectHealth,
    AiSuggestedTask,
    AiTaskSuggestion,
    AiTaskSuggestionBatch,
} from "../types/ai";
import type { Project } from "../types/project";
import type { Task } from "../types/task";

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 Hours Cache TTL
const CACHE_PREFIX = "devboard_ai_";
const CLIENT_TIMEOUT_MS = 12_000;

interface CachedPayload<T> {
    timestamp: number;
    data: T;
}

const inFlightRequests = new Map<string, Promise<unknown>>();

const taskPrioritySchema = z.enum(["Low", "Medium", "High"]);

const breakdownSchema = z.array(
    z.object({
        title: z.string().min(1),
        description: z.string().default(""),
        priority: taskPrioritySchema.default("Medium"),
    })
).min(1);

const suggestionBatchSchema = z.object({
    summary: z.string().min(1),
    tasks: z.array(
        z.object({
            id: z.string().min(1),
            title: z.string().min(1),
            description: z.string().default(""),
            priority: taskPrioritySchema.default("Medium"),
            reasoning: z.string().optional(),
            recommendedNextSteps: z.array(z.string()).optional(),
        })
    ).min(1),
});

const projectHealthSchema = z.object({
    healthScore: z.number().min(0).max(100).transform((n) => Math.round(n)),
    status: z.enum(["Healthy", "Needs Attention", "At Risk"]),
    summary: z.string().min(1),
    keyRisks: z.array(z.string()).default([]),
    recommendations: z.array(z.string()).default([]),
});

const productivityInsightSchema = z.object({
    velocityLevel: z.enum(["Accelerating", "Steady", "Blocked", "Starting Out"]),
    summary: z.string().min(1),
    keyAchievements: z.array(z.string()).default([]),
    optimizationTips: z.array(z.string()).default([]),
});

const projectMetadataSchema = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    status: z.enum(["Active", "Completed", "On Hold"]).default("Active"),
    progress: z.number().min(0).max(100).transform((n) => Math.round(n)),
});

const taskMetadataSchema = z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    priority: taskPrioritySchema.default("Medium"),
    suggestedDueDateDays: z.number().min(1).max(30).transform((n) => Math.round(n)),
});

export function getCachedAiResponse<T>(cacheKey: string, ttlMs: number = DEFAULT_TTL_MS): T | null {
    try {
        const fullKey = `${CACHE_PREFIX}${cacheKey}`;
        const raw = localStorage.getItem(fullKey);
        if (raw) {
            const parsed: CachedPayload<T> = JSON.parse(raw);
            if (Date.now() - parsed.timestamp <= ttlMs) {
                return parsed.data;
            }
        }
    } catch (e) {
        console.warn("Failed to read from persistent AI cache:", e);
    }
    return null;
}

export function invalidateAiCache(cacheKey: string): void {
    try {
        localStorage.removeItem(`${CACHE_PREFIX}${cacheKey}`);
    } catch {
        // Ignore storage errors
    }
}

export function getAiCacheStats(): { entries: number } {
    try {
        let entries = 0;
        for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (key?.startsWith(CACHE_PREFIX)) {
                entries += 1;
            }
        }
        return { entries };
    } catch {
        return { entries: 0 };
    }
}

export function clearAllAiCache(): number {
    try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
            const key = localStorage.key(i);
            if (key?.startsWith(CACHE_PREFIX)) {
                keysToRemove.push(key);
            }
        }
        for (const key of keysToRemove) {
            localStorage.removeItem(key);
        }
        return keysToRemove.length;
    } catch {
        return 0;
    }
}

export async function cacheAiResponse<T>(
    cacheKey: string,
    fetcher: () => Promise<T>,
    forceRefresh: boolean = false,
    ttlMs: number = DEFAULT_TTL_MS
): Promise<T> {
    const fullKey = `${CACHE_PREFIX}${cacheKey}`;

    if (!forceRefresh) {
        const cached = getCachedAiResponse<T>(cacheKey, ttlMs);
        if (cached !== null) {
            return cached;
        }
    }

    const existingInFlight = inFlightRequests.get(fullKey) as Promise<T> | undefined;
    if (existingInFlight) {
        return existingInFlight;
    }

    const promise = (async () => {
        const freshData = await fetcher();
        try {
            const payload: CachedPayload<T> = {
                timestamp: Date.now(),
                data: freshData,
            };
            localStorage.setItem(fullKey, JSON.stringify(payload));
        } catch (e) {
            console.warn("Failed to write to persistent AI cache:", e);
        }
        return freshData;
    })().finally(() => {
        inFlightRequests.delete(fullKey);
    });

    inFlightRequests.set(fullKey, promise);
    return promise;
}

async function callGeminiProxy<T>(
    action:
        | "breakdown"
        | "suggestNextTasks"
        | "projectHealth"
        | "productivityInsights"
        | "projectMetadata"
        | "taskMetadata",
    payload: Record<string, unknown>,
    schema: z.ZodType<T>
): Promise<T> {
    const {
        data: { session },
    } = await supabase.auth.getSession();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

    try {
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
        };
        if (session?.access_token) {
            headers.Authorization = `Bearer ${session.access_token}`;
        }

        const response = await fetch("/api/gemini", {
            method: "POST",
            headers,
            body: JSON.stringify({ action, payload }),
            signal: controller.signal,
        });

        const json = (await response.json().catch(() => null)) as { data?: unknown; error?: string } | null;
        if (!response.ok || !json || json.data === undefined) {
            throw new Error(json?.error || `AI proxy request failed (${response.status})`);
        }

        return schema.parse(json.data);
    } finally {
        clearTimeout(timer);
    }
}

// -----------------------------------------------------------------------------
// Deterministic Heuristic Fallbacks (Zero-Downtime Demo Failsafe)
// -----------------------------------------------------------------------------

function buildHeuristicBreakdown(projectName: string, projectDescription: string): AiSuggestedTask[] {
    const context = projectDescription.trim() || projectName;
    return [
        {
            title: `Define architecture & data model for ${projectName}`,
            description: `Document core entities, API contracts, and security boundaries for ${context.slice(0, 120)}.`,
            priority: "High",
        },
        {
            title: "Implement authentication & role-based access control",
            description: "Enforce session validation, route guards, and owner/collaborator permissions across queries.",
            priority: "High",
        },
        {
            title: "Build primary workspace CRUD & state management",
            description: "Implement validated forms, optimistic UI updates, and error handling for core resources.",
            priority: "High",
        },
        {
            title: "Integrate external APIs & rate-limit resilience",
            description: "Add response caching, timeout guards, and graceful fallback states for third-party APIs.",
            priority: "Medium",
        },
        {
            title: "Add verification tests & production build checks",
            description: "Verify TypeScript strictness, end-to-end user flows, and responsive layouts before release.",
            priority: "Medium",
        },
    ];
}

function buildHeuristicNextTasks(
    tasks: Task[],
    projectName: string,
    recentCommitMessages: string[],
    repoConnected: boolean
): AiTaskSuggestionBatch {
    const uncompleted = tasks.filter((t) => t.status !== "Completed");
    if (uncompleted.length > 0) {
        const weight = { High: 3, Medium: 2, Low: 1 };
        const prioritized = [...uncompleted]
            .sort((a, b) => {
                const statusDiff = (a.status === "In Progress" ? 1 : 0) - (b.status === "In Progress" ? 1 : 0);
                if (statusDiff !== 0) return -statusDiff;
                return weight[b.priority] - weight[a.priority];
            })
            .slice(0, 3);

        return {
            summary: `Heuristic sprint prioritization for ${projectName}: focusing on ${prioritized.length} highest-impact backlog item(s).`,
            tasks: prioritized.map((t) => ({
                id: t.id,
                title: t.title,
                description: t.description || "Execute prioritized backlog deliverable.",
                priority: t.priority,
                reasoning: t.status === "In Progress"
                    ? "Already in progress — finishing active work reduces WIP."
                    : `${t.priority} priority item in active backlog.`,
                isNewInferredTask: false,
            })),
        };
    }

    const latestCommit = recentCommitMessages[0] || "";
    const inferred: AiNextTaskItem[] = [
        {
            id: "inferred-heuristic-1",
            title: latestCommit ? `Add tests & verification for "${latestCommit.slice(0, 50)}"` : `Audit core workflows for ${projectName}`,
            description: repoConnected
                ? "Follow up recent commit activity with regression checks, edge-case validation, and error handling."
                : "Establish baseline validation and acceptance criteria for the first milestone.",
            priority: "High",
            reasoning: latestCommit
                ? `Derived directly from latest commit: "${latestCommit}"`
                : "Essential next milestone derived from project configuration.",
            isNewInferredTask: true,
        },
        {
            id: "inferred-heuristic-2",
            title: "Harden API error states & loading skeletons",
            description: "Ensure network timeouts, 429 rate limits, and empty states render actionable UI feedback.",
            priority: "Medium",
            reasoning: "Improves reliability across live client and API interactions.",
            isNewInferredTask: true,
        },
        {
            id: "inferred-heuristic-3",
            title: "Review deployment & security checklist",
            description: "Verify environment secrets, database RLS policies, and production bundle health.",
            priority: "Medium",
            reasoning: "Prepares the current milestone for production release.",
            isNewInferredTask: true,
        },
    ];

    return {
        summary: `Heuristic milestone plan for ${projectName} based on ${recentCommitMessages.length} recent commit(s) and workspace state.`,
        tasks: inferred,
    };
}

function buildHeuristicProjectHealth(
    project: Project,
    tasks: Task[],
    repoConnected: boolean,
    collaboratorsCount: number
): AiProjectHealth {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === "Completed").length;
    const highPending = tasks.filter((t) => t.priority === "High" && t.status !== "Completed").length;
    const overdueCount = tasks.filter((t) => isDateOverdue(t.dueDate, t.status)).length;

    const progress = total > 0 ? Math.round((completed / total) * 100) : project.progress;
    let score = 65 + Math.round(progress * 0.25) + (repoConnected ? 10 : 0);
    score -= overdueCount * 10 + highPending * 4;
    score = Math.max(20, Math.min(98, score));

    const status: AiProjectHealth["status"] =
        score >= 75 ? "Healthy" : score >= 50 ? "Needs Attention" : "At Risk";

    const keyRisks: string[] = [];
    if (overdueCount > 0) keyRisks.push(`${overdueCount} overdue task(s) need immediate re-prioritization.`);
    if (highPending > 0) keyRisks.push(`${highPending} high-priority task(s) remain uncompleted.`);
    if (!repoConnected) keyRisks.push("No GitHub repository linked for commit and PR traceability.");
    if (keyRisks.length === 0) keyRisks.push("Maintain test coverage as remaining tasks move to completion.");

    const recommendations: string[] = [];
    if (highPending > 0) recommendations.push("Focus active sprint capacity on clearing High-priority backlog items.");
    if (!repoConnected) recommendations.push("Connect a GitHub repository in Project Details to track commit velocity.");
    if (collaboratorsCount <= 1) recommendations.push("Invite team reviewers or contributors to distribute workload.");
    if (recommendations.length === 0) recommendations.push("Continue steady cadence and link PRs to active Kanban tasks.");

    return {
        healthScore: score,
        status,
        summary: `${project.name} is at ${progress}% completion (${completed}/${total} tasks) with ${highPending} high-priority open item(s) and ${overdueCount} overdue.`,
        keyRisks: keyRisks.slice(0, 3),
        recommendations: recommendations.slice(0, 3),
    };
}

function buildHeuristicProductivityInsight(
    tasks: Task[],
    projects: Project[],
    githubUsername?: string | null
): AiProductivityInsight {
    const completed = tasks.filter((t) => t.status === "Completed");
    const inProgress = tasks.filter((t) => t.status === "In Progress");
    const highPending = tasks.filter((t) => t.priority === "High" && t.status !== "Completed");

    let velocityLevel: AiProductivityInsight["velocityLevel"] = "Starting Out";
    if (completed.length >= 5 || (tasks.length > 0 && completed.length / tasks.length >= 0.5)) {
        velocityLevel = "Accelerating";
    } else if (inProgress.length > 0 || completed.length > 0) {
        velocityLevel = highPending.length > 5 && inProgress.length === 0 ? "Blocked" : "Steady";
    }

    return {
        velocityLevel,
        summary: `Tracking ${projects.length} project(s) and ${tasks.length} task(s) with ${completed.length} completed and ${inProgress.length} actively in progress.`,
        keyAchievements: [
            `Completed ${completed.length} deliverable(s) across ${projects.length} active workspace project(s).`,
            githubUsername ? `GitHub integration active as @${githubUsername}.` : "Workspace task board and progress reconciliation active.",
        ],
        optimizationTips: [
            highPending.length > 0
                ? `Prioritize ${highPending.length} remaining High-priority task(s) before pulling new backlog work.`
                : "Break upcoming milestones into scoped Todo items with target due dates.",
            inProgress.length > 3
                ? "Limit In Progress tasks to 2–3 items to avoid context switching."
                : "Link open GitHub PRs directly to Kanban cards for end-to-end traceability.",
        ],
    };
}

// -----------------------------------------------------------------------------
// Public AI Service Methods
// -----------------------------------------------------------------------------

export async function generateProjectBreakdown(
    projectName: string,
    projectDescription: string,
    forceRefresh: boolean = false
): Promise<AiSuggestedTask[]> {
    const cacheKey = `breakdown_${projectName.replace(/\s+/g, "_")}`;

    return cacheAiResponse(
        cacheKey,
        async () => {
            try {
                return await callGeminiProxy(
                    "breakdown",
                    { projectName, projectDescription },
                    breakdownSchema
                );
            } catch (err) {
                console.warn("[AI Fallback] Using heuristic project breakdown:", err);
                return buildHeuristicBreakdown(projectName, projectDescription);
            }
        },
        forceRefresh
    );
}

export async function suggestNextTasksBatch(
    tasks: Task[],
    projectName: string,
    recentCommitMessages: string[] = [],
    forceRefresh: boolean = false,
    collaboratorsCount: number = 1,
    projectDescription: string = "",
    repoConnected: boolean = false,
    projectId?: string
): Promise<AiTaskSuggestionBatch> {
    const uncompleted = tasks.filter((t) => t.status !== "Completed");
    if (
        uncompleted.length === 0 &&
        !repoConnected &&
        recentCommitMessages.length === 0 &&
        (!projectDescription || projectDescription.trim().length <= 5)
    ) {
        throw new Error(
            "No tasks found. Please add tasks to this project or connect a GitHub repository so AI can inspect your recent commit history and recommend what to build next."
        );
    }

    const cacheKey = projectId ? `suggestion_${projectId}` : `suggestion_${projectName.replace(/\s+/g, "_")}`;
    const isInferredMode = uncompleted.length === 0;

    return cacheAiResponse(
        cacheKey,
        async () => {
            try {
                const parsed = await callGeminiProxy(
                    "suggestNextTasks",
                    {
                        projectName,
                        projectDescription,
                        collaboratorsCount,
                        repoConnected,
                        recentCommitMessages: recentCommitMessages.slice(0, 15),
                        uncompletedTasks: uncompleted.slice(0, 15).map((t) => ({
                            id: t.id,
                            title: t.title,
                            priority: t.priority,
                            status: t.status,
                            description: t.description,
                        })),
                    },
                    suggestionBatchSchema
                );

                return {
                    summary: parsed.summary,
                    tasks: parsed.tasks.map((t, idx) => ({
                        ...t,
                        id: t.id || `inferred-${idx + 1}`,
                        isNewInferredTask: isInferredMode,
                    })),
                };
            } catch (err) {
                console.warn("[AI Fallback] Using heuristic next-task suggestions:", err);
                return buildHeuristicNextTasks(tasks, projectName, recentCommitMessages, repoConnected);
            }
        },
        forceRefresh
    );
}

export async function suggestNextTask(
    tasks: Task[],
    projectName: string,
    recentCommitMessages: string[] = [],
    forceRefresh: boolean = false,
    collaboratorsCount: number = 1,
    projectDescription: string = "",
    repoConnected: boolean = false,
    projectId?: string
): Promise<AiTaskSuggestion> {
    const batch = await suggestNextTasksBatch(
        tasks,
        projectName,
        recentCommitMessages,
        forceRefresh,
        collaboratorsCount,
        projectDescription,
        repoConnected,
        projectId
    );

    const first = batch.tasks[0];
    if (!first) {
        throw new Error("No tasks suggested.");
    }

    return {
        suggestedTaskId: first.id,
        suggestedTaskTitle: first.title,
        suggestedTaskDescription: first.description,
        priority: first.priority,
        isNewInferredTask: first.isNewInferredTask,
        reasoning: first.reasoning || batch.summary,
        recommendedNextSteps: first.recommendedNextSteps || [],
    };
}

export async function analyzeProjectHealth(
    project: Project,
    tasks: Task[],
    repoConnected: boolean = false,
    forceRefresh: boolean = false,
    collaboratorsCount: number = 1,
    linkedGithubCount: number = 0
): Promise<AiProjectHealth> {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === "Completed").length;
    const effectiveProgress = totalTasks > 0
        ? Math.round((completedTasks / totalTasks) * 100)
        : project.progress;

    const cacheKey = `health_${project.id}`;

    return cacheAiResponse(
        cacheKey,
        async () => {
            const highPriorityCount = tasks.filter((t) => t.priority === "High" && t.status !== "Completed").length;
            const inProgressCount = tasks.filter((t) => t.status === "In Progress").length;
            const taskSnapshot = tasks
                .slice(0, 12)
                .map((t) => `- [${t.status}] (${t.priority} priority) ${t.title}`);

            try {
                return await callGeminiProxy(
                    "projectHealth",
                    {
                        projectName: project.name,
                        projectStatus: project.status,
                        effectiveProgress,
                        totalTasks,
                        completedTasks,
                        inProgressCount,
                        highPriorityCount,
                        collaboratorsCount,
                        repoConnected,
                        linkedGithubCount,
                        taskSnapshot,
                    },
                    projectHealthSchema
                );
            } catch (err) {
                console.warn("[AI Fallback] Using heuristic project health diagnostic:", err);
                return buildHeuristicProjectHealth(project, tasks, repoConnected, collaboratorsCount);
            }
        },
        forceRefresh
    );
}

export async function generateProductivityInsights(
    tasks: Task[],
    projects: Project[],
    githubUsername?: string | null,
    forceRefresh: boolean = false
): Promise<AiProductivityInsight> {
    const cacheKey = "productivity";

    return cacheAiResponse(
        cacheKey,
        async () => {
            const completedTasks = tasks.filter((t) => t.status === "Completed");
            const inProgressTasks = tasks.filter((t) => t.status === "In Progress");
            const todoTasks = tasks.filter((t) => t.status === "Todo");
            const highPriorityPending = tasks.filter((t) => t.priority === "High" && t.status !== "Completed").length;

            try {
                return await callGeminiProxy(
                    "productivityInsights",
                    {
                        githubUsername,
                        totalProjects: projects.length,
                        totalTasks: tasks.length,
                        completedCount: completedTasks.length,
                        inProgressCount: inProgressTasks.length,
                        todoCount: todoTasks.length,
                        highPriorityPending,
                        recentCompleted: completedTasks.slice(0, 5).map((t) => t.title),
                        currentInProgress: inProgressTasks.slice(0, 5).map((t) => t.title),
                    },
                    productivityInsightSchema
                );
            } catch (err) {
                console.warn("[AI Fallback] Using heuristic productivity insights:", err);
                return buildHeuristicProductivityInsight(tasks, projects, githubUsername);
            }
        },
        forceRefresh
    );
}

export interface AiProjectMetadata {
    name: string;
    description: string;
    status: "Active" | "Completed" | "On Hold";
    progress: number;
}

export async function generateProjectMetadata(
    identifier: string,
    existingDescription?: string
): Promise<AiProjectMetadata> {
    try {
        return await callGeminiProxy(
            "projectMetadata",
            { identifier, existingDescription },
            projectMetadataSchema
        );
    } catch (err) {
        console.warn("[AI Fallback] Using heuristic project metadata:", err);
        const formatted = identifier
            .replace(/[-_]/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase())
            .trim() || "New Software Project";
        return {
            name: formatted,
            description: existingDescription?.trim() || `${formatted} workspace tracking deliverables, team collaboration, and repository milestones.`,
            status: "Active",
            progress: 15,
        };
    }
}

export interface AiTaskMetadata {
    title: string;
    description: string;
    priority: "Low" | "Medium" | "High";
    suggestedDueDateDays: number;
}

export async function generateTaskMetadata(
    titleInput: string,
    projectContext?: string
): Promise<AiTaskMetadata> {
    try {
        return await callGeminiProxy(
            "taskMetadata",
            { titleInput, projectContext },
            taskMetadataSchema
        );
    } catch (err) {
        console.warn("[AI Fallback] Using heuristic task metadata:", err);
        const cleanTitle = titleInput.trim() || "Implement Core Module";
        return {
            title: cleanTitle,
            description: `Implement ${cleanTitle}${projectContext ? ` for ${projectContext}` : ""} with input validation, error handling, and build verification.`,
            priority: "Medium",
            suggestedDueDateDays: 5,
        };
    }
}
