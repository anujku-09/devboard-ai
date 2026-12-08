import type { CollaboratorRole, Project, ProjectCollaborator } from "../types/project";

export type ProjectRole = "Owner" | CollaboratorRole;

export interface RolePermissions {
    role: ProjectRole | null;
    canView: boolean;
    canEditProject: boolean;
    canDeleteProject: boolean;
    canManageTeam: boolean;
    canManageRepo: boolean;
    canMutateTasks: boolean;
}

export function resolveProjectRole(
    project: Pick<Project, "user_id"> | null | undefined,
    userId: string | undefined,
    userEmail: string | undefined,
    collaborators: ProjectCollaborator[] = [],
    directRole?: CollaboratorRole | null
): ProjectRole | null {
    if (!project || !userId) return null;

    if (project.user_id === userId) {
        return "Owner";
    }

    if (directRole) {
        return directRole;
    }

    if (!userEmail) return null;
    const cleanEmail = userEmail.toLowerCase();
    const match = collaborators.find((c) => c.email.toLowerCase() === cleanEmail);
    return match?.role ?? null;
}

export function getRolePermissions(role: ProjectRole | null): RolePermissions {
    const canView = role !== null;
    const isAdminOrOwner = role === "Owner" || role === "Admin";
    const canMutateTasks = role === "Owner" || role === "Admin" || role === "Contributor";

    return {
        role,
        canView,
        canEditProject: isAdminOrOwner,
        canDeleteProject: role === "Owner",
        canManageTeam: isAdminOrOwner,
        canManageRepo: isAdminOrOwner,
        canMutateTasks,
    };
}
