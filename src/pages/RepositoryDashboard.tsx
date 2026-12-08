import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
    ArrowLeft,
    ExternalLink,
    GitBranch,
    GitCommit,
    GitMerge,
    GitPullRequest,
    GitPullRequestClosed,
    GitPullRequestDraft,
    CircleDot,
    CheckCircle2,
    Lock,
    RefreshCw,
    Search,
    Plus,
    Users,
} from "lucide-react";

import { getProjectById } from "../services/projectService";
import { useAuth } from "../hooks/useAuth";
import { useTasks } from "../hooks/useTasks";
import { useToast } from "../hooks/useToast";
import { useProjectRole } from "../hooks/useProjectRole";
import { useRepositoryConnection } from "../hooks/useRepositoryConnection";
import { useGithubCommits } from "../hooks/useGithubCommits";
import { useGithubPullRequests } from "../hooks/useGithubPullRequests";
import { useGithubIssues } from "../hooks/useGithubIssues";
import { formatRelativeTime } from "../utils/time";
import type { Project } from "../types/project";
import type { GithubIssue, GithubPullRequest, PullRequestState } from "../types/github";

const pullRequestStateConfig: Record<PullRequestState, { label: string; accent: string; icon: typeof GitPullRequest }> = {
    open: { label: "Open", accent: "bg-signal/10 text-signal", icon: GitPullRequest },
    draft: { label: "Draft", accent: "bg-slate-500/10 text-slate-500 dark:text-slate-400", icon: GitPullRequestDraft },
    merged: { label: "Merged", accent: "bg-purple-500/10 text-purple-400", icon: GitMerge },
    closed: { label: "Closed", accent: "bg-danger/10 text-danger", icon: GitPullRequestClosed },
};

type RepoTab = "commits" | "pulls" | "issues";

