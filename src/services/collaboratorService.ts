import { supabase } from "../lib/supabase";
import type { ProjectCollaborator, CollaboratorRole } from "../types/project";

interface CollaboratorRow {
    id: string;
    project_id: string;
    email: string;
    role: CollaboratorRole;
    created_at: string;
}

const COLLAB_CACHE_TTL_MS = 30_000;
const COLLAB_EVENT = "devboard:collaborators_change";

const collaboratorCache = new Map<string, { timestamp: number; data: ProjectCollaborator[] }>();
const inFlightCollabRequests = new Map<string, Promise<ProjectCollaborator[]>>();

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = error.message?.toLowerCase() ?? "";
    return error.code === "42P01" || error.code === "PGRST205" || msg.includes("does not exist");
}

function notifyCollaboratorChange(projectId: string) {
    collaboratorCache.delete(projectId);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(COLLAB_EVENT, { detail: { projectId } }));
    }
}

export function onCollaboratorsChange(
    projectId: string,
    listener: () => void
): () => void {
    if (typeof window === "undefined") return () => {};
    const handler = (event: Event) => {
        const custom = event as CustomEvent<{ projectId?: string }>;
        if (!custom.detail?.projectId || custom.detail.projectId === projectId) {
            listener();
        }
    };
    window.addEventListener(COLLAB_EVENT, handler);
    return () => window.removeEventListener(COLLAB_EVENT, handler);
}

function mapCollaborator(row: CollaboratorRow): ProjectCollaborator {
    return {
        id: row.id,
        projectId: row.project_id,
        email: row.email,
        role: row.role,
        createdAt: row.created_at,
    };
}

function deduplicateCollaborators(list: ProjectCollaborator[]): ProjectCollaborator[] {
    const seen = new Set<string>();
    return list.filter((item) => {
        const lower = item.email.toLowerCase();
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
    });
}

function getLocalCollaborators(projectId: string): ProjectCollaborator[] {
    try {
        const raw = localStorage.getItem(`collaborators_${projectId}`);
        const parsed: ProjectCollaborator[] = raw ? JSON.parse(raw) : [];
        return deduplicateCollaborators(parsed);
    } catch {
        return [];
    }
}

export async function getUserCollaboratorRoles(userEmail: string): Promise<Record<string, CollaboratorRole>> {
    const cleanEmail = userEmail.trim().toLowerCase();
    if (!cleanEmail) return {};

    const rolesMap: Record<string, CollaboratorRole> = {};
    try {
        const { data, error } = await supabase
            .from("project_collaborators")
            .select("project_id, role")
            .ilike("email", cleanEmail);

        if (!error && data) {
            for (const row of data as Array<{ project_id: string; role: CollaboratorRole }>) {
                rolesMap[row.project_id] = row.role;
            }
        }
    } catch {
        // Ignore transient network failures
    }

    return rolesMap;
}

export async function getProjectCollaborators(projectId: string): Promise<ProjectCollaborator[]> {
    const cached = collaboratorCache.get(projectId);
    if (cached && Date.now() - cached.timestamp <= COLLAB_CACHE_TTL_MS) {
        return cached.data;
    }

    const existingPromise = inFlightCollabRequests.get(projectId);
    if (existingPromise) {
        return existingPromise;
    }

    const promise = (async () => {
        const { data, error } = await supabase
            .from("project_collaborators")
            .select("*")
            .eq("project_id", projectId)
            .order("created_at", { ascending: true });

        if (error) {
            if (isMissingTableError(error)) {
                return getLocalCollaborators(projectId);
            }
            throw new Error(error.message || "Failed to load project collaborators.");
        }

        const mapped = deduplicateCollaborators(((data ?? []) as CollaboratorRow[]).map(mapCollaborator));
        collaboratorCache.set(projectId, { timestamp: Date.now(), data: mapped });
        return mapped;
    })().finally(() => {
        inFlightCollabRequests.delete(projectId);
    });

    inFlightCollabRequests.set(projectId, promise);
    return promise;
}

