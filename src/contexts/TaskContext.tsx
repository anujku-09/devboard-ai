import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import {
  getTasks,
  createTask as createTaskService,
  updateTask as updateTaskService,
  deleteTask as deleteTaskService,
} from "../services/taskService";
import {
  getTaskGithubLinksForTasks,
  linkTaskToGithub as linkTaskToGithubService,
  unlinkTaskFromGithub as unlinkTaskFromGithubService,
} from "../services/taskGithubLinkService";
import type { Task } from "../types/task";
import type { TaskGithubLink, TaskGithubLinkType } from "../types/github";

export type CreateTaskInput = Omit<Task, "id" | "createdAt">;

interface LinkableItem {
  number: number;
  title: string;
  state: string;
  htmlUrl: string;
}

interface TaskContextType {
  tasks: Task[];
  taskLinks: Record<string, TaskGithubLink>;
  loading: boolean;
  error: string | null;
  refreshTasks: () => Promise<void>;
  createTask: (task: CreateTaskInput) => Promise<Task>;
  updateTask: (task: Task) => Promise<Task>;
  deleteTask: (id: string) => Promise<void>;
  linkTaskToGithub: (taskId: string, linkType: TaskGithubLinkType, item: LinkableItem) => Promise<TaskGithubLink>;
  unlinkTaskFromGithub: (taskId: string) => Promise<void>;
}

const TaskContext = createContext<TaskContextType | null>(null);

function TaskProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskLinks, setTaskLinks] = useState<Record<string, TaskGithubLink>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshTasks = useCallback(async () => {
    if (!user?.id) {
      setTasks([]);
      setTaskLinks({});
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await getTasks();
      setTasks(data);

      const ids = data.map((t) => t.id);
      if (ids.length > 0) {
        const links = await getTaskGithubLinksForTasks(ids).catch(() => ({}));
        setTaskLinks(links);
      } else {
        setTaskLinks({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tasks.");
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void refreshTasks();
  }, [refreshTasks]);

  const createTask = useCallback(async (task: CreateTaskInput): Promise<Task> => {
    try {
      const newTask = await createTaskService(task);
      setTasks((previous) => [newTask, ...previous]);
      return newTask;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create task.";
      setError(message);
      throw err instanceof Error ? err : new Error(message);
    }
  }, []);

  const updateTask = useCallback(
    async (task: Task): Promise<Task> => {
      let previousTasks: Task[] = [];
      setTasks((prev) => {
        previousTasks = prev;
        return prev.map((item) => (item.id === task.id ? { ...item, ...task } : item));
      });

      try {
        const updated = await updateTaskService(task);
        setTasks((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        return updated;
      } catch (err) {
        setTasks(previousTasks);
        const message = err instanceof Error ? err.message : "Failed to update task.";
        setError(message);
        throw err instanceof Error ? err : new Error(message);
      }
    },
    []
  );

  const deleteTask = useCallback(async (id: string): Promise<void> => {
    let previousTasks: Task[] = [];
    setTasks((prev) => {
      previousTasks = prev;
      return prev.filter((task) => task.id !== id);
    });

    try {
      await deleteTaskService(id);
      setTaskLinks((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch (err) {
      setTasks(previousTasks);
      const message = err instanceof Error ? err.message : "Failed to delete task.";
      setError(message);
      throw err instanceof Error ? err : new Error(message);
    }
  }, []);

  const linkTaskToGithub = useCallback(
    async (taskId: string, linkType: TaskGithubLinkType, item: LinkableItem): Promise<TaskGithubLink> => {
      const created = await linkTaskToGithubService(taskId, linkType, item);
      setTaskLinks((prev) => ({ ...prev, [taskId]: created }));
      return created;
    },
    []
  );

  const unlinkTaskFromGithub = useCallback(async (taskId: string): Promise<void> => {
    await unlinkTaskFromGithubService(taskId);
    setTaskLinks((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
  }, []);

  const value = useMemo<TaskContextType>(
    () => ({
      tasks,
      taskLinks,
      loading,
      error,
      refreshTasks,
      createTask,
      updateTask,
      deleteTask,
      linkTaskToGithub,
      unlinkTaskFromGithub,
    }),
    [
      tasks,
      taskLinks,
      loading,
      error,
      refreshTasks,
      createTask,
      updateTask,
      deleteTask,
      linkTaskToGithub,
      unlinkTaskFromGithub,
    ]
  );

  return <TaskContext.Provider value={value}>{children}</TaskContext.Provider>;
}

export function useTasksContext() {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error("useTasksContext must be used inside TaskProvider");
  }
  return context;
}

export default TaskProvider;
