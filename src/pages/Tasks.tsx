import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, RefreshCw, LayoutGrid, List, Filter, Calendar as CalendarIcon, Search, GitPullRequest, AlertCircle, UserCheck } from "lucide-react";
import TaskList from "../components/tasks/TaskList";
import KanbanBoard from "../components/tasks/KanbanBoard";
import CalendarView from "../components/calendar/CalendarView";
import TaskModal from "../components/tasks/TaskModal";
import { useTasks } from "../hooks/useTasks";
import { useProjects } from "../hooks/useProjects";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { getUserCollaboratorRoles } from "../services/collaboratorService";
import { isDateOverdue } from "../utils/time";
import type { CollaboratorRole } from "../types/project";
import type { GithubIssue } from "../types/github";
import type { Task, TaskPriority } from "../types/task";
import type { TaskFormData } from "../schemas/taskSchema";

type PriorityFilter = "All" | TaskPriority;

function Tasks() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    tasks,
    taskLinks,
    loading: tasksLoading,
    error,
    createTask,
    updateTask,
    deleteTask,
    refreshTasks,
    linkTaskToGithub,
    syncGithubLinkStates,
  } = useTasks();
  const { projects, loading: projectsLoading } = useProjects();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [initialDueDate, setInitialDueDate] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"kanban" | "list" | "calendar">("kanban");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("All");
  const [syncingGithub, setSyncingGithub] = useState(false);
  const [collabRoles, setCollabRoles] = useState<Record<string, CollaboratorRole>>({});

  const searchQuery = searchParams.get("q") ?? "";
  const overdueOnly = searchParams.get("overdue") === "1";
  const assignedToMeOnly = searchParams.get("mine") === "1";

  function updateSearchParam(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  }

  useEffect(() => {
    if (!user?.email) return;
    let active = true;
    void getUserCollaboratorRoles(user.email).then((roles) => {
      if (active) setCollabRoles(roles);
    });
    return () => {
      active = false;
    };
  }, [user?.email]);

  const writableProjectIds = useMemo(() => {
    const activeRoles = user?.email ? collabRoles : {};
    const set = new Set<string>();
    for (const p of projects) {
      if (p.user_id === user?.id) {
        set.add(p.id);
      } else {
        const role = activeRoles[p.id];
        if (role === "Admin" || role === "Contributor") {
          set.add(p.id);
        }
      }
    }
    return set;
  }, [projects, user?.id, user?.email, collabRoles]);

  const isTaskReadOnly = (task: Task) => !writableProjectIds.has(task.projectId);
  const canDeleteTask = (task: Task) => {
    const proj = projects.find((p) => p.id === task.projectId);
    if (!proj || !user?.id) return false;
    if (proj.user_id === user.id) return true;
    const role = user.email ? collabRoles[proj.id] : undefined;
    if (role === "Admin") return true;
    if (role === "Contributor") return task.userId === user.id;
    return false;
  };
  const canCreateAnyTask = writableProjectIds.size > 0;

  const projectsMap = useMemo(() => {
    return new Map(projects.map((p) => [p.id, p.name]));
  }, [projects]);

  const overdueCount = useMemo(() => {
    const base =
      selectedProjectId === "all"
        ? tasks
        : tasks.filter((t) => t.projectId === selectedProjectId);
    return base.filter((t) => isDateOverdue(t.dueDate, t.status)).length;
  }, [tasks, selectedProjectId]);

  const userId = user?.id;

  const assignedToMeCount = useMemo(() => {
    if (!userId) return 0;
    const base =
      selectedProjectId === "all"
        ? tasks
        : tasks.filter((t) => t.projectId === selectedProjectId);
    return base.filter((t) => t.assigneeId === userId).length;
  }, [tasks, selectedProjectId, userId]);

  const visibleTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (selectedProjectId !== "all" && t.projectId !== selectedProjectId) return false;
      if (priorityFilter !== "All" && t.priority !== priorityFilter) return false;
      if (overdueOnly && !isDateOverdue(t.dueDate, t.status)) return false;
      if (assignedToMeOnly && t.assigneeId !== userId) return false;
      if (
        query &&
        !t.title.toLowerCase().includes(query) &&
        !t.description.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [tasks, selectedProjectId, priorityFilter, overdueOnly, assignedToMeOnly, userId, searchQuery]);

  const hasLinkedGithubTasks = Object.keys(taskLinks).length > 0;
  const hasActiveFilters = Boolean(searchQuery.trim()) || priorityFilter !== "All" || overdueOnly || assignedToMeOnly;

  async function handleSyncGithubLinks() {
    setSyncingGithub(true);
    try {
      const result = await syncGithubLinkStates();
      if (result.checkedCount === 0) {
        showToast("No linked tasks with active project repositories.", "error");
      } else if (result.mergedTaskIds.length > 0) {
        showToast(
          `Synced ${result.checkedCount} link(s) — ${result.mergedTaskIds.length} merged PR(s) ready to mark Done!`,
          "success"
        );
      } else if (result.updatedCount > 0) {
        showToast(`Updated ${result.updatedCount} GitHub link state(s).`, "success");
      } else {
        showToast(`All ${result.checkedCount} GitHub links are up to date.`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to sync GitHub link states", "error");
    } finally {
      setSyncingGithub(false);
    }
  }

  async function handleSubmit(data: TaskFormData, issueToLink?: GithubIssue | null) {
    try {
      if (selectedTask) {
        await updateTask({
          ...selectedTask,
          ...data,
          dueDate: data.dueDate ?? null,
          assigneeId: data.assigneeId ?? null,
        });
        showToast("Task updated", "success");
      } else {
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
          showToast("Task created", "success");
        }
      }

      setOpen(false);
      setSelectedTask(null);
      setInitialDueDate(null);
      if (searchParams.has("new")) {
        const next = new URLSearchParams(searchParams);
        next.delete("new");
        setSearchParams(next, { replace: true });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save task", "error");
      throw err;
    }
  }

  async function handleStatusChange(task: Task, newStatus: Task["status"]) {
    try {
      await updateTask({
        ...task,
        status: newStatus,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update task status", "error");
    }
  }

  async function handleDeleteTask(task: Task) {
    try {
      await deleteTask(task.id);
      showToast("Task deleted", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to delete task", "error");
      throw err;
    }
  }

  function handleSelectDate(dateStr: string) {
    setSelectedTask(null);
    setInitialDueDate(dateStr);
    setOpen(true);
  }

  const isLoading = tasksLoading || projectsLoading;

  if (isLoading) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <div className="h-8 w-40 rounded bg-slate-200/60 dark:bg-white/5 animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-6 max-w-full overflow-hidden">
      {/* Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 shrink-0">
            Tasks ({visibleTasks.length})
          </span>

          {/* Project Filter Selector */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised">
            <Filter size={13} className="text-ember shrink-0" />
            <select
              aria-label="Filter tasks by project"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="bg-transparent text-slate-800 dark:text-slate-200 text-xs font-semibold focus:outline-none cursor-pointer max-w-[150px] sm:max-w-[200px] truncate"
            >
              <option value="all" className="bg-white dark:bg-surface-dark text-slate-800 dark:text-slate-200">
                All Projects ({projects.length})
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-white dark:bg-surface-dark text-slate-800 dark:text-slate-200">
                  📁 {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3">
          <div className="flex items-center p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised">
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === "kanban"
                  ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <LayoutGrid size={14} />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === "list"
                  ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <List size={14} />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                viewMode === "calendar"
                  ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <CalendarIcon size={14} />
              <span>Calendar</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {hasLinkedGithubTasks && (
              <button
                type="button"
                onClick={() => void handleSyncGithubLinks()}
                disabled={syncingGithub}
                className="inline-flex items-center gap-1.5 rounded-xl border border-signal/30 bg-signal/10 px-3 py-1.5 text-xs sm:text-sm font-medium text-signal hover:bg-signal/20 transition-colors disabled:opacity-50"
                title="Refresh linked GitHub issue & PR states"
              >
                <GitPullRequest size={14} className={syncingGithub ? "animate-pulse" : ""} />
                <span className="hidden sm:inline">{syncingGithub ? "Syncing..." : "Sync PRs"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void refreshTasks()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/10 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
            >
              <RefreshCw size={14} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {canCreateAnyTask && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTask(null);
                  setInitialDueDate(null);
                  setOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-ember px-3.5 py-1.5 text-xs sm:text-sm font-medium text-ink hover:bg-ember-dark transition-colors"
              >
                <Plus size={14} />
                <span>Add Task</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Search, Priority & Overdue Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => updateSearchParam("q", e.target.value || null)}
            placeholder="Filter tasks by title or description..."
            className="w-full pl-9 pr-3 py-1.5 sm:py-2 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-ember focus:ring-2 focus:ring-ember/20 transition-colors"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Filter tasks by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            className="px-2.5 py-1.5 sm:py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised text-slate-800 dark:text-slate-200 outline-none focus:border-ember cursor-pointer"
          >
            <option value="All">All Priorities</option>
            <option value="High">High Priority</option>
            <option value="Medium">Medium Priority</option>
            <option value="Low">Low Priority</option>
          </select>

          <button
            type="button"
            onClick={() => updateSearchParam("mine", assignedToMeOnly ? null : "1")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl border text-xs font-semibold transition-colors ${
              assignedToMeOnly
                ? "border-ember/40 bg-ember/10 text-ember"
                : "border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised text-slate-600 dark:text-slate-300 hover:border-ember/30"
            }`}
          >
            <UserCheck size={13} />
            <span>My Tasks ({assignedToMeCount})</span>
          </button>

          <button
            type="button"
            onClick={() => updateSearchParam("overdue", overdueOnly ? null : "1")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl border text-xs font-semibold transition-colors ${
              overdueOnly
                ? "border-danger/40 bg-danger/10 text-danger"
                : "border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised text-slate-600 dark:text-slate-300 hover:border-danger/30"
            }`}
          >
            <AlertCircle size={13} />
            <span>Overdue ({overdueCount})</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setPriorityFilter("All");
                setSearchParams({}, { replace: true });
              }}
              className="text-xs font-semibold text-ember hover:underline px-1.5"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 text-xs sm:text-sm text-danger">
          {error}
        </div>
      ) : null}

      {viewMode === "kanban" ? (
        <KanbanBoard
          tasks={visibleTasks}
          projectsMap={projectsMap}
          isTaskReadOnly={isTaskReadOnly}
          canDeleteTask={canDeleteTask}
          onEdit={(task) => {
            setSelectedTask(task);
            setInitialDueDate(null);
            setOpen(true);
          }}
          onDelete={handleDeleteTask}
          onStatusChange={handleStatusChange}
        />
      ) : viewMode === "list" ? (
        <TaskList
          tasks={visibleTasks}
          projectsMap={projectsMap}
          isTaskReadOnly={isTaskReadOnly}
          canDeleteTask={canDeleteTask}
          onEdit={(task) => {
            setSelectedTask(task);
            setInitialDueDate(null);
            setOpen(true);
          }}
          onDelete={handleDeleteTask}
          onMarkCompleted={(task) => handleStatusChange(task, "Completed")}
        />
      ) : (
        <CalendarView
          tasks={visibleTasks}
          projectsMap={projectsMap}
          onSelectDate={(dateStr) => {
            if (canCreateAnyTask) handleSelectDate(dateStr);
          }}
          onEditTask={(task) => {
            if (isTaskReadOnly(task)) return;
            setSelectedTask(task);
            setInitialDueDate(null);
            setOpen(true);
          }}
        />
      )}

      {open || (canCreateAnyTask && searchParams.get("new") === "1") ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-3 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <TaskModal
              allowedProjectIds={writableProjectIds}
              initialValues={
                selectedTask
                  ? selectedTask
                  : initialDueDate
                  ? { dueDate: initialDueDate }
                  : undefined
              }
              onClose={() => {
                setOpen(false);
                setSelectedTask(null);
                setInitialDueDate(null);
                if (searchParams.has("new")) {
                  const next = new URLSearchParams(searchParams);
                  next.delete("new");
                  setSearchParams(next, { replace: true });
                }
              }}
              onSubmit={handleSubmit}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default Tasks;
