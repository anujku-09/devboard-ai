import { getGithubAccessToken } from "./githubService";
import type {
    GithubCommit,
    GithubIssue,
    GithubPullRequest,
    GithubRepo,
    IssueState,
    PullRequestState,
} from "../types/github";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_CACHE_TTL_MS = 60_000;

const githubCache = new Map<string, { timestamp: number; data: unknown }>();
const inFlightGithubRequests = new Map<string, Promise<unknown>>();

export function invalidateGithubCache(pathPrefix?: string): void {
    if (!pathPrefix) {
        githubCache.clear();
        return;
    }
    for (const key of githubCache.keys()) {
        if (key.startsWith(pathPrefix)) {
            githubCache.delete(key);
        }
    }
}

interface GithubApiRepo {
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
    private: boolean;
    html_url: string;
    description: string | null;
    default_branch: string;
    updated_at: string;
}

function mapRepo(repo: GithubApiRepo): GithubRepo {
    return {
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        owner: repo.owner.login,
        private: repo.private,
        htmlUrl: repo.html_url,
        description: repo.description,
        defaultBranch: repo.default_branch,
        updatedAt: repo.updated_at,
    };
}

async function githubRequest<T>(
    path: string,
    forceRefresh: boolean = false,
    allowPublicFallback: boolean = false
): Promise<T> {
    if (!forceRefresh) {
        const cached = githubCache.get(path);
        if (cached && Date.now() - cached.timestamp <= GITHUB_CACHE_TTL_MS) {
            return cached.data as T;
        }
    }

    const existing = inFlightGithubRequests.get(path) as Promise<T> | undefined;
    if (existing && !forceRefresh) {
        return existing;
    }

    const token = await getGithubAccessToken();

    if (!token && !allowPublicFallback) {
        throw new Error("Connect your GitHub account in Settings before browsing repositories.");
    }

    const requestPromise = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);

        try {
            const headers: Record<string, string> = {
                Accept: "application/vnd.github+json",
            };
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }

            const response = await fetch(`${GITHUB_API_BASE}${path}`, {
                headers,
                signal: controller.signal,
            });

            if (response.status === 401) {
                throw new Error("Your GitHub connection has expired. Reconnect it in Settings.");
            }

            if (response.status === 404 && !token) {
                throw new Error("This repository is private. Connect your GitHub account in Settings to view it.");
            }

            if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
                const resetEpoch = Number(response.headers.get("x-ratelimit-reset") || "0");
                const resetTime = resetEpoch
                    ? new Date(resetEpoch * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                    : "soon";
                throw new Error(`GitHub API rate limit reached. Quota resets at ${resetTime}.`);
            }

            if (!response.ok) {
                throw new Error(`GitHub API request failed (${response.status}).`);
            }

            const data = (await response.json()) as T;
            githubCache.set(path, { timestamp: Date.now(), data });
            return data;
        } catch (err) {
            if (err instanceof Error && err.name === "AbortError") {
                throw new Error("GitHub API request timed out. Please try again.", { cause: err });
            }
            throw err;
        } finally {
            clearTimeout(timer);
        }
    })().finally(() => {
        inFlightGithubRequests.delete(path);
    });

    inFlightGithubRequests.set(path, requestPromise);
    return requestPromise;
}

interface GithubApiCommitAuthor {
    login: string;
    avatar_url: string;
}

interface GithubApiCommit {
    sha: string;
    html_url: string;
    commit: {
        message: string;
        author: { name: string; date: string } | null;
    };
    author: GithubApiCommitAuthor | null;
}

function mapCommit(commit: GithubApiCommit): GithubCommit {
    return {
        sha: commit.sha,
        message: commit.commit.message.split("\n")[0],
        authorName: commit.commit.author?.name ?? commit.author?.login ?? "Unknown",
        authorLogin: commit.author?.login ?? null,
        authorAvatarUrl: commit.author?.avatar_url ?? null,
        date: commit.commit.author?.date ?? "",
        htmlUrl: commit.html_url,
    };
}

export async function listUserRepositories(): Promise<GithubRepo[]> {
    const repos = await githubRequest<GithubApiRepo[]>(
        "/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member"
    );

    return repos.map(mapRepo);
}

export async function listCommits(
    owner: string,
    repo: string,
    branch: string,
    forceRefresh: boolean = false,
    allowPublicFallback: boolean = true
): Promise<GithubCommit[]> {
    const commits = await githubRequest<GithubApiCommit[]>(
        `/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=30`,
        forceRefresh,
        allowPublicFallback
    );

    return commits.map(mapCommit);
}

interface GithubApiPullRequest {
    id: number;
    number: number;
    title: string;
    state: "open" | "closed";
    draft: boolean;
    merged_at: string | null;
    html_url: string;
    user: { login: string; avatar_url: string } | null;
    created_at: string;
    updated_at: string;
}

function mapPullRequest(pr: GithubApiPullRequest): GithubPullRequest {
    let state: PullRequestState;

    if (pr.draft) {
        state = "draft";
    } else if (pr.merged_at) {
        state = "merged";
    } else {
        state = pr.state;
    }

    return {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        state,
        authorLogin: pr.user?.login ?? "unknown",
        authorAvatarUrl: pr.user?.avatar_url ?? null,
        htmlUrl: pr.html_url,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
    };
}

export async function listPullRequests(
    owner: string,
    repo: string,
    forceRefresh: boolean = false,
    allowPublicFallback: boolean = true
): Promise<GithubPullRequest[]> {
    const pulls = await githubRequest<GithubApiPullRequest[]>(
        `/repos/${owner}/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=20`,
        forceRefresh,
        allowPublicFallback
    );

    return pulls.map(mapPullRequest);
}

interface GithubApiIssueLabel {
    name: string;
    color: string;
}

interface GithubApiIssue {
    id: number;
    number: number;
    title: string;
    body?: string | null;
    state: IssueState;
    html_url: string;
    user: { login: string; avatar_url: string } | null;
    created_at: string;
    updated_at: string;
    comments: number;
    labels: Array<GithubApiIssueLabel | string>;
    pull_request?: Record<string, unknown>;
}

function mapIssue(issue: GithubApiIssue): GithubIssue {
    return {
        id: issue.id,
        number: issue.number,
        title: issue.title,
        body: issue.body ?? null,
        state: issue.state,
        authorLogin: issue.user?.login ?? "unknown",
        authorAvatarUrl: issue.user?.avatar_url ?? null,
        htmlUrl: issue.html_url,
        createdAt: issue.created_at,
        updatedAt: issue.updated_at,
        commentsCount: issue.comments,
        labels: issue.labels.map((label) =>
            typeof label === "string"
                ? { name: label, color: "gray" }
                : { name: label.name, color: label.color }
        ),
    };
}

export async function listIssues(
    owner: string,
    repo: string,
    forceRefresh: boolean = false,
    allowPublicFallback: boolean = true
): Promise<GithubIssue[]> {
    const issues = await githubRequest<GithubApiIssue[]>(
        `/repos/${owner}/${repo}/issues?state=all&sort=updated&direction=desc&per_page=20`,
        forceRefresh,
        allowPublicFallback
    );

    // GitHub returns pull requests in the /issues endpoint; filter them out
    return issues.filter((issue) => !issue.pull_request).map(mapIssue);
}