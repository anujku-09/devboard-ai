import { useCallback, useEffect, useState } from "react";

import {
    connectGithub,
    disconnectGithub,
    getGithubConnection,
    watchForGithubProviderToken,
} from "../services/githubService";
import type { GithubConnection } from "../types/github";

function readOAuthUrlError(): string | null {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const errorCode = params.get("error_code");
    const errorDesc = params.get("error_description");
    const errorParam = params.get("error");

    if (!errorCode && !errorParam) return null;
    if (errorCode === "identity_already_exists") {
        return "This GitHub account is already linked to another DevBoard AI user account. Please log into that account in Supabase to unlink it, or use a different GitHub account.";
    }
    return errorDesc || errorParam || "Failed to link GitHub account.";
}

export function useGithubConnection() {
    const [connection, setConnection] = useState<GithubConnection | null>(null);
    const [loading, setLoading] = useState(true);
    const [connecting, setConnecting] = useState(false);
    const [error, setError] = useState<string | null>(readOAuthUrlError);

    const refresh = useCallback(async () => {
        setLoading(true);

        try {
            const existing = await getGithubConnection();
            setConnection(existing);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load GitHub connection.");
        } finally {
            setLoading(false);
        }
    }, []);

    // Clean URL query string after OAuth redirect error detection
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get("error_code") || params.get("error")) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }, []);

    useEffect(() => {
        let active = true;
        void getGithubConnection()
            .then((existing) => {
                if (active) setConnection(existing);
            })
            .catch((err) => {
                if (active) {
                    setError(err instanceof Error ? err.message : "Failed to load GitHub connection.");
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        const unwatch = watchForGithubProviderToken((newConnection) => {
            setConnection(newConnection);
            setConnecting(false);
            setError(null);
        });

        return unwatch;
    }, []);

    const connect = useCallback(async () => {
        setConnecting(true);
        setError(null);

        try {
            await connectGithub();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to start GitHub connection.");
            setConnecting(false);
        }
    }, []);

    const disconnect = useCallback(async () => {
        setError(null);

        try {
            await disconnectGithub();
            setConnection(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to disconnect GitHub.");
        }
    }, []);

    return {
        connection,
        loading,
        connecting,
        error,
        connect,
        disconnect,
        refresh,
    };
}
