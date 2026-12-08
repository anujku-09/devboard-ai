import { useCallback, useEffect, useState } from "react";
import {
    getProjectCollaborators,
    getProjectOwnerInfo,
    addProjectCollaborator,
    updateProjectCollaboratorRole,
    removeProjectCollaborator,
    onCollaboratorsChange,
    type ProjectOwnerInfo,
} from "../services/collaboratorService";
import type { ProjectCollaborator, CollaboratorRole } from "../types/project";

export function useProjectCollaborators(projectId: string | undefined) {
    const [collaborators, setCollaborators] = useState<ProjectCollaborator[]>([]);
    const [ownerInfo, setOwnerInfo] = useState<ProjectOwnerInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        if (!projectId) {
            setCollaborators([]);
            setOwnerInfo(null);
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const [data, owner] = await Promise.all([
                getProjectCollaborators(projectId),
                getProjectOwnerInfo(projectId),
            ]);
            setCollaborators(data);
            setOwnerInfo(owner);
        } catch (err) {
            console.error("Failed to load collaborators:", err);
            setError(err instanceof Error ? err.message : "Failed to load project collaborators.");
        } finally {
            setLoading(false);
        }
    }, [projectId]);

    useEffect(() => {
        if (!projectId) return;

        let active = true;
        void Promise.all([
            getProjectCollaborators(projectId),
            getProjectOwnerInfo(projectId),
        ])
            .then(([data, owner]) => {
                if (active) {
                    setCollaborators(data);
                    setOwnerInfo(owner);
                    setError(null);
                }
            })
            .catch((err) => {
                if (active) {
                    console.error("Failed to load collaborators:", err);
                    setError(err instanceof Error ? err.message : "Failed to load project collaborators.");
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        const unsubscribe = onCollaboratorsChange(projectId, () => {
            void refresh();
        });

        return () => {
            active = false;
            unsubscribe();
        };
    }, [refresh, projectId]);

    const addCollaborator = useCallback(
        async (email: string, role: CollaboratorRole) => {
            if (!projectId) return;
            setError(null);
            try {
                const created = await addProjectCollaborator(projectId, email, role);
                setCollaborators((prev) => [
                    ...prev.filter((c) => c.email.toLowerCase() !== email.toLowerCase()),
                    created,
                ]);
            } catch (err) {
                console.error("Failed to add collaborator:", err);
                setError(err instanceof Error ? err.message : "Failed to add collaborator.");
                throw err;
            }
        },
        [projectId]
    );

    const updateRole = useCallback(
        async (id: string, role: CollaboratorRole) => {
            if (!projectId) return;
            setError(null);
            try {
                const updated = await updateProjectCollaboratorRole(projectId, id, role);
                setCollaborators((prev) => prev.map((c) => (c.id === id ? updated : c)));
            } catch (err) {
                console.error("Failed to update collaborator role:", err);
                setError(err instanceof Error ? err.message : "Failed to update role.");
                throw err;
            }
        },
        [projectId]
    );

    const removeCollaborator = useCallback(
        async (id: string) => {
            if (!projectId) return;
            setError(null);
            try {
                await removeProjectCollaborator(projectId, id);
                setCollaborators((prev) => prev.filter((c) => c.id !== id));
            } catch (err) {
                console.error("Failed to remove collaborator:", err);
                setError(err instanceof Error ? err.message : "Failed to remove collaborator.");
                throw err;
            }
        },
        [projectId]
    );

    return {
        collaborators: projectId ? collaborators : [],
        ownerInfo: projectId ? ownerInfo : null,
        loading: projectId ? loading : false,
        error: projectId ? error : null,
        addCollaborator,
        updateRole,
        removeCollaborator,
        refresh,
    };
}
