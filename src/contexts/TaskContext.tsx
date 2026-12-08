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
  updateTaskGithubLinkState,
} from "../services/taskGithubLinkService";
import { getAllRepositoryConnections } from "../services/repositoryService";
import { listIssues, listPullRequests } from "../services/githubApiService";
import type { Task } from "../types/task";
import type { GithubIssue, GithubPullRequest, RepositoryConnection, TaskGithubLink, TaskGithubLinkType } from "../types/github";

export type CreateTaskInput = Omit<Task, "id" | "createdAt">;

interface LinkableItem {
  number: number;
  title: string;
  state: string;
  htmlUrl: string;
}

export interface GithubSyncResult {
  checkedCount: number;
  updatedCount: number;
  mergedTaskIds: string[];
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
  syncGithubLinkStates: () => Promise<GithubSyncResult>;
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

  const syncGithubLinkStates = useCallback(async (): Promise<GithubSyncResult> => {
    const linkedEntries = Object.values(taskLinks);
    if (linkedEntries.length === 0) {
      return { checkedCount: 0, updatedCount: 0, mergedTaskIds: [] };
    }

    const connections = await getAllRepositoryConnections();
    const repoByProjectId = new Map<string, RepositoryConnection>(
      connections.map((c) => [c.projectId, c])
    );
    const taskById = new Map<string, Task>(tasks.map((t) => [t.id, t]));

    // Group linked tasks by unique repository fullName
    const repoNeeds = new Map<
      string,
      { conn: RepositoryConnection; needPRs: boolean; needIssues: boolean; items: Array<{ task: Task; link: TaskGithubLink }> }
    >();

    for (const link of linkedEntries) {
      const task = taskById.get(link.taskId);
      if (!task) continue;
      const conn = repoByProjectId.get(task.projectId);
      if (!conn) continue;

      const key = conn.fullName.toLowerCase();
      const entry = repoNeeds.get(key) ?? {
        conn,
        needPRs: false,
        needIssues: false,
        items: [],
      };
      if (link.linkType === "pull_request") entry.needPRs = true;
      if (link.linkType === "issue") entry.needIssues = true;
      entry.items.push({ task, link });
      repoNeeds.set(key, entry);
    }

    let checkedCount = 0;
    let updatedCount = 0;
    const mergedTaskIds: string[] = [];
    const nextLinks: Record<string, TaskGithubLink> = { ...taskLinks };

    await Promise.all(
      Array.from(repoNeeds.values()).map(async ({ conn, needPRs, needIssues, items }) => {
        const [prsResult, issuesResult] = await Promise.allSettled([
          needPRs ? listPullRequests(conn.owner, conn.name, true) : Promise.resolve<GithubPullRequest[]>([]),
          needIssues ? listIssues(conn.owner, conn.name, true) : Promise.resolve<GithubIssue[]>([]),
        ]);

        const prByNumber = new Map<number, GithubPullRequest>();
        if (prsResult.status === "fulfilled") {
          for (const pr of prsResult.value) prByNumber.set(pr.number, pr);
        }

        const issueByNumber = new Map<number, GithubIssue>();
        if (issuesResult.status === "fulfilled") {
          for (const issue of issuesResult.value) issueByNumber.set(issue.number, issue);
        }

        for (const { task, link } of items) {
          checkedCount += 1;
          const liveState =
            link.linkType === "pull_request"
              ? prByNumber.get(link.number)?.state
              : issueByNumber.get(link.number)?.state;

          if (!liveState) continue;

          if (link.linkType === "pull_request" && liveState === "merged" && task.status !== "Completed") {
            mergedTaskIds.push(task.id);
          }

          if (liveState !== link.state) {
            try {
              const updatedLink = await updateTaskGithubLinkState(task.id, liveState);
              nextLinks[task.id] = updatedLink;
              updatedCount += 1;
            } catch {
              // If read-only Viewer or transient error, still update local UI display state
              nextLinks[task.id] = { ...link, state: liveState };
            }
          }
        }
      })
    );

    setTaskLinks(nextLinks);
    return { checkedCount, updatedCount, mergedTaskIds };
  }, [taskLinks, tasks]);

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
      syncGithubLinkStates,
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
      syncGithubLinkStates,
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
