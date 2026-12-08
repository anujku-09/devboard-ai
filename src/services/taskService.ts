import { supabase } from "../lib/supabase";
import { reconcileProjectProgress } from "./projectService";
import type { Task } from "../types/task";

export type TaskRow = {
  id: string;
  project_id: string;
  user_id: string;
  assignee_id?: string | null;
  title: string;
  description: string;
  status: "Todo" | "In Progress" | "Completed";
  priority: "Low" | "Medium" | "High";
  due_date: string | null;
  created_at: string;
};

export function mapTask(task: TaskRow): Task {
  return {
    id: task.id,
    projectId: task.project_id,
    userId: task.user_id,
    assigneeId: task.assignee_id ?? null,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.due_date,
    createdAt: task.created_at,
  };
}

function getUserFacingError(error: unknown): Error {
  if (typeof error === "object" && error !== null) {
    const maybeError = error as { code?: string; message?: string; details?: string; hint?: string };
    const message = maybeError.message?.toLowerCase() ?? "";

    if (maybeError.code === "42501" || message.includes("permission denied") || message.includes("row level security")) {
      return new Error(
        "Supabase is blocking task writes. Run the SQL from supabase/schema.sql in the Supabase SQL editor so the tasks table has the correct permissions and policies."
      );
    }
  }

  if (error instanceof Error) {
    return error;
  }

  return new Error("Failed to complete the task request.");
}

export async function getTasks(): Promise<Task[]> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return [];

  // Hardened RLS (tasks_select_policy) scopes tasks to all owned & collaborated projects in one query
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw getUserFacingError(error);
  return (data ?? []).map(mapTask);
}

export async function createTask(task: Omit<Task, "id" | "createdAt">): Promise<Task> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) throw new Error("You must be logged in to create a task.");

  const insertPayload: Record<string, unknown> = {
    project_id: task.projectId,
    user_id: user.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    due_date: task.dueDate,
  };
  if (task.assigneeId !== undefined) {
    insertPayload.assignee_id = task.assigneeId || null;
  }

  const { data, error } = await supabase
    .from("tasks")
    .insert(insertPayload)
    .select()
    .single();

  if (error) throw getUserFacingError(error);
  const created = mapTask(data as TaskRow);

  // Automatically keep project progress in sync with task completion
  void reconcileProjectProgress(created.projectId).catch((err) => {
    console.warn("Background progress reconciliation failed:", err);
  });

  return created;
}

export async function updateTask(task: Partial<Omit<Task, "createdAt">> & { id: string }): Promise<Task> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) throw new Error("You must be logged in to update a task.");

  const updatePayload: Record<string, unknown> = {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    due_date: task.dueDate,
  };
  if (task.assigneeId !== undefined) {
    updatePayload.assignee_id = task.assigneeId || null;
  }

  const { data, error } = await supabase
    .from("tasks")
    .update(updatePayload)
    .eq("id", task.id)
    .select()
    .single();

  if (error) throw getUserFacingError(error);
  const updated = mapTask(data as TaskRow);

  // Automatically keep project progress in sync with task completion
  void reconcileProjectProgress(updated.projectId).catch((err) => {
    console.warn("Background progress reconciliation failed:", err);
  });

  return updated;
}

export async function deleteTask(id: string): Promise<void> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) throw new Error("You must be logged in to delete a task.");

  const { data: existing } = await supabase
    .from("tasks")
    .select("project_id")
    .eq("id", id)
    .single();

  const { error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", id);

  if (error) throw getUserFacingError(error);

  if (existing?.project_id) {
    void reconcileProjectProgress(existing.project_id).catch((err) => {
      console.warn("Background progress reconciliation failed:", err);
    });
  }
}
