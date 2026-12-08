import { useMemo } from "react";
import { useAuth } from "./useAuth";
import { useProjectCollaborators } from "./useProjectCollaborators";
import { getRolePermissions, resolveProjectRole, type RolePermissions } from "../utils/permissions";
import type { Project } from "../types/project";

export function useProjectRole(project: Project | null | undefined): RolePermissions & { loading: boolean } {
    const { user } = useAuth();
    const { collaborators, loading } = useProjectCollaborators(project?.id);

    const permissions = useMemo(() => {
        const role = resolveProjectRole(project, user?.id, user?.email ?? undefined, collaborators);
        return getRolePermissions(role);
    }, [project, user?.id, user?.email, collaborators]);

    return { ...permissions, loading };
}
