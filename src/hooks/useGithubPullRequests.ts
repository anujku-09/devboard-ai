import { useCallback, useEffect, useState } from "react";

import { listPullRequests } from "../services/githubApiService";
import type { GithubPullRequest, RepositoryConnection } from "../types/github";

export function useGithubPullRequests(repo: RepositoryConnection | null) {
    const [pullRequests, setPullRequests] = useState<GithubPullRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async (forceRefresh: boolean = false) => {
        if (!repo) {
            setPullRequests([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const data = await listPullRequests(repo.owner, repo.name, forceRefresh, !repo.private);
            setPullRequests(data);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load pull requests.");
        } finally {
            setLoading(false);
        }
    }, [repo]);

    useEffect(() => {
        if (!repo) return;

        let active = true;
        void listPullRequests(repo.owner, repo.name, false, !repo.private)
            .then((data) => {
                if (active) {
                    setPullRequests(data);
                    setError(null);
                }
            })
            .catch((err) => {
                if (active) {
                    setError(err instanceof Error ? err.message : "Failed to load pull requests.");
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
        pullRequests: repo ? pullRequests : [],
        loading: repo ? loading : false,
        error: repo ? error : null,
        refresh,
    };
}
