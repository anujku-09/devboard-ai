import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
    GitBranch,
    GitCommit,
    GitPullRequest,
    GitMerge,
    ExternalLink,
    CheckCircle,
    RefreshCw,
} from "lucide-react";
import { Link } from "react-router-dom";

import { useGithubConnection } from "../../hooks/useGithubConnection";
import { getAllRepositoryConnections } from "../../services/repositoryService";
import {
    invalidateGithubCache,
    listCommits,
    listPullRequests,
} from "../../services/githubApiService";
import type { GithubCommit, GithubPullRequest, RepositoryConnection } from "../../types/github";

function toLocalDateKey(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function GithubActivityChart() {
    const { connection, loading: authLoading } = useGithubConnection();

    const [repoConnections, setRepoConnections] = useState<RepositoryConnection[]>([]);
    const [commits, setCommits] = useState<GithubCommit[]>([]);
    const [pullRequests, setPullRequests] = useState<GithubPullRequest[]>([]);
    const [metricsLoading, setMetricsLoading] = useState(false);
    const [metricsError, setMetricsError] = useState<string | null>(null);

    const loadMetrics = useCallback(async (forceRefresh: boolean = false) => {
        setMetricsLoading(true);
        setMetricsError(null);

        try {
            if (forceRefresh) {
                invalidateGithubCache("/repos/");
            }

            const repos = await getAllRepositoryConnections();
            setRepoConnections(repos);

            const fetchableRepos = repos.filter((r) => Boolean(connection) || !r.private);
            if (fetchableRepos.length === 0) {
                setCommits([]);
                setPullRequests([]);
                return;
            }

            // Deduplicate if multiple workspace projects link the same GitHub repository
            const uniqueRepos = Array.from(
                new Map(fetchableRepos.map((r) => [r.fullName.toLowerCase(), r])).values()
            ).slice(0, 5);

            const results = await Promise.allSettled(
                uniqueRepos.map(async (repo) => {
                    const [repoCommits, repoPRs] = await Promise.all([
                        listCommits(repo.owner, repo.name, repo.defaultBranch, forceRefresh, !repo.private),
                        listPullRequests(repo.owner, repo.name, forceRefresh, !repo.private),
                    ]);
                    return { repoCommits, repoPRs };
                })
            );

            const allCommits: GithubCommit[] = [];
            const allPRs: GithubPullRequest[] = [];
            let firstError: string | null = null;

            for (const res of results) {
                if (res.status === "fulfilled") {
                    allCommits.push(...res.value.repoCommits);
                    allPRs.push(...res.value.repoPRs);
                } else if (!firstError) {
                    firstError =
                        res.reason instanceof Error
                            ? res.reason.message
                            : "Unable to load GitHub repository activity.";
                }
            }

            setCommits(allCommits);
            setPullRequests(allPRs);

            if (allCommits.length === 0 && allPRs.length === 0 && firstError) {
                setMetricsError(firstError);
            }
        } catch (err) {
            setMetricsError(
                err instanceof Error ? err.message : "Failed to load GitHub activity."
            );
        } finally {
            setMetricsLoading(false);
        }
    }, [connection]);

    useEffect(() => {
        if (authLoading) return;
        let active = true;

        void getAllRepositoryConnections()
            .then(async (repos) => {
                if (!active) return;
                setRepoConnections(repos);
                const fetchableRepos = repos.filter((r) => Boolean(connection) || !r.private);
                if (fetchableRepos.length === 0) {
                    setCommits([]);
                    setPullRequests([]);
                    return;
                }

                const uniqueRepos = Array.from(
                    new Map(fetchableRepos.map((r) => [r.fullName.toLowerCase(), r])).values()
                ).slice(0, 5);

                const results = await Promise.allSettled(
                    uniqueRepos.map(async (repo) => {
                        const [repoCommits, repoPRs] = await Promise.all([
                            listCommits(repo.owner, repo.name, repo.defaultBranch, false, !repo.private),
                            listPullRequests(repo.owner, repo.name, false, !repo.private),
                        ]);
                        return { repoCommits, repoPRs };
                    })
                );

                if (!active) return;
                const allCommits: GithubCommit[] = [];
                const allPRs: GithubPullRequest[] = [];
                let firstError: string | null = null;

                for (const res of results) {
                    if (res.status === "fulfilled") {
                        allCommits.push(...res.value.repoCommits);
                        allPRs.push(...res.value.repoPRs);
                    } else if (!firstError) {
                        firstError =
                            res.reason instanceof Error
                                ? res.reason.message
                                : "Unable to load GitHub repository activity.";
                    }
                }

                setCommits(allCommits);
                setPullRequests(allPRs);
                if (allCommits.length === 0 && allPRs.length === 0 && firstError) {
                    setMetricsError(firstError);
                }
            })
            .catch((err) => {
                if (active) {
                    setMetricsError(
                        err instanceof Error ? err.message : "Failed to load GitHub activity."
                    );
                }
            });

        return () => {
            active = false;
        };
    }, [authLoading, connection]);

    const dailyCommitBuckets = useMemo(() => {
        const countByDay = new Map<string, number>();
        for (const c of commits) {
            if (!c.date) continue;
            const parsed = new Date(c.date);
            if (Number.isNaN(parsed.getTime())) continue;
            const key = toLocalDateKey(parsed);
            countByDay.set(key, (countByDay.get(key) ?? 0) + 1);
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const days: Array<{ key: string; label: string; count: number }> = [];
        for (let offset = 6; offset >= 0; offset -= 1) {
            const d = new Date(today);
            d.setDate(today.getDate() - offset);
            const key = toLocalDateKey(d);
            const label = d.toLocaleDateString("en-US", { weekday: "short" });
            days.push({ key, label, count: countByDay.get(key) ?? 0 });
        }
        return days;
    }, [commits]);

    const maxDailyCommits = useMemo(
        () => Math.max(1, ...dailyCommitBuckets.map((d) => d.count)),
        [dailyCommitBuckets]
    );

    const commitsLast7Days = useMemo(
        () => dailyCommitBuckets.reduce((sum, d) => sum + d.count, 0),
        [dailyCommitBuckets]
    );

    const openPrCount = useMemo(
        () => pullRequests.filter((p) => p.state === "open" || p.state === "draft").length,
        [pullRequests]
    );

    const mergedPrCount = useMemo(
        () => pullRequests.filter((p) => p.state === "merged").length,
        [pullRequests]
    );

    return (
        <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.1 }}
            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark p-4 sm:p-6 shadow-xs space-y-4 sm:space-y-5 max-w-full overflow-hidden"
        >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-2xl bg-ember/10 p-2 text-ember shrink-0">
                        <GitBranch size={20} />
                    </div>
                    <div className="min-w-0">
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">Version Control</p>
                        <h2 className="text-sm sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
                            GitHub Activity & PR Velocity
                        </h2>
                    </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    {(connection || repoConnections.some((r) => !r.private)) && (
                        <button
                            type="button"
                            onClick={() => void loadMetrics(true)}
                            disabled={metricsLoading}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-ember hover:bg-slate-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
                            title="Refresh live GitHub commit & PR metrics"
                            aria-label="Refresh GitHub activity"
                        >
                            <RefreshCw size={13} className={metricsLoading ? "animate-spin" : ""} />
                        </button>
                    )}

                    {connection ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-signal/20 bg-signal/10 text-signal text-[11px] sm:text-xs font-semibold">
                            <CheckCircle size={12} />
                            Connected
                        </span>
                    ) : repoConnections.some((r) => !r.private) ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-blue-500/20 bg-blue-500/10 text-blue-400 text-[11px] sm:text-xs font-semibold">
                            Public Feed
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-300 dark:border-white/10 text-slate-500 text-[11px] sm:text-xs font-semibold">
                            Disconnected
                        </span>
                    )}
                </div>
            </div>

            {authLoading ? (
                <div className="h-36 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
            ) : connection || repoConnections.some((r) => !r.private) ? (
                <div className="space-y-3 sm:space-y-4">
                    {/* Account Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-3">
                        <div className="flex items-center gap-3 min-w-0">
                            {connection?.avatarUrl ? (
                                <img
                                    src={connection.avatarUrl}
                                    alt={connection.githubUsername}
                                    className="h-8 w-8 sm:h-9 sm:w-9 rounded-full shrink-0"
                                />
                            ) : (
                                <span className="h-8 w-8 sm:h-9 sm:w-9 rounded-full bg-ember/10 text-ember flex items-center justify-center font-bold shrink-0 text-xs sm:text-sm">
                                    {connection ? connection.githubUsername.charAt(0).toUpperCase() : "GH"}
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <p className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm truncate">
                                    {connection ? `@${connection.githubUsername}` : "Public Project Repositories"}
                                </p>
                                <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                                    {repoConnections.length > 0
                                        ? `${repoConnections.length} linked project repo${repoConnections.length === 1 ? "" : "s"}`
                                        : "No project repositories linked yet"}
                                </p>
                            </div>
                        </div>

                        <Link
                            to={connection && repoConnections.length > 0 ? "/repositories" : "/settings"}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-ember hover:underline shrink-0 self-start sm:self-auto"
                        >
                            <ExternalLink size={13} />
                            <span>{connection ? (repoConnections.length > 0 ? "Repo Hub" : "Settings") : "Connect OAuth"}</span>
                        </Link>
                    </div>

                    {metricsError && (
                        <p className="text-xs text-danger font-medium">{metricsError}</p>
                    )}

                    {/* 7-Day Commit Activity Bar Chart */}
                    {repoConnections.length > 0 ? (
                        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-surface-dark-raised/60 p-3 space-y-2.5">
                            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <span>7-Day Commit Cadence</span>
                                <span className="font-mono text-slate-700 dark:text-slate-200 font-semibold">
                                    {metricsLoading ? "Syncing..." : `${commitsLast7Days} commit${commitsLast7Days === 1 ? "" : "s"}`}
                                </span>
                            </div>

                            <div className="grid grid-cols-7 gap-1.5 items-end h-20 pt-2">
                                {dailyCommitBuckets.map((day) => {
                                    const heightPct = day.count === 0 ? 8 : Math.max(18, Math.round((day.count / maxDailyCommits) * 100));
                                    return (
                                        <div
                                            key={day.key}
                                            className="flex flex-col items-center justify-end gap-1 h-full group"
                                            title={`${day.key}: ${day.count} commit${day.count === 1 ? "" : "s"}`}
                                        >
                                            <span className="text-[9px] font-mono text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity leading-none">
                                                {day.count}
                                            </span>
                                            <div className="w-full flex-1 flex items-end">
                                                <motion.div
                                                    initial={{ height: 0 }}
                                                    animate={{ height: `${heightPct}%` }}
                                                    transition={{ duration: 0.35 }}
                                                    className={`w-full rounded-t-md transition-colors ${
                                                        day.count > 0
                                                            ? "bg-ember group-hover:bg-ember-dark"
                                                            : "bg-slate-200 dark:bg-white/10"
                                                    }`}
                                                />
                                            </div>
                                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                {day.label}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ) : (
                        <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-3 text-center text-xs text-slate-500 dark:text-slate-400">
                            Link a GitHub repository in{" "}
                            <Link to="/repositories" className="text-ember font-semibold hover:underline">
                                Repository Hub
                            </Link>{" "}
                            to visualize live commits & PR metrics.
                        </div>
                    )}

                    {/* Live Summary Metrics */}
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 flex items-center gap-2 min-w-0">
                            <span className="p-1.5 rounded-lg bg-ember/10 text-ember shrink-0 hidden sm:inline-flex">
                                <GitCommit size={15} />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">Commits</p>
                                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white font-mono">
                                    {commits.length}
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 flex items-center gap-2 min-w-0">
                            <span className="p-1.5 rounded-lg bg-signal/10 text-signal shrink-0 hidden sm:inline-flex">
                                <GitPullRequest size={15} />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">Open PRs</p>
                                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white font-mono">
                                    {openPrCount}
                                </p>
                            </div>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2.5 flex items-center gap-2 min-w-0">
                            <span className="p-1.5 rounded-lg bg-purple-500/10 text-purple-400 shrink-0 hidden sm:inline-flex">
                                <GitMerge size={15} />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[9px] sm:text-[10px] uppercase font-semibold text-slate-400 truncate">Merged PRs</p>
                                <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white font-mono">
                                    {mergedPrCount}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-4 sm:p-6 text-center text-xs sm:text-sm space-y-3">
                    <p className="text-slate-500 dark:text-slate-400 text-xs">
                        Connect your GitHub account to sync repositories, commits, and pull requests directly to your workspace.
                    </p>
                    <Link
                        to="/settings"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-ember text-ink text-xs sm:text-sm font-medium hover:bg-ember-dark transition-colors"
                    >
                        Connect GitHub
                    </Link>
                </div>
            )}
        </motion.div>
    );
}

export default GithubActivityChart;
