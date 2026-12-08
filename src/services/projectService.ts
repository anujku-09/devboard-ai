import { supabase } from "../lib/supabase";
import { invalidateAiCache } from "./aiService";
import type { Project } from "../types/project";

export type ProjectInput = Omit<Project, "id" | "user_id" | "created_at">;

export interface ProjectRow {
    id: string;
    user_id: string;
    name: string;
    description: string;
    status: Project["status"];
    progress: number;
    created_at: string;
}

export function mapRow(row: ProjectRow): Project {
    return {
        id: row.id,
        user_id: row.user_id,
        name: row.name,
        description: row.description,
        status: row.status,
        progress: row.progress,
        created_at: row.created_at,
    };
}

export async function getProjects(): Promise<Project[]> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) return [];

    // Hardened RLS (projects_select_policy) returns both owned and collaborated projects in one query
    const { data, error } = await supabase
        .from("projects")
        .select("*")
        .order("created_at", { ascending: false });

    if (error) throw error;
    return (data ?? []).map(mapRow);
}

export async function getProjectById(id: string): Promise<Project> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error("You must be logged in to view this project.");

    const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("id", id)
        .single();

    if (error) throw error;
    return mapRow(data);
}

export async function createProject(project: ProjectInput): Promise<Project> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error("You must be logged in to create a project.");

    const { data, error } = await supabase
        .from("projects")
        .insert({
            user_id: user.id,
            name: project.name,
            description: project.description,
            status: project.status,
            progress: project.progress,
        })
        .select()
        .single();

    if (error) throw error;
    return mapRow(data);
}

export async function updateProject(id: string, updates: ProjectInput): Promise<Project> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error("You must be logged in to update a project.");

    const { data, error } = await supabase
        .from("projects")
        .update({
            name: updates.name,
            description: updates.description,
            status: updates.status,
            progress: updates.progress,
        })
        .eq("id", id)
        .select()
        .single();

    if (error) throw error;
    return mapRow(data);
}

export async function updateProjectProgress(id: string, progress: number): Promise<void> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) return;

    const { error } = await supabase
        .from("projects")
        .update({ progress })
        .eq("id", id);

    // Contributors rely on trg_sync_project_progress DB trigger instead of direct project updates
    if (error && error.code !== "42501") {
        console.warn("Project progress update skipped:", error.message);
    }
}

/**
 * Automatically recalculates and synchronizes project progress based on
 * completed tasks. Invalidates stale health diagnostics so the score
 * reflects reality.
 */
export async function reconcileProjectProgress(id: string): Promise<number> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) return 0;

    const { data: tasks, error: tasksError } = await supabase
        .from("tasks")
        .select("status")
        .eq("project_id", id);

    if (tasksError || !tasks) return 0;

    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === "Completed").length;
    const progress = total > 0 ? Math.round((completed / total) * 100) : 0;

    await updateProjectProgress(id, progress);

    invalidateAiCache(`health_${id}`);

    return progress;
}

export async function deleteProject(id: string): Promise<void> {
    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error("You must be logged in to delete a project.");

    const { error } = await supabase
        .from("projects")
        .delete()
        .eq("id", id)
        .eq("user_id", user.id);

    if (error) throw error;
}