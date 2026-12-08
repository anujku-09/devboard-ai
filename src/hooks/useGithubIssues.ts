import { useCallback, useEffect, useState } from "react";

import { listIssues } from "../services/githubApiService";
import type { GithubIssue, RepositoryConnection } from "../types/github";

export function useGithubIssues(repo: RepositoryConnection | null) {
    const [issues, setIssues] = useState<GithubIssue[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async (forceRefresh: boolean = false) => {
        if (!repo) {
            setIssues([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const data = await listIssues(repo.owner, repo.name, forceRefresh, !repo.private);
            setIssues(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load issues.");
        } finally {
            setLoading(false);
        }
    }, [repo]);

    useEffect(() => {
        if (!repo) return;

        let active = true;
        void listIssues(repo.owner, repo.name, false, !repo.private)
            .then((data) => {
                if (active) {
                    setIssues(data);
                    setError(null);
                }
            })
            .catch((err) => {
                if (active) {
                    setError(err instanceof Error ? err.message : "Failed to load issues.");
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
        issues: repo ? issues : [],
        loading: repo ? loading : false,
        error: repo ? error : null,
        refresh,
    };
}
