import { useCallback, useEffect, useState } from "react";

import { listCommits } from "../services/githubApiService";
import type { GithubCommit, RepositoryConnection } from "../types/github";

export function useGithubCommits(repo: RepositoryConnection | null) {
    const [commits, setCommits] = useState<GithubCommit[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async (forceRefresh: boolean = false) => {
        if (!repo) {
            setCommits([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const data = await listCommits(repo.owner, repo.name, repo.defaultBranch, forceRefresh, !repo.private);
            setCommits(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load commits.");
        } finally {
            setLoading(false);
        }
    }, [repo]);

    useEffect(() => {
        if (!repo) return;

        let active = true;
        void listCommits(repo.owner, repo.name, repo.defaultBranch, false, !repo.private)
            .then((data) => {
                if (active) {
                    setCommits(data);
                    setError(null);
                }
            })
            .catch((err) => {
                if (active) {
                    setError(err instanceof Error ? err.message : "Failed to load commits.");
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [repo]);

    return {
        commits: repo ? commits : [],
        loading: repo ? loading : false,
        error: repo ? error : null,
        refresh,
    };
}
