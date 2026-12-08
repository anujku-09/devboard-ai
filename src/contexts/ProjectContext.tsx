import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { supabase } from "../lib/supabase";
import type { Project } from "../types/project";
import {
  getProjects,
  mapRow as mapProject,
  createProject as createProjectService,
  updateProject as updateProjectService,
  deleteProject as deleteProjectService,
  type ProjectInput,
  type ProjectRow,
} from "../services/projectService";

interface ProjectContextType {
  projects: Project[];
  loading: boolean;
  error: string | null;
  createProject: (project: ProjectInput) => Promise<Project>;
  updateProject: (id: string, updates: ProjectInput) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  refreshProjects: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextType | null>(null);

function ProjectProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshProjects = useCallback(async () => {
    if (!user?.id) {
      setProjects([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await getProjects();
      setProjects(data);
    } catch (err) {
      console.error(err);
      const rawMessage = err instanceof Error ? err.message : "Failed to load projects.";
      if (
        rawMessage.toLowerCase().includes("does not exist") ||
        rawMessage.toLowerCase().includes("could not find the table")
      ) {
        setError("The \"projects\" table doesn't exist in your Supabase project yet. Run supabase/schema.sql in the Supabase SQL editor, then retry.");
      } else {
        setError(rawMessage);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;

    void getProjects()
      .then((data) => {
        if (active) {
          setProjects(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error(err);
        const rawMessage = err instanceof Error ? err.message : "Failed to load projects.";
        if (
          rawMessage.toLowerCase().includes("does not exist") ||
          rawMessage.toLowerCase().includes("could not find the table")
        ) {
          setError("The \"projects\" table doesn't exist in your Supabase project yet. Run supabase/schema.sql in the Supabase SQL editor, then retry.");
        } else {
          setError(rawMessage);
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
      .channel(`devboard-projects-realtime-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "projects" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const incoming = mapProject(payload.new as ProjectRow);
            setProjects((prev) =>
              prev.some((p) => p.id === incoming.id)
                ? prev.map((p) => (p.id === incoming.id ? incoming : p))
                : [incoming, ...prev]
            );
          } else if (payload.eventType === "UPDATE") {
            const incoming = mapProject(payload.new as ProjectRow);
            setProjects((prev) => prev.map((p) => (p.id === incoming.id ? incoming : p)));
          } else if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id?: string })?.id;
            if (deletedId) {
              setProjects((prev) => prev.filter((p) => p.id !== deletedId));
            }
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const createProject = useCallback(async (project: ProjectInput): Promise<Project> => {
    const newProject = await createProjectService(project);
    setProjects((prev) => [newProject, ...prev]);
    return newProject;
  }, []);

  const updateProject = useCallback(async (id: string, updates: ProjectInput) => {
    const updated = await updateProjectService(id, updates);
    setProjects((prev) => prev.map((project) => (project.id === id ? updated : project)));
  }, []);

  const deleteProject = useCallback(async (id: string) => {
    await deleteProjectService(id);
    setProjects((prev) => prev.filter((project) => project.id !== id));
  }, []);

  const userId = user?.id;

  const value = useMemo<ProjectContextType>(() => ({
    projects: userId ? projects : [],
    loading: userId ? loading : false,
    error: userId ? error : null,
    createProject,
    updateProject,
    deleteProject,
    refreshProjects,
  }), [userId, projects, loading, error, createProject, updateProject, deleteProject, refreshProjects]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProjectsContext() {
  const context = useContext(ProjectContext);
  if (!context) {
    throw new Error("useProjectsContext must be used inside ProjectProvider");
  }
  return context;
}

export default ProjectProvider;
