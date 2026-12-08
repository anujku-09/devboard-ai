# DevBoard AI — Technical Interview Defense Kit

> **Live Demo & Placement Interview Reference** | Target Date: **December 17**  
> **Stack:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Supabase (Auth & PostgreSQL RLS) + Gemini 2.5 Flash (`/api/gemini` Serverless Proxy) + Vercel

---

## 1. End-to-End Architecture & Data Flow

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ React 19 + TypeScript SPA (Vite 8, React Router v7, Tailwind v4)       │
│  ├─ AuthProvider (src/contexts/AuthProvider.tsx)                        │
│  ├─ ProjectProvider (src/contexts/ProjectContext.tsx)                   │
│  ├─ RBAC Permissions (src/utils/permissions.ts, useProjectRole.ts)      │
│  └─ AI Client Engine (src/services/aiService.ts + Zod + 24h Cache)      │
└───────────────┬─────────────────────────────┬───────────────────────────┘
                │ Supabase JWT + RLS          │ POST /api/gemini (JWT)
                ▼                             ▼
┌───────────────────────────────┐  ┌──────────────────────────────────────┐
│ Supabase PostgreSQL + Auth    │  │ Vercel Serverless Function           │
│  ├─ projects, tasks           │  │ (api/gemini.ts & Vite dev middleware)│
│  ├─ project_collaborators     │  │  ├─ Verifies Supabase JWT            │
│  ├─ repository_connections    │  │  ├─ Sliding-window rate limit        │
│  ├─ task_github_links         │  │  ├─ Wraps inputs in XML delimiters   │
│  └─ github_connections        │  │  └─ Calls Gemini 2.5 Flash (8.5s cap)│
└───────────────────────────────┘  └──────────────────────────────────────┘
                │
                ▼ GitHub REST API (Bearer OAuth token from github_connections)
       api.github.com (/user/repos, /commits, /pulls, /issues)
