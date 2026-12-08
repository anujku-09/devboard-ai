import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ClipboardList,
  ExternalLink,
  GitBranch,
  GitCommit,
  HeartPulse,
  Lock,
  Sparkles,
  Unlink,
  ChevronDown,
  ChevronUp,
  FileText,
  Check,
  Plus,
  CheckCircle2,
  Clock,
  ListTodo,
  CircleDot,
  GitPullRequest,
  UserCheck,
} from "lucide-react";

import ProgressBar from "../dashboard/ProgressBar";
import RepositoryPickerModal from "./RepositoryPickerModal";
import ProjectBreakdownModal from "./ProjectBreakdownModal";
import AiTaskSuggestionModal from "./AiTaskSuggestionModal";
import ProjectHealthModal from "./ProjectHealthModal";
import CollaboratorAvatarStack from "./CollaboratorAvatarStack";
import TaskModal from "../tasks/TaskModal";
import { getProjectById, updateProjectProgress } from "../../services/projectService";
import { getCachedAiResponse, invalidateAiCache } from "../../services/aiService";
import { useAuth } from "../../hooks/useAuth";
import { useTasks } from "../../hooks/useTasks";
import { useToast } from "../../hooks/useToast";
import { useRepositoryConnection } from "../../hooks/useRepositoryConnection";
import { useProjectRole } from "../../hooks/useProjectRole";
import { useProjectCollaborators } from "../../hooks/useProjectCollaborators";
import { isDateOverdue } from "../../utils/time";
import type { AiProjectHealth } from "../../types/ai";
import type { GithubIssue, TaskGithubLink } from "../../types/github";
import type { Project } from "../../types/project";
import type { Task } from "../../types/task";
import type { TaskFormData } from "../../schemas/taskSchema";

const statusStyles: Record<Project["status"], string> = {
  Completed: "bg-signal/10 text-signal",
  Active: "bg-ember/10 text-ember",
  "On Hold": "bg-danger/10 text-danger",
};

const taskStatusPills: Record<Task["status"], string> = {
  Todo: "bg-slate-500/10 text-slate-500 dark:text-slate-400",
  "In Progress": "bg-ember/10 text-ember",
  Completed: "bg-signal/10 text-signal",
};

const nextStatusMap: Record<Task["status"], Task["status"]> = {
  Todo: "In Progress",
  "In Progress": "Completed",
  Completed: "Todo",
};

const priorityDot: Record<Task["priority"], string> = {
  High: "bg-danger",
  Medium: "bg-ember",
  Low: "bg-blue-500",
};