function RepositoryDashboard() {
    const { projectId } = useParams();
    const { user } = useAuth();
    const { showToast } = useToast();
    const { tasks, taskLinks, createTask, linkTaskToGithub } = useTasks();

    const [project, setProject] = useState<Project | null>(null);
    const [projectLoading, setProjectLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<RepoTab>("commits");
    const [searchQuery, setSearchQuery] = useState("");
    const [creatingKey, setCreatingKey] = useState<string | null>(null);

    const { connection, loading: connectionLoading } = useRepositoryConnection(projectId);
    const { commits, loading: commitsLoading, error: commitsError, refresh: refreshCommits } = useGithubCommits(connection);
    const {
        pullRequests,
        loading: pullRequestsLoading,
        error: pullRequestsError,
        refresh: refreshPullRequests,
    } = useGithubPullRequests(connection);
    const {
        issues,
        loading: issuesLoading,
        error: issuesError,
        refresh: refreshIssues,
    } = useGithubIssues(connection);

    const { canMutateTasks } = useProjectRole(project);

    useEffect(() => {
        async function loadProject() {
            if (!projectId) {
                setProjectLoading(false);
                return;
            }

            try {
                setProjectLoading(true);
                const data = await getProjectById(projectId);
                setProject(data);
            } catch (err) {
                console.error(err);
            } finally {
                setProjectLoading(false);
            }
        }

        void loadProject();
    }, [projectId]);

    // Map already-linked GitHub numbers inside this project so we avoid duplicate tasks
    const linkedKeys = useMemo(() => {
        const set = new Set<string>();
        const projectTaskIds = new Set(tasks.filter((t) => t.projectId === projectId).map((t) => t.id));
        for (const link of Object.values(taskLinks)) {
            if (projectTaskIds.has(link.taskId)) {
                set.add(`${link.linkType}-${link.number}`);
            }
        }
        return set;
    }, [tasks, taskLinks, projectId]);

    const contributors = useMemo(() => {
        const map = new Map<string, { name: string; avatar: string | null; count: number }>();
        for (const c of commits) {
            const key = (c.authorLogin || c.authorName).toLowerCase();
            const existing = map.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                map.set(key, {
                    name: c.authorLogin ? `@${c.authorLogin}` : c.authorName,
                    avatar: c.authorAvatarUrl,
                    count: 1,
                });
            }
        }
        return Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 5);
    }, [commits]);

    const openPrCount = useMemo(
        () => pullRequests.filter((p) => p.state === "open" || p.state === "draft").length,
        [pullRequests]
    );
    const mergedPrCount = useMemo(
        () => pullRequests.filter((p) => p.state === "merged").length,
        [pullRequests]
    );
    const openIssueCount = useMemo(
        () => issues.filter((i) => i.state === "open").length,
        [issues]
    );

    const q = searchQuery.trim().toLowerCase();

    const filteredCommits = useMemo(() => {
        if (!q) return commits;
        return commits.filter(
            (c) =>
                c.message.toLowerCase().includes(q) ||
                c.authorName.toLowerCase().includes(q) ||
                (c.authorLogin?.toLowerCase().includes(q) ?? false) ||
                c.sha.toLowerCase().includes(q)
        );
    }, [commits, q]);

    const filteredPRs = useMemo(() => {
        if (!q) return pullRequests;
        return pullRequests.filter(
            (pr) =>
                pr.title.toLowerCase().includes(q) ||
                pr.authorLogin.toLowerCase().includes(q) ||
                String(pr.number).includes(q)
        );
    }, [pullRequests, q]);

    const filteredIssues = useMemo(() => {
        if (!q) return issues;
        return issues.filter(
            (iss) =>
                iss.title.toLowerCase().includes(q) ||
                iss.authorLogin.toLowerCase().includes(q) ||
                String(iss.number).includes(q) ||
                iss.labels.some((l) => l.name.toLowerCase().includes(q))
        );
    }, [issues, q]);

    async function handleCreateTaskFromItem(
        linkType: "issue" | "pull_request",
        item: GithubIssue | GithubPullRequest
    ) {
        if (!projectId || !user?.id || !canMutateTasks) return;
        const key = `${linkType}-${item.number}`;
        setCreatingKey(key);
        try {
            const isIssue = linkType === "issue";
            const issueObj = isIssue ? (item as GithubIssue) : null;
            const isHigh = issueObj?.labels.some((l) =>
                ["bug", "critical", "urgent", "high", "security"].some((k) =>
                    l.name.toLowerCase().includes(k)
                )
            );

            const created = await createTask({
                projectId,
                userId: user.id,
                title: item.title,
                description:
                    issueObj?.body?.slice(0, 300) ||
                    `Tracked from GitHub ${isIssue ? "Issue" : "PR"} #${item.number} (${item.htmlUrl})`,
                status: linkType === "pull_request" && item.state === "merged" ? "Completed" : "In Progress",
                priority: isHigh ? "High" : "Medium",
                dueDate: null,
            });

            await linkTaskToGithub(created.id, linkType, {
                number: item.number,
                title: item.title,
                state: item.state,
                htmlUrl: item.htmlUrl,
            });

            showToast(`Created & linked task to #${item.number}`, "success");
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to create task", "error");
        } finally {
            setCreatingKey(null);
        }
    }

    async function handleRefreshAll() {
        await Promise.all([
            refreshCommits(true),
            refreshPullRequests(true),
            refreshIssues(true),
        ]);
    }

    const loading = projectLoading || connectionLoading;
    const anyRefreshing = commitsLoading || pullRequestsLoading || issuesLoading;

    return (
        <div className="space-y-4 sm:space-y-6 max-w-full overflow-hidden">
            <div className="flex items-center justify-between gap-2">
                <Link
                    to={`/projects/${projectId}`}
                    className="inline-flex md:hidden items-center text-xs font-semibold text-ember hover:underline shrink-0"
                >
                    <ArrowLeft size={14} className="mr-1" />
                    <span>Back to Project</span>
                </Link>

                <p className="hidden md:block text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {project?.name ? `${project.name} Repository` : "Repository"}
                </p>
                <span className="text-[11px] text-slate-400">
                    Live Commit, PR & Issue Intelligence
                </span>
            </div>

            {loading ? (
                <div className="h-64 rounded-2xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
            ) : !connection ? (
                <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-6 sm:p-8 text-center space-y-3">
                    <div className="mx-auto w-fit p-3 rounded-full bg-ember/10 text-ember">
                        <GitBranch size={24} />
                    </div>
                    <p className="font-semibold text-slate-700 dark:text-slate-200 text-xs sm:text-sm">
                        No repository connected
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                        Connect a GitHub repository from the project page to see its activity here.
                    </p>
                    <Link
                        to={`/projects/${projectId}`}
                        className="inline-flex items-center text-xs sm:text-sm font-medium text-ember hover:underline"
                    >
                        Go to project
                    </Link>
                </div>
            ) : (
                <>
                    {/* Repository Header & Top Contributors */}
                    <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs space-y-4 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="p-2 rounded-xl bg-signal/10 text-signal shrink-0">
                                    <GitBranch size={18} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="font-semibold text-slate-800 dark:text-slate-100 text-xs sm:text-sm truncate flex items-center gap-1.5">
                                        {connection.fullName}
                                        {connection.private && (
                                            <Lock size={12} className="text-slate-400 shrink-0" />
                                        )}
                                    </p>
                                    <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                                        Default branch: {connection.defaultBranch}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => void handleRefreshAll()}
                                    disabled={anyRefreshing}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
                                >
                                    <RefreshCw size={14} className={anyRefreshing ? "animate-spin" : ""} />
                                    <span>Sync</span>
                                </button>

                                <a
                                    href={connection.htmlUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-white/10 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                                >
                                    <ExternalLink size={15} />
                                    <span>GitHub</span>
                                </a>
                            </div>
                        </div>

                        {/* Quick Summary Counters */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 pt-1">
                            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5">
                                <p className="text-[10px] uppercase font-semibold text-slate-400">Recent Commits</p>
                                <p className="text-base sm:text-lg font-bold font-mono text-slate-900 dark:text-white">{commits.length}</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5">
                                <p className="text-[10px] uppercase font-semibold text-slate-400">Open PRs</p>
                                <p className="text-base sm:text-lg font-bold font-mono text-signal">{openPrCount}</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5">
                                <p className="text-[10px] uppercase font-semibold text-slate-400">Merged PRs</p>
                                <p className="text-base sm:text-lg font-bold font-mono text-purple-400">{mergedPrCount}</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5">
                                <p className="text-[10px] uppercase font-semibold text-slate-400">Open Issues</p>
                                <p className="text-base sm:text-lg font-bold font-mono text-ember">{openIssueCount}</p>
                            </div>
                        </div>

                        {/* Active Commit Contributors */}
                        {contributors.length > 0 && (
                            <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-200/60 dark:border-white/10">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-1">
                                    <Users size={12} />
                                    <span>Top Contributors:</span>
                                </span>
                                {contributors.map((c) => (
                                    <span
                                        key={c.name}
                                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised text-[11px] font-medium text-slate-700 dark:text-slate-200"
                                    >
                                        {c.avatar && (
                                            <img src={c.avatar} alt={c.name} className="h-4 w-4 rounded-full" />
                                        )}
                                        <span>{c.name}</span>
                                        <span className="text-[10px] font-mono text-slate-400">({c.count})</span>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Tab Switcher & Search */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={() => setActiveTab("commits")}
                                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    activeTab === "commits"
                                        ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                                        : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                }`}
                            >
                                <GitCommit size={13} />
                                <span>Commits ({commits.length})</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("pulls")}
                                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    activeTab === "pulls"
                                        ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                                        : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                }`}
                            >
                                <GitPullRequest size={13} />
                                <span>PRs ({pullRequests.length})</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("issues")}
                                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    activeTab === "issues"
                                        ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                                        : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                }`}
                            >
                                <CircleDot size={13} />
                                <span>Issues ({issues.length})</span>
                            </button>
                        </div>

                        <div className="relative sm:w-64">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder={`Search ${activeTab}...`}
                                className="w-full pl-9 pr-3 py-1.5 sm:py-2 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-ember focus:ring-2 focus:ring-ember/20"
                            />
                        </div>
                    </div>

                    {/* Tab Content */}
                    <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs min-w-0">
                        {activeTab === "commits" && (
                            <>
                                {commitsLoading ? (
                                    <div className="space-y-2">
                                        {Array.from({ length: 4 }).map((_, index) => (
                                            <div key={index} className="h-12 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
                                        ))}
                                    </div>
                                ) : commitsError ? (
                                    <p className="text-xs sm:text-sm text-danger">{commitsError}</p>
                                ) : filteredCommits.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                                        No commits match your view.
                                    </div>
                                ) : (
                                    <ul className="space-y-2">
                                        <AnimatePresence mode="popLayout">
                                            {filteredCommits.map((commit) => (
                                                <motion.li
                                                    key={commit.sha}
                                                    initial={{ opacity: 0, y: 4 }}
                                                    animate={{ opacity: 1, y: 0 }}
                                                    exit={{ opacity: 0 }}
                                                    transition={{ duration: 0.18 }}
                                                >
                                                    <a
                                                        href={commit.htmlUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 sm:p-3 hover:border-ember/50 hover:bg-ember/5 transition-colors min-w-0"
                                                    >
                                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                            {commit.authorAvatarUrl ? (
                                                                <img
                                                                    src={commit.authorAvatarUrl}
                                                                    alt={commit.authorName}
                                                                    className="h-7 w-7 rounded-full shrink-0"
                                                                />
                                                            ) : (
                                                                <span className="h-7 w-7 rounded-full bg-slate-200 dark:bg-white/10 flex items-center justify-center text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                                                                    {commit.authorName.charAt(0).toUpperCase()}
                                                                </span>
                                                            )}

                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                                                                    {commit.message}
                                                                </p>
                                                                <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                                                                    {commit.authorLogin ? `@${commit.authorLogin}` : commit.authorName}
                                                                    {commit.date && ` · ${formatRelativeTime(commit.date)}`}
                                                                </p>
                                                            </div>
                                                        </div>

                                                        <span className="text-[10px] sm:text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0 font-semibold bg-slate-200/60 dark:bg-white/10 px-2 py-0.5 rounded">
                                                            {commit.sha.slice(0, 7)}
                                                        </span>
                                                    </a>
                                                </motion.li>
                                            ))}
                                        </AnimatePresence>
                                    </ul>
                                )}
                            </>
                        )}

                        {activeTab === "pulls" && (
                            <>
                                {pullRequestsLoading ? (
                                    <div className="space-y-2">
                                        {Array.from({ length: 4 }).map((_, index) => (
                                            <div key={index} className="h-12 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
                                        ))}
                                    </div>
                                ) : pullRequestsError ? (
                                    <p className="text-xs sm:text-sm text-danger">{pullRequestsError}</p>
                                ) : filteredPRs.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                                        No pull requests match your view.
                                    </div>
                                ) : (
                                    <ul className="space-y-2">
                                        {filteredPRs.map((pr) => {
                                            const config = pullRequestStateConfig[pr.state];
                                            const StateIcon = config.icon;
                                            const key = `pull_request-${pr.number}`;
                                            const alreadyLinked = linkedKeys.has(key);

                                            return (
                                                <li
                                                    key={pr.id}
                                                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-3 min-w-0"
                                                >
                                                    <a
                                                        href={pr.htmlUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="flex items-center gap-2.5 min-w-0 flex-1 group"
                                                    >
                                                        <span className={`p-1.5 rounded-xl shrink-0 ${config.accent}`}>
                                                            <StateIcon size={15} />
                                                        </span>
                                                        <div className="min-w-0 flex-1">
                                                            <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-ember truncate transition-colors">
                                                                {pr.title}
                                                            </p>
                                                            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                                                                #{pr.number} by @{pr.authorLogin} · {formatRelativeTime(pr.updatedAt)}
                                                            </p>
                                                        </div>
                                                    </a>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap ${config.accent}`}>
                                                            {config.label}
                                                        </span>

                                                        {alreadyLinked ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-signal/10 text-signal text-[11px] font-semibold">
                                                                <CheckCircle2 size={12} />
                                                                <span>Linked</span>
                                                            </span>
                                                        ) : canMutateTasks ? (
                                                            <button
                                                                type="button"
                                                                disabled={creatingKey === key}
                                                                onClick={() => void handleCreateTaskFromItem("pull_request", pr)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-ember/30 bg-ember/10 text-ember hover:bg-ember/20 text-[11px] font-semibold transition-colors disabled:opacity-50"
                                                            >
                                                                <Plus size={12} />
                                                                <span>{creatingKey === key ? "Adding..." : "Create Task"}</span>
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </>
                        )}

                        {activeTab === "issues" && (
                            <>
                                {issuesLoading ? (
                                    <div className="space-y-2">
                                        {Array.from({ length: 4 }).map((_, index) => (
                                            <div key={index} className="h-12 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
                                        ))}
                                    </div>
                                ) : issuesError ? (
                                    <p className="text-xs sm:text-sm text-danger">{issuesError}</p>
                                ) : filteredIssues.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                                        No issues match your view.
                                    </div>
                                ) : (
                                    <ul className="space-y-2">
                                        {filteredIssues.map((issue) => {
                                            const key = `issue-${issue.number}`;
                                            const alreadyLinked = linkedKeys.has(key);

                                            return (
                                                <li
                                                    key={issue.id}
                                                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-3 min-w-0"
                                                >
                                                    <a
                                                        href={issue.htmlUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="flex items-center gap-2.5 min-w-0 flex-1 group"
                                                    >
                                                        <span
                                                            className={`p-1.5 rounded-xl shrink-0 ${
                                                                issue.state === "open"
                                                                    ? "bg-signal/10 text-signal"
                                                                    : "bg-slate-500/10 text-slate-400"
                                                            }`}
                                                        >
                                                            <CircleDot size={15} />
                                                        </span>
                                                        <div className="min-w-0 flex-1 space-y-0.5">
                                                            <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-ember truncate transition-colors">
                                                                {issue.title}
                                                            </p>
                                                            <div className="flex items-center gap-1.5 flex-wrap text-[10px] sm:text-xs text-slate-500 dark:text-slate-400">
                                                                <span>
                                                                    #{issue.number} by @{issue.authorLogin} · {formatRelativeTime(issue.updatedAt)}
                                                                </span>
                                                                {issue.labels.slice(0, 2).map((lbl) => (
                                                                    <span
                                                                        key={lbl.name}
                                                                        className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-slate-200/70 dark:bg-white/10"
                                                                    >
                                                                        {lbl.name}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    </a>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold capitalize ${
                                                                issue.state === "open"
                                                                    ? "bg-signal/10 text-signal"
                                                                    : "bg-danger/10 text-danger"
                                                            }`}
                                                        >
                                                            {issue.state}
                                                        </span>

                                                        {alreadyLinked ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-signal/10 text-signal text-[11px] font-semibold">
                                                                <CheckCircle2 size={12} />
                                                                <span>Linked</span>
                                                            </span>
                                                        ) : canMutateTasks ? (
                                                            <button
                                                                type="button"
                                                                disabled={creatingKey === key}
                                                                onClick={() => void handleCreateTaskFromItem("issue", issue)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-ember/30 bg-ember/10 text-ember hover:bg-ember/20 text-[11px] font-semibold transition-colors disabled:opacity-50"
                                                            >
                                                                <Plus size={12} />
                                                                <span>{creatingKey === key ? "Adding..." : "Create Task"}</span>
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

export default RepositoryDashboard;
