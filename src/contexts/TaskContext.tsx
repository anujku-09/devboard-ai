import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { supabase } from "../lib/supabase";
import {
  getTasks,
  mapTask,
  createTask as createTaskService,
  updateTask as updateTaskService,
  deleteTask as deleteTaskService,
  type TaskRow,
} from "../services/taskService";
import {
  getTaskGithubLinksForTasks,
  mapLink as mapTaskGithubLink,
  linkTaskToGithub as linkTaskToGithubService,
  unlinkTaskFromGithub as unlinkTaskFromGithubService,
  updateTaskGithubLinkState,
  type TaskGithubLinkRow,
} from "../services/taskGithubLinkService";
import {
  getWorkspaceMemberProfiles,
  type WorkspaceMemberProfile,
} from "../services/collaboratorService";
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
  memberProfiles: Record<string, WorkspaceMemberProfile>;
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
  const [memberProfiles, setMemberProfiles] = useState<Record<string, WorkspaceMemberProfile>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshTasks = useCallback(async () => {
    if (!user?.id) {
      setTasks([]);
      setTaskLinks({});
      setMemberProfiles({});
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [data, profiles] = await Promise.all([
        getTasks(),
        getWorkspaceMemberProfiles().catch(() => ({})),
      ]);
      setTasks(data);
      setMemberProfiles(profiles);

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
    if (!user?.id) return;
    let active = true;

    void Promise.all([
      getTasks(),
      getWorkspaceMemberProfiles().catch(() => ({})),
    ])
      .then(async ([data, profiles]) => {
        if (!active) return;
        setTasks(data);
        setMemberProfiles(profiles);
        setError(null);

        const ids = data.map((t) => t.id);
        if (ids.length > 0) {
          const links = await getTaskGithubLinksForTasks(ids).catch(() => ({}));
          if (active) setTaskLinks(links);
        } else {
          setTaskLinks({});
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load tasks.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;

    const channel = supabase
      .channel(`devboard-tasks-realtime-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const incoming = mapTask(payload.new as TaskRow);
            setTasks((prev) =>
              prev.some((t) => t.id === incoming.id)
                ? prev.map((t) => (t.id === incoming.id ? incoming : t))
                : [incoming, ...prev]
            );
          } else if (payload.eventType === "UPDATE") {
            const incoming = mapTask(payload.new as TaskRow);
            setTasks((prev) => prev.map((t) => (t.id === incoming.id ? incoming : t)));
          } else if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id?: string })?.id;
            if (!deletedId) return;
            setTasks((prev) => prev.filter((t) => t.id !== deletedId));
            setTaskLinks((prev) => {
              if (!prev[deletedId]) return prev;
              const next = { ...prev };
              delete next[deletedId];
              return next;
            });
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "task_github_links" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const incoming = mapTaskGithubLink(payload.new as TaskGithubLinkRow);
            setTaskLinks((prev) => ({ ...prev, [incoming.taskId]: incoming }));
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as { id?: string; task_id?: string };
            setTaskLinks((prev) => {
              const targetKey =
                oldRow.task_id ??
                Object.keys(prev).find((k) => prev[k]?.id === oldRow.id);
              if (!targetKey || !prev[targetKey]) return prev;
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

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

  const userId = user?.id;

  const value = useMemo<TaskContextType>(
    () => ({
      tasks: userId ? tasks : [],
      taskLinks: userId ? taskLinks : {},
      memberProfiles: userId ? memberProfiles : {},
      loading: userId ? loading : false,
      error: userId ? error : null,
      refreshTasks,
      createTask,
      updateTask,
      deleteTask,
      linkTaskToGithub,
      unlinkTaskFromGithub,
      syncGithubLinkStates,
    }),
    [
      userId,
      tasks,
      taskLinks,
      memberProfiles,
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

// eslint-disable-next-line react-refresh/only-export-components
export function useTasksContext() {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error("useTasksContext must be used inside TaskProvider");
  }
  return context;
}

export default TaskProvider;