function ProjectTaskRow({
  task,
  githubLink,
  assigneeName,
  canMutate,
  onCycleStatus,
}: {
  task: Task;
  githubLink?: TaskGithubLink;
  assigneeName?: string;
  canMutate: boolean;
  onCycleStatus: (task: Task) => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [updating, setUpdating] = useState(false);
  const overdue = isDateOverdue(task.dueDate, task.status);

  const StatusIcon =
    task.status === "Completed"
      ? CheckCircle2
      : task.status === "In Progress"
        ? Clock
        : ListTodo;

  async function handleToggle() {
    if (!canMutate || updating) return;
    setUpdating(true);
    try {
      await onCycleStatus(task);
    } finally {
      setUpdating(false);
    }
  }

  return (
    <motion.li
      layout
      className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-3 sm:p-3.5 space-y-2 transition-colors hover:border-slate-300 dark:hover:border-white/20"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${priorityDot[task.priority]}`}
            title={`${task.priority} priority`}
          />
          <p className="font-semibold text-slate-800 dark:text-slate-100 text-xs sm:text-sm leading-snug wrap-break-words truncate">
            {task.title}
          </p>
          {overdue && (
            <span className="px-1.5 py-0.2 rounded bg-danger/10 text-danger border border-danger/20 text-[10px] font-semibold shrink-0">
              Overdue
            </span>
          )}
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 sm:hidden ${taskStatusPills[task.status]}`}>
            {task.status}
          </span>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
          {assigneeName && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-ember/10 text-ember border border-ember/20">
              <UserCheck size={10} />
              <span>@{assigneeName}</span>
            </span>
          )}
          {githubLink && (
            <a
              href={githubLink.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:text-ember"
              title={githubLink.title}
            >
              {githubLink.linkType === "issue" ? <CircleDot size={10} /> : <GitPullRequest size={10} />}
              <span>#{githubLink.number}</span>
            </a>
          )}

          {canMutate ? (
            <button
              type="button"
              disabled={updating}
              onClick={() => void handleToggle()}
              title={`Click to move to ${nextStatusMap[task.status]}`}
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold shrink-0 transition-opacity hover:opacity-85 disabled:opacity-50 ${taskStatusPills[task.status]}`}
            >
              <StatusIcon size={12} />
              <span>{task.status}</span>
            </button>
          ) : (
            <span className={`hidden sm:inline-block px-2 py-0.5 rounded-full text-xs font-semibold shrink-0 ${taskStatusPills[task.status]}`}>
              {task.status}
            </span>
          )}

          {task.description ? (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-ember hover:underline shrink-0"
            >
              <span>{expanded ? "Hide" : "Details"}</span>
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : null}
        </div>
      </div>

      <AnimatePresence>
        {expanded && task.description && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="pt-2 border-t border-slate-200/60 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400 leading-relaxed wrap-break-words space-y-1"
          >
            <p>{task.description}</p>
            {task.dueDate && (
              <p className="text-[10px] font-mono text-slate-400">
                Due: {task.dueDate}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

type TaskStatusFilter = "All" | Task["status"];

function ProjectDetails() {
  const { projectId } = useParams();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { tasks: allTasks, taskLinks, memberProfiles, loading: tasksLoading, createTask, updateTask, linkTaskToGithub } = useTasks();
  const [project, setProject] = useState<Project | null>(null);
  const [projectLoading, setProjectLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [healthModalOpen, setHealthModalOpen] = useState(false);
  const [quickTaskModalOpen, setQuickTaskModalOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatusFilter>("All");
  const [showAllProjectTasks, setShowAllProjectTasks] = useState(false);

  const {
    connection: repoConnection,
    loading: repoLoading,
    error: repoError,
    connect: connectRepository,
    disconnect: disconnectRepository,
  } = useRepositoryConnection(projectId);

  const { role: projectRole, canManageRepo, canMutateTasks } = useProjectRole(project);
  const { collaborators } = useProjectCollaborators(projectId);

  const tasks = useMemo(
    () => (projectId ? allTasks.filter((task) => task.projectId === projectId) : []),
    [allTasks, projectId]
  );

  const filteredProjectTasks = useMemo(
    () =>
      taskStatusFilter === "All"
        ? tasks
        : tasks.filter((t) => t.status === taskStatusFilter),
    [tasks, taskStatusFilter]
  );

  const linkedGithubCount = useMemo(
    () => tasks.filter((t) => Boolean(taskLinks[t.id])).length,
    [tasks, taskLinks]
  );

  useEffect(() => {
    async function loadProjectDetails() {
      if (!projectId) {
        setError("Project ID is missing.");
        setProjectLoading(false);
        return;
      }

      try {
        setProjectLoading(true);
        setError(null);
        const projectData = await getProjectById(projectId);
        setProject(projectData);
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : "Unable to load project details.");
      } finally {
        setProjectLoading(false);
      }
    }

    void loadProjectDetails();
  }, [projectId]);

  const loading = projectLoading || tasksLoading;

  const completedTasks = tasks.filter((task) => task.status === "Completed").length;
  const totalTasks = tasks.length;
  const taskProgress = totalTasks === 0 ? project?.progress ?? 0 : Math.round((completedTasks / totalTasks) * 100);

  const highCount = tasks.filter((t) => t.priority === "High" && t.status !== "Completed").length;
  const mediumCount = tasks.filter((t) => t.priority === "Medium" && t.status !== "Completed").length;
  const lowCount = tasks.filter((t) => t.priority === "Low" && t.status !== "Completed").length;
  const overdueCount = tasks.filter((t) => isDateOverdue(t.dueDate, t.status)).length;

  useEffect(() => {
    if (!project || !projectId || tasks.length === 0) return;
    if (project.progress !== taskProgress) {
      void updateProjectProgress(projectId, taskProgress).catch(() => {});
      invalidateAiCache(`health_${projectId}`);
    }
  }, [project, projectId, tasks.length, taskProgress]);

  const visibleProjectTasks = showAllProjectTasks
    ? filteredProjectTasks
    : filteredProjectTasks.slice(0, 5);

  const activityItems = useMemo(() => {
    const items = [] as Array<{ title: string; description: string }>;

    if (project) {
      items.push({
        title: "Team & Access",
        description: `${collaborators.length + 1} member(s) active on ${project.name}${projectRole ? ` · Your role: ${projectRole}` : ""}.`,
      });
    }

    if (overdueCount > 0) {
      items.push({
        title: "Deadline Attention",
        description: `${overdueCount} open task${overdueCount === 1 ? " is" : "s are"} past due date.`,
      });
    } else if (totalTasks > 0) {
      items.push({
        title: "Delivery Cadence",
        description: `${completedTasks} of ${totalTasks} tasks completed (${taskProgress}%), ${highCount} high-priority remaining.`,
      });
    }

    if (repoConnection) {
      items.push({
        title: "GitHub Traceability",
        description: `Linked to ${repoConnection.fullName} · ${linkedGithubCount} task(s) mapped to PRs/Issues.`,
      });
    }

    const nextTask = tasks.find((task) => task.status !== "Completed");
    if (nextTask) {
      items.push({
        title: "Next Deliverable",
        description: `${nextTask.title} (${nextTask.priority} priority · ${nextTask.status}).`,
      });
    }

    return items.slice(0, 4);
  }, [
    project,
    collaborators.length,
    projectRole,
    overdueCount,
    totalTasks,
    completedTasks,
    taskProgress,
    highCount,
    repoConnection,
    linkedGithubCount,
    tasks,
  ]);

  async function handleCopySprintReport() {
    if (!project) return;
    const cachedHealth = getCachedAiResponse<AiProjectHealth>(`health_${project.id}`);

    const formatTaskLine = (t: Task) => {
      const link = taskLinks[t.id];
      const gh = link ? ` ([${link.linkType === "pull_request" ? "PR" : "Issue"} #${link.number} · ${link.state}](${link.htmlUrl}))` : "";
      const due = t.dueDate ? ` · Due ${t.dueDate}` : "";
      return `- **[${t.priority}]** ${t.title}${due}${gh}`;
    };

    const inProgress = tasks.filter((t) => t.status === "In Progress");
    const todo = tasks.filter((t) => t.status === "Todo");
    const done = tasks.filter((t) => t.status === "Completed");

    const lines: string[] = [
      `# ${project.name} — Sprint Status Report`,
      `**Status:** ${project.status} | **Progress:** ${taskProgress}% (${completedTasks}/${totalTasks} tasks completed)`,
      repoConnection ? `**Repository:** [${repoConnection.fullName}](${repoConnection.htmlUrl}) (\`${repoConnection.defaultBranch}\`)` : "**Repository:** Not linked",
      "",
    ];

    if (cachedHealth) {
      lines.push(
        `## AI Health Diagnostic: ${cachedHealth.healthScore}/100 (${cachedHealth.status})`,
        cachedHealth.summary,
        ""
      );
    }

    lines.push(
      `## In Progress (${inProgress.length})`,
      ...(inProgress.length > 0 ? inProgress.map(formatTaskLine) : ["- None"]),
      "",
      `## To Do (${todo.length})`,
      ...(todo.length > 0 ? todo.map(formatTaskLine) : ["- None"]),
      "",
      `## Completed (${done.length})`,
      ...(done.length > 0 ? done.map(formatTaskLine) : ["- None"])
    );

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedReport(true);
      showToast("Markdown sprint report copied to clipboard", "success");
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      showToast("Clipboard permission denied", "error");
    }
  }

  async function handleCycleTaskStatus(task: Task) {
    try {
      const nextStatus = nextStatusMap[task.status];
      await updateTask({ ...task, status: nextStatus });
      invalidateAiCache(`health_${task.projectId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update task status", "error");
    }
  }

  async function handleCreateQuickTask(data: TaskFormData, issueToLink?: GithubIssue | null) {
    try {
      const created = await createTask({
        projectId: data.projectId,
        userId: user?.id ?? "local-user",
        assigneeId: data.assigneeId ?? null,
        title: data.title,
        description: data.description ?? "",
        status: data.status,
        priority: data.priority,
        dueDate: data.dueDate ?? null,
      });

      if (issueToLink) {
        await linkTaskToGithub(created.id, "issue", {
          number: issueToLink.number,
          title: issueToLink.title,
          state: issueToLink.state,
          htmlUrl: issueToLink.htmlUrl,
        }).catch(() => {});
        showToast(`Task created & linked to #${issueToLink.number}`, "success");
      } else {
        showToast("Task added to project", "success");
      }
      invalidateAiCache(`health_${data.projectId}`);
      setQuickTaskModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create task", "error");
      throw err;
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-40 rounded bg-slate-200/60 dark:bg-white/5 animate-pulse" />
        <div className="grid gap-6 lg:grid-cols-[1.6fr_0.9fr]">
          <div className="h-64 rounded-2xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
          <div className="h-64 rounded-2xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-6 sm:p-8 text-center">
        <p className="text-danger font-medium text-xs sm:text-sm">{error ?? "Project not found."}</p>
        <Link to="/projects" className="mt-4 inline-flex items-center text-xs sm:text-sm text-ember hover:underline">
          <ArrowLeft size={16} className="mr-2" />
          Back to projects
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 max-w-full overflow-hidden">
      {/* Project Top Action Bar */}
      <div className="space-y-2.5 sm:space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <Link
            to="/projects"
            className="inline-flex md:hidden items-center text-xs font-semibold text-ember hover:underline shrink-0"
          >
            <ArrowLeft size={14} className="mr-1" />
            <span>Projects</span>
          </Link>

          <h1 className="font-display text-lg sm:text-2xl font-bold text-slate-900 dark:text-white leading-tight wrap-break-words flex-1 min-w-0">
            {project.name}
          </h1>

          <span className={`px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold shrink-0 ${statusStyles[project.status]}`}>
            {project.status}
          </span>
        </div>

        {project.description && (
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed wrap-break-words">
            {project.description}
          </p>
        )}

        {/* AI & Workspace Actions Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar pt-0.5 min-w-0">
          <button
            type="button"
            onClick={() => setHealthModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-signal/30 bg-signal/10 text-signal text-xs font-medium hover:bg-signal/20 transition-colors shrink-0"
          >
            <HeartPulse size={14} />
            <span>Health Analysis</span>
          </button>

          <button
            type="button"
            onClick={() => setSuggestionOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-ember/30 bg-ember/10 text-ember text-xs font-medium hover:bg-ember/20 transition-colors shrink-0"
          >
            <Sparkles size={14} />
            <span>What's Next?</span>
          </button>

          {canMutateTasks ? (
            <button
              type="button"
              onClick={() => setBreakdownOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ember text-ink text-xs font-medium hover:bg-ember-dark transition-colors shrink-0"
            >
              <Sparkles size={14} />
              <span>AI Breakdown</span>
            </button>
          ) : (
            <span className="inline-flex items-center px-2.5 py-1 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400 text-[11px] font-semibold shrink-0">
              {projectRole ?? "Viewer"} (Read-Only)
            </span>
          )}

          <button
            type="button"
            onClick={() => void handleCopySprintReport()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised text-slate-700 dark:text-slate-200 hover:border-ember/40 hover:text-ember text-xs font-medium transition-colors shrink-0"
            title="Copy formatted Markdown status report to clipboard"
          >
            {copiedReport ? <Check size={14} className="text-signal" /> : <FileText size={14} />}
            <span>{copiedReport ? "Copied!" : "Copy Report"}</span>
          </button>

          <CollaboratorAvatarStack project={project} />
        </div>
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1.6fr_0.9fr]">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs min-w-0"
        >
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-ember/10 p-2 text-ember shrink-0">
              <ClipboardList size={20} />
            </div>
            <div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Project overview</p>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">Delivery snapshot</h2>
            </div>
          </div>

          <div className="mt-4 sm:mt-6 grid grid-cols-3 gap-2 sm:gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 sm:p-4 text-center sm:text-left">
              <p className="text-[10px] sm:text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Progress</p>
              <p className="mt-1 text-base sm:text-2xl font-bold text-slate-900 dark:text-white">{taskProgress}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 sm:p-4 text-center sm:text-left">
              <p className="text-[10px] sm:text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Tasks</p>
              <p className="mt-1 text-base sm:text-2xl font-bold text-slate-900 dark:text-white">{totalTasks}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 sm:p-4 text-center sm:text-left">
              <p className="text-[10px] sm:text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Completed</p>
              <p className="mt-1 text-base sm:text-2xl font-bold text-slate-900 dark:text-white">{completedTasks}</p>
            </div>
          </div>

          <div className="mt-4 sm:mt-6 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <span>Completed vs total tasks</span>
              <span className="font-semibold">{taskProgress}%</span>
            </div>
            <ProgressBar value={taskProgress} />
          </div>

          {/* Open Priority & Risk Chips */}
          <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-white/10 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className="px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20">
              High: {highCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-ember/10 text-ember border border-ember/20">
              Medium: {mediumCount}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/20">
              Low: {lowCount}
            </span>
            {overdueCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-danger text-white ml-auto">
                {overdueCount} Overdue
              </span>
            )}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.05 }}
          className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs min-w-0"
        >
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-signal/10 p-2 text-signal shrink-0">
              <Activity size={20} />
            </div>
            <div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Workspace telemetry</p>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">Live signals</h2>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {activityItems.map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-3 space-y-0.5">
                <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">{item.title}</p>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Project Tasks Card with Status Filter, Quick Add & Inline Status Toggle */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.1 }}
        className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Tasks ({completedTasks}/{totalTasks} done)</p>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">Project backlog</h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center p-0.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised text-[11px] font-semibold">
              {(["All", "Todo", "In Progress", "Completed"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setTaskStatusFilter(tab)}
                  className={`px-2 py-1 rounded-lg transition-colors ${
                    taskStatusFilter === tab
                      ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {canMutateTasks && (
              <button
                type="button"
                onClick={() => setQuickTaskModalOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-ember text-ink text-xs font-semibold hover:bg-ember-dark transition-colors shrink-0"
              >
                <Plus size={13} />
                <span>Add Task</span>
              </button>
            )}
          </div>
        </div>

        {filteredProjectTasks.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-5 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {tasks.length === 0
              ? "No tasks are linked to this project yet."
              : `No tasks in "${taskStatusFilter}".`}
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            <ul className="space-y-2">
              <AnimatePresence mode="popLayout">
                {visibleProjectTasks.map((task) => (
                  <ProjectTaskRow
                    key={task.id}
                    task={task}
                    githubLink={taskLinks[task.id]}
                    assigneeName={task.assigneeId ? memberProfiles[task.assigneeId]?.displayName : undefined}
                    canMutate={canMutateTasks}
                    onCycleStatus={handleCycleTaskStatus}
                  />
                ))}
              </AnimatePresence>
            </ul>

            {filteredProjectTasks.length > 5 && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllProjectTasks(!showAllProjectTasks)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  {showAllProjectTasks ? (
                    <>
                      <span>Show Less</span>
                      <ChevronUp size={14} />
                    </>
                  ) : (
                    <>
                      <span>Show {filteredProjectTasks.length - 5} More Tasks</span>
                      <ChevronDown size={14} />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </motion.div>

      {/* Repository Card */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, delay: 0.2 }}
        className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs min-w-0"
      >
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-ember/10 p-2 text-ember shrink-0">
            <GitBranch size={20} />
          </div>
          <div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Developer integration</p>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">Repository</h2>
          </div>
        </div>

        <div className="mt-4">
          {repoLoading ? (
            <div className="h-16 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
          ) : repoConnection ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 p-4 min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="p-2 rounded-xl bg-signal/10 text-signal shrink-0">
                  <GitBranch size={18} />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 dark:text-slate-100 text-xs sm:text-sm truncate flex items-center gap-1.5">
                    {repoConnection.fullName}
                    {repoConnection.private && (
                      <Lock size={12} className="text-slate-400 shrink-0" />
                    )}
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                    Default branch: {repoConnection.defaultBranch}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  to={`/projects/${projectId}/repository`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ember text-ink text-xs sm:text-sm font-medium hover:bg-ember-dark transition-colors"
                >
                  <GitCommit size={15} />
                  <span>Dashboard</span>
                </Link>

                <a
                  href={repoConnection.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/10 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <ExternalLink size={15} />
                  <span>Open</span>
                </a>

                {canManageRepo && (
                  <button
                    type="button"
                    onClick={() => void disconnectRepository()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-white/10 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                  >
                    <Unlink size={15} />
                    <span>Disconnect</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 p-4 min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 shrink-0">
                  <GitBranch size={18} />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 dark:text-slate-100 text-xs sm:text-sm">
                    No repository connected
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                    Link a GitHub repo to see commits, pull requests, and issues here.
                  </p>
                </div>
              </div>

              {canManageRepo && (
                <button
                  type="button"
                  onClick={() => setRepoPickerOpen(true)}
                  className="inline-flex items-center justify-center gap-2 shrink-0 px-4 py-2 rounded-xl bg-ember text-ink text-xs sm:text-sm font-medium hover:bg-ember-dark transition-colors w-full sm:w-auto"
                >
                  Connect Repository
                </button>
              )}
            </div>
          )}

          {repoError && (
            <p className="text-xs sm:text-sm text-danger mt-3">{repoError}</p>
          )}
        </div>
      </motion.div>

      <RepositoryPickerModal
        open={repoPickerOpen}
        onClose={() => setRepoPickerOpen(false)}
        onSelect={connectRepository}
      />

      <ProjectBreakdownModal
        open={breakdownOpen}
        project={project}
        canMutateTasks={canMutateTasks}
        onClose={() => setBreakdownOpen(false)}
        onTasksCreated={() => {
          invalidateAiCache(`health_${project.id}`);
        }}
      />

      <AiTaskSuggestionModal
        open={suggestionOpen}
        project={project}
        tasks={tasks}
        repoConnection={repoConnection}
        canMutateTasks={canMutateTasks}
        onClose={() => setSuggestionOpen(false)}
        onTaskUpdated={() => {
          invalidateAiCache(`health_${project.id}`);
        }}
        onTaskCreated={() => {
          invalidateAiCache(`health_${project.id}`);
        }}
        onTasksCreated={() => {
          invalidateAiCache(`health_${project.id}`);
        }}
      />

      <ProjectHealthModal
        open={healthModalOpen}
        project={project}
        tasks={tasks}
        repoConnected={Boolean(repoConnection)}
        linkedGithubCount={linkedGithubCount}
        onClose={() => setHealthModalOpen(false)}
      />

      {quickTaskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <TaskModal
              initialValues={{ projectId: project.id }}
              onClose={() => setQuickTaskModalOpen(false)}
              onSubmit={handleCreateQuickTask}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default ProjectDetails;