```

### Key Data Flows
1. **Authentication & GitHub Identity Linking (`src/services/authService.ts`, `src/services/githubService.ts`)**:
   - Email/password login via `supabase.auth.signInWithPassword`, wrapped in `AuthProvider` and `ProtectedRoute`.
   - GitHub integration uses `supabase.auth.linkIdentity({ provider: "github", scopes: "read:user repo" })`. Because Supabase only exposes `session.provider_token` once immediately after the OAuth redirect, `watchForGithubProviderToken` listens to `onAuthStateChange` and persists the token to `github_connections`.
2. **Dynamic Progress Reconciliation (`src/utils/projectProgress.ts`, `src/services/projectService.ts`, `src/services/taskService.ts`)**:
   - Every task mutation (`createTask`, `updateTask`, `deleteTask`) triggers `reconcileProjectProgress(projectId)`, which recomputes `Math.round((completed / total) * 100)`, updates `projects.progress` in PostgreSQL, and calls `invalidateAiCache(\`health_\${id}\`)` so AI Health Diagnostics never reads stale cached metrics.
3. **Commit-Driven AI Task Recommendations (`src/components/projects/AiTaskSuggestionModal.tsx`, `src/services/aiService.ts`)**:
   - Fetches up to 30 commits from `githubApiService.listCommits(owner, repo, branch)`.
   - Evaluates 3 states in `suggestNextTasksBatch`:
     - **Active Backlog (`uncompleted.length > 0`)**: Sends top 15 uncompleted tasks + 10 recent commits -> selects 2–4 highest-priority backlog items.
     - **Zero Pending Tasks + Repo Connected**: Sends up to 15 commit messages -> infers 3–5 concrete next milestone tasks (`isNewInferredTask: true`).
     - **Fresh Project (No Tasks, No Repo, Description > 5 chars)**: Generates 3 foundational kickoff tasks.
4. **AI Proxy, Caching, Validation & Fallback (`api/gemini.ts`, `src/services/aiService.ts`)**:
   - Client checks `localStorage` (`devboard_ai_*`, 24-hour TTL) + `inFlightRequests` Map for concurrent deduplication.
   - Cache misses call `POST /api/gemini` with `{ action, payload }` and Supabase JWT.
   - Server validates JWT, enforces 20 req/min rate limiting, sanitizes and isolates user data in XML tags, and rotates across `gemini-2.5-flash` -> `gemini-2.5-flash-lite` -> `gemini-2.0-flash` within an 8.5s serverless budget.
   - Client validates returned JSON with **Zod** schemas (`projectHealthSchema`, `breakdownSchema`, `suggestionBatchSchema`, etc.). If the API fails, times out, or hits quota, **deterministic heuristic fallbacks** compute valid, workspace-grounded responses so the UI never breaks.

---

## 2. Deep-Dive Engineering Talking Points

### Key Architecture Trade-offs
- **Why React 19 + TypeScript + Supabase + Vercel?**
  - **PostgreSQL + RLS** gives database-enforced multi-tenant authorization without maintaining a custom Express/NestJS CRUD backend.
  - **Vite 8 + React 19 + Tailwind CSS v4** yields fast production builds (`tsc -b && vite build`) with strict compile-time type safety across forms (React Hook Form + Zod) and API contracts.
  - **Vercel Serverless Functions (`api/gemini.ts`) + Vite dev middleware (`vite.config.ts`)** share the exact same `processGeminiProxyRequest` handler so local development and production behave identically with zero code duplication.
- **Route-Level Code Splitting & Shared Contexts (`App.tsx`, `TaskContext.tsx`, `ProjectContext.tsx`):**
  - Authenticated routes are lazy-loaded via `React.lazy()` + `<Suspense>`, shrinking initial JS payload.
  - `TaskProvider` centralizes tasks and batch-fetches `task_github_links` via `getTaskGithubLinksForTasks()`—eliminating 6x duplicate task queries on Dashboard and N+1 queries on Kanban cards—while `collaboratorService.ts` deduplicates per-project collaborator queries with a 30s TTL cache and event broadcast.
  - Global `⌘K` / `Ctrl+K` `CommandPaletteModal` (`src/components/CommandPaletteModal.tsx`) enables instant keyboard navigation across projects, tasks, and workspace actions.
- **How AI Caching + Deduplication + Heuristic Fallbacks Cut Latency & Cost:**
  - **24h `localStorage` TTL**: Repeat modal opens consume **0 API tokens** and render in `< 5ms` while offering an explicit **Refresh** button (`forceRefresh = true`).
  - **In-flight Promise Deduplication**: Rapid double-clicks or simultaneous component mounts share one `fetch("/api/gemini")` promise via `inFlightRequests`.
  - **Event-driven Cache Invalidation**: Task mutations invalidate `devboard_ai_health_${projectId}` via `invalidateAiCache`, keeping cached AI diagnostics aligned with real task completion.
  - **Heuristic Fallback Layer**: When Gemini hits Free Tier limits (429), 503 overload, or network timeouts, deterministic heuristics inspect real task priorities, overdue dates, repo linkage, and commit messages to keep workflows uninterrupted.

---

## 3. Engineering Maturity & Security Story

During a pre-deployment security audit of DevBoard AI, I uncovered and remediated **three critical production vulnerabilities**:

1. **Over-Permissive Supabase RLS (`USING (true)` / `WITH CHECK (true)`)**:
   - *Vulnerability*: In `supabase/schema.sql`, `tasks` and `project_collaborators` had `USING (true)` / `WITH CHECK (true)` policies for `authenticated` users. Any logged-in user could read/modify any user's tasks, harvest collaborator emails across tenants, or self-insert as `Admin` onto another user's project. Additionally, `Viewer` collaborators were not blocked from mutating projects or tasks.
   - *Fix (`supabase/migrations/hardened_rls.sql`)*: Replaced all permissive policies with role-aware RLS powered by `SECURITY DEFINER` SQL helper functions (`get_project_role`, `has_project_role`, `is_same_project_owner`, `get_task_project_id` with `SET search_path = public` to prevent infinite RLS recursion and search-path hijacking). Enforced strict privileges for `Owner`, `Admin`, `Contributor`, and `Viewer` across `projects`, `tasks`, `project_collaborators`, `repository_connections`, and `task_github_links`, revoked `anon` grants, and added performance/uniqueness indexes.
2. **Client-Side Gemini API Key Exposure (`VITE_GEMINI_API_KEY`)**:
   - *Vulnerability*: Vite injects any `VITE_*` variable into the public client JS bundle (`dist/assets/*.js`), allowing anyone inspecting Network/DevTools to extract the Gemini API key.
   - *Fix (`api/gemini.ts`, `vite.config.ts`, `src/services/aiService.ts`)*: Removed `VITE_GEMINI_API_KEY` from all `src/` files and routed AI requests through a server-side `POST /api/gemini` endpoint (`GEMINI_API_KEY` read only on the server, authenticated with the user's Supabase JWT).
3. **UI-Layer RBAC & Unvalidated AI Output Parsing**:
   - *Vulnerability*: Role enforcement existed only in the invite modal UI, and raw `JSON.parse()` on LLM responses risked runtime crashes if fields were missing.
   - *Fix*: Added `src/utils/permissions.ts` + `src/hooks/useProjectRole.ts` to enforce read-only UI for `Viewer`s across Kanban, TaskList, ProjectCard, ProjectDetails, and Team modals; added Zod validation and deterministic heuristic fallbacks for every AI endpoint; fixed `invalidateAiCache` prefix mismatch and `useTasks` error swallowing.

---

## 4. Top 10 Tough Interviewer Questions & Code-Grounded Answers

1. **How do you prevent infinite recursion in Supabase RLS when `projects` policies check `project_collaborators` and `project_collaborators` policies check `projects`?**
   - *Answer*: In `supabase/migrations/hardened_rls.sql`, I encapsulate role lookups inside `SECURITY DEFINER` PostgreSQL functions (`get_project_role`, `has_project_role`, `is_project_owner`) with `SET search_path = public`. Because `SECURITY DEFINER` executes with the function owner's privileges, PostgreSQL evaluates membership without re-triggering RLS policies cyclically, while `revoke all ... from public` and `grant execute ... to authenticated` restrict direct exposure.
2. **Why store collaborator invites by `email` instead of `user_id`? What are the security implications?**
   - *Answer*: Email invites let owners add teammates *before* they sign up for DevBoard AI. The trade-off is that RLS must match `lower(email) = lower(auth.jwt() ->> 'email')`, which relies on Supabase verifying email ownership during signup/OAuth. To harden this further in production, I'd require verified emails (`email_confirmed_at IS NOT NULL`) and backfill `collaborator_user_id` upon first login.
3. **How do you protect against Prompt Injection from GitHub commit messages or task descriptions?**
   - *Answer*: First, prompts are built exclusively on the server in `api/gemini.ts`—clients can only send an allowlisted `action` enum and bounded `payload` fields, never raw system prompts. Second, `sanitizeText` strips control characters and enforces strict length limits (e.g., 200 chars/commit, max 15 items). Third, untrusted user/repo strings are wrapped in `<workspace_data>` / `<project_metrics>` delimiters with explicit instructions to treat tagged content as data only, and outputs are strictly validated with Zod (`src/services/aiService.ts`) before reaching React state.
4. **How do you control Gemini token costs and prevent bill shock?**
   - *Answer*: Four layers: (1) Input slicing on the server (max 15 tasks, 15 commits, 12 health snapshot tasks, capped string lengths) and `maxOutputTokens: 2048`; (2) 24-hour `localStorage` caching (`devboard_ai_*`) with explicit opt-in refresh; (3) In-flight promise deduplication (`inFlightRequests` Map) so concurrent clicks issue only one request; (4) Per-user/IP sliding-window rate limiting (20 req/min) in `api/gemini.ts`.
5. **What happens if two team members drag/update Kanban cards concurrently (race conditions)?**
   - *Answer*: Currently, `useTasks.ts` uses optimistic UI updates with snapshot rollback on network failure (`setTasks(previousTasks)`). At database level, `tasks` updates are last-write-wins per row, and `reconcileProjectProgress` recalculates `Math.round((completed / total) * 100)` idempotently from current PostgreSQL rows rather than incrementing/decrementing a counter—preventing progress drift. To prevent stale overwrites on individual task fields at larger scale, I would add an `updated_at` / `version` optimistic-locking check (`WHERE id = $1 AND version = $2`).
6. **Why did you remove `VITE_GEMINI_API_KEY` and how do you handle Vercel's 10-second serverless timeout?**
   - *Answer*: `VITE_*` variables are statically inlined into the Vite production bundle and visible to anyone. Moving calls to `/api/gemini` keeps `GEMINI_API_KEY` strictly server-side. Because Vercel Hobby functions have a 10s limit, `api/gemini.ts` enforces an 8.5s total `FUNCTION_BUDGET_MS` with per-model `AbortController` timeouts (`<= 5.5s`), failing fast to `503` so the client's 12s timeout triggers the deterministic heuristic fallback instead of hitting a `504` gateway timeout.
7. **Is `github_connections.access_token` safe in PostgreSQL?**
   - *Answer*: Today it is protected by strict `auth.uid() = user_id` RLS and never returned in `getGithubConnection()` (only `getGithubAccessToken()` fetches it for GitHub REST calls). However, because the browser still calls `api.github.com` directly, a stricter next step for enterprise hardening is encrypting `access_token` with Supabase Vault/pgcrypto and proxying GitHub REST calls through `/api/github` alongside `/api/gemini`.
8. **How does your database indexing strategy support growth?**
   - *Answer*: In `supabase/migrations/hardened_rls.sql`, I added B-tree indexes on `projects(user_id)`, `tasks(project_id)`, `tasks(user_id)`, `project_collaborators(project_id)`, and an expression index on `project_collaborators(lower(email))` plus a unique composite index `(project_id, lower(email))`. Because `get_project_role` filters by `project_id` and `lower(email)`, that expression index prevents sequential scans during RLS checks as collaborator rows grow.
9. **What happens when GitHub returns a 403 rate limit or 401 expired OAuth token?**
   - *Answer*: `src/services/githubApiService.ts` uses a 10s `AbortController` timeout, detects `401` to prompt reconnection in Settings, and inspects `403` + `x-ratelimit-remaining === "0"` + `x-ratelimit-reset` to surface the exact reset timestamp. Importantly, `AiTaskSuggestionModal.tsx` wraps `listCommits` in a `try/catch` so a GitHub outage degrades gracefully to backlog/description-based AI suggestions rather than blocking the modal.
10. **What would you refactor next if DevBoard AI scaled to 10,000 active teams?**
    - *Answer*: (1) Move AI caching and rate limiting from `localStorage`/in-memory Maps to **Upstash Redis** for cross-device cache sharing and distributed rate limiting across serverless instances; (2) Replace `useTaskGithubLink(task.id)` per-card calls with the existing batch helper `getTaskGithubLinksForTasks(taskIds)` in `taskGithubLinkService.ts` to eliminate N+1 queries on large Kanban boards; (3) Move `reconcileProjectProgress` into a PostgreSQL trigger on `tasks` (`AFTER INSERT OR UPDATE OR DELETE`) so progress consistency is guaranteed atomically at the DB layer.