export async function addProjectCollaborator(
    projectId: string,
    email: string,
    role: CollaboratorRole
): Promise<ProjectCollaborator> {
    const cleanEmail = email.trim().toLowerCase();

    const existing = await getProjectCollaborators(projectId);
    if (existing.some((c) => c.email.toLowerCase() === cleanEmail)) {
        throw new Error("This email address has already been added to the team.");
    }

    const { data, error } = await supabase
        .from("project_collaborators")
        .insert({
            project_id: projectId,
            email: cleanEmail,
            role,
        })
        .select()
        .single();

    if (error) {
        if (error.code === "23505") {
            throw new Error("This email address has already been added to the team.");
        }
        if (error.code === "42501" || error.message.toLowerCase().includes("row-level security")) {
            throw new Error("Only project Owners and Admins can invite collaborators.");
        }
        throw new Error(error.message || "Failed to add collaborator.");
    }

    const created = mapCollaborator(data as CollaboratorRow);
    notifyCollaboratorChange(projectId);
    return created;
}

export interface ProjectOwnerInfo {
    userId: string;
    email: string;
    displayName: string;
}

export interface ProjectMember {
    userId: string | null;
    email: string;
    displayName: string;
    role: string;
}

export interface WorkspaceMemberProfile {
    userId: string;
    email: string;
    displayName: string;
}

export async function getProjectOwnerInfo(projectId: string): Promise<ProjectOwnerInfo | null> {
    try {
        const { data, error } = await supabase.rpc("get_project_owner_info", {
            p_project_id: projectId,
        });

        if (error || !Array.isArray(data) || data.length === 0) {
            return null;
        }

        const row = data[0] as { user_id: string; email: string; display_name: string };
        return {
            userId: row.user_id,
            email: row.email,
            displayName: row.display_name,
        };
    } catch {
        return null;
    }
}

export async function getProjectMembers(projectId: string): Promise<ProjectMember[]> {
    try {
        const { data, error } = await supabase.rpc("get_project_members", {
            p_project_id: projectId,
        });

        if (error || !Array.isArray(data)) {
            return [];
        }

        return (data as Array<{ user_id: string | null; email: string; display_name: string; role: string }>).map(
            (row) => ({
                userId: row.user_id,
                email: row.email,
                displayName: row.display_name,
                role: row.role,
            })
        );
    } catch {
        return [];
    }
}

export async function getWorkspaceMemberProfiles(): Promise<Record<string, WorkspaceMemberProfile>> {
    try {
        const { data, error } = await supabase.rpc("get_workspace_member_profiles");
        if (error || !Array.isArray(data)) {
            return {};
        }

        const map: Record<string, WorkspaceMemberProfile> = {};
        for (const row of data as Array<{ user_id: string; email: string; display_name: string }>) {
            map[row.user_id] = {
                userId: row.user_id,
                email: row.email,
                displayName: row.display_name,
            };
        }
        return map;
    } catch {
        return {};
    }
}

export async function updateProjectCollaboratorRole(
    projectId: string,
    id: string,
    role: CollaboratorRole
): Promise<ProjectCollaborator> {
    const { data, error } = await supabase
        .from("project_collaborators")
        .update({ role })
        .eq("id", id)
        .select()
        .single();

    if (error) {
        if (error.code === "42501" || error.message.toLowerCase().includes("row-level security")) {
            throw new Error("Only project Owners and Admins can update collaborator roles.");
        }
        throw new Error(error.message || "Failed to update collaborator role.");
    }

    const updated = mapCollaborator(data as CollaboratorRow);
    notifyCollaboratorChange(projectId);
    return updated;
}

export async function removeProjectCollaborator(projectId: string, id: string): Promise<void> {
    const { error } = await supabase
        .from("project_collaborators")
        .delete()
        .eq("id", id);

    if (error) {
        if (error.code === "42501" || error.message.toLowerCase().includes("row-level security")) {
            throw new Error("Only project Owners and Admins can remove collaborators.");
        }
        throw new Error(error.message || "Failed to remove collaborator.");
    }

    notifyCollaboratorChange(projectId);
}
