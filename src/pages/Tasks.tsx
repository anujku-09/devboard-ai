import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, LayoutGrid, List, Filter, Calendar as CalendarIcon } from "lucide-react";
import TaskList from "../components/tasks/TaskList";
import KanbanBoard from "../components/tasks/KanbanBoard";
import CalendarView from "../components/calendar/CalendarView";
import TaskModal from "../components/tasks/TaskModal";
import { useTasks } from "../hooks/useTasks";
import { useProjects } from "../hooks/useProjects";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { getUserCollaboratorRoles } from "../services/collaboratorService";
import type { CollaboratorRole } from "../types/project";
import type { Task } from "../types/task";
import type { TaskFormData } from "../schemas/taskSchema";

function Tasks() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { tasks, loading: tasksLoading, error, createTask, updateTask, deleteTask, refreshTasks } = useTasks();
  const { projects, loading: projectsLoading } = useProjects();
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [open, setOpen] = useState(false);
  const [initialDueDate, setInitialDueDate] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"kanban" | "list" | "calendar">("kanban");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const [collabRoles, setCollabRoles] = useState<Record<string, CollaboratorRole>>({});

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
  const canCreateAnyTask = writableProjectIds.size > 0;

  const projectsMap = useMemo(() => {
    return new Map(projects.map((p) => [p.id, p.name]));
  }, [projects]);

  const visibleTasks = useMemo(() => {
    const filtered =
      selectedProjectId === "all"
        ? tasks
        : tasks.filter((t) => t.projectId === selectedProjectId);

    return [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [tasks, selectedProjectId]);

  async function handleSubmit(data: TaskFormData) {
    try {
      if (selectedTask) {
        await updateTask({ ...selectedTask, ...data, dueDate: data.dueDate ?? null });
        showToast("Task updated", "success");
      } else {
        await createTask({
          projectId: data.projectId,
          userId: user?.id ?? "local-user",
          title: data.title,
          description: data.description ?? "",
          status: data.status,
          priority: data.priority,
          dueDate: data.dueDate ?? null,
        });
        showToast("Task created", "success");
      }

      setOpen(false);
      setSelectedTask(null);
      setInitialDueDate(null);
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
          onEdit={(task) => {
            setSelectedTask(task);
            setInitialDueDate(null);
            setOpen(true);
          }}
          onDelete={handleDeleteTask}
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

      {open ? (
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
