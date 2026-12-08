# DevBoard AI — Complete Pen-and-Paper, Architecture, AI & File-by-File Interview Prep

> **Target Interview:** December 17 | **Stack:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + React Router v7 + Supabase (Auth, PostgreSQL RLS, Triggers, RPCs, Realtime) + Gemini 2.5 Flash (`/api/gemini`) + GitHub Webhooks (`/api/github-webhook`) + Vercel

---

## 1. Pen-and-Paper / Whiteboard Diagrams (Draw These in 60 Seconds)

### A. System Architecture Diagram

```text
+-----------------------------------------------------------------------------+
| React 19 + TypeScript SPA (Vite 8, React Router v7 Lazy Routes, Tailwind v4)|
|                                                                             |
| Providers: AuthProvider -> ProjectProvider -> TaskProvider (+ Realtime)     |
| Services:  aiService (Zod + 24h Cache + Fallbacks), githubApiService (60s), |
|            projectService, taskService, collaboratorService,                |
|            notificationService, repositoryService, taskGithubLinkService    |
+-------+-----------------------------+---------------------------+-----------+
        | Supabase JWT + RLS          | POST /api/gemini (JWT)    | REST + Token
        v                             v                           v
+-------------------------------+  +--------------------------+  +------------+
| Supabase PostgreSQL + Auth    |  | Vercel Serverless API    |  | GitHub API |
|  - projects                   |  |  - api/gemini.ts         |  | /user/repos|
|  - tasks (+ assignee_id)      |  |    * Verify JWT          |  | /commits   |
|  - project_collaborators      |  |    * Rate limit (20/min) |  | /pulls     |
|  - repository_connections     |  |    * XML prompt sandbox  |  | /issues    |
|  - task_github_links          |  |    * 8.5s model cascade  |  +-----+------+
|  - github_connections         |  +--------------------------+        |
|  - notifications              |                                      | Webhook
|  - Triggers + Realtime Pub    |  +--------------------------+        | POST
|  - SECURITY DEFINER RPCs      |<-| api/github-webhook.ts    |<-------+
+-------------------------------+  |  * HMAC timingSafeEqual  |
                                   |  * Auto-complete tasks   |
                                   +--------------------------+
```

### B. Database Schema & Trigger Map

```text
auth.users (Supabase Auth)
  ├──< projects (id, user_id, name, description, status, progress, created_at)
  │      ├──< project_collaborators (id, project_id, email, role, created_at)
  │      │      └── AFTER INSERT -> trg_notify_collaborator_invited -> notifications
  │      ├──1 repository_connections (id, project_id, user_id, full_name, private, default_branch)
  │      └──< tasks (id, project_id, user_id, assignee_id, title, status, priority, due_date)
  │             ├── AFTER INSERT/UPDATE(status)/DELETE -> trg_sync_project_progress -> projects.progress
  │             ├── AFTER INSERT/UPDATE(assignee_id)   -> trg_notify_task_assigned  -> notifications
  │             └──1 task_github_links (id, task_id, link_type, github_number, state, html_url)
  ├──1 github_connections (id, user_id, github_username, access_token)
  └──< notifications (id, user_id, title, message, type, link_path, read, created_at)
```

### C. AI Request Flow (Client -> Serverless Proxy -> Gemini -> Fallback)

```text
UI Modal (Health / Breakdown / NextTasks / Magic Fill)
  │
  ▼
aiService.ts: getCachedAiResponse(key, 24h)
  ├─ HIT  ──────────────────────────────────────────► Return cached JSON (< 5ms)
  └─ MISS -> inFlightRequests Map (dedup concurrent)
               │
               ▼ POST /api/gemini { action, payload } + Bearer JWT
             api/gemini.ts
               ├─ Verify Supabase JWT (/auth/v1/user)
               ├─ Sliding-window Rate Limit (20 req / 60s / user:IP)
               ├─ Sanitize + wrap untrusted fields in <xml_tags>
               ├─ Try candidates in 8.5s budget:
               │    gemini-2.5-flash -> gemini-2.5-flash-lite -> gemini-2.0-flash
               └─ Return { data, model } OR 429/503
               │
               ▼
             aiService.ts: schema.parse(data) (Zod validation)
               ├─ VALID  ─► Write localStorage (devboard_ai_*) -> Return
               └─ ERROR/TIMEOUT ─► Deterministic Heuristic Fallback (never crashes)
```

---

## 2. File-by-File Inventory & Code Map

### Backend / Serverless / Database / Tests

| File | Role | Key Exports / Logic |
| --- | --- | --- |
| `api/gemini.ts` | Gemini AI serverless proxy | `processGeminiProxyRequest`, `verifySupabaseJwt`, `checkRateLimit` (20 req/min), `sanitizeText`, `buildPromptForAction` (XML delimiters), `callGeminiTarget` (`temperature: 0.2`, `responseMimeType: "application/json"`, `maxOutputTokens: 2048`), `CANDIDATE_TARGETS`, `FUNCTION_BUDGET_MS = 8500`. |
| `api/github-webhook.ts` | Server-side GitHub Webhook receiver | `verifyGithubSignature` (`crypto.createHmac("sha256", ...)` + `crypto.timingSafeEqual`), `extractWebhookSyncUpdate` (`pull_request`, `issues`, `ping`), `processGithubWebhookRequest`, updates `task_github_links`, auto-completes linked `tasks`, writes `notifications`. |
| `supabase/schema.sql` | Base PostgreSQL table definitions | Core DDL for `projects`, `tasks`, `github_connections`, `repository_connections`, `task_github_links`, `project_collaborators`. |
| `supabase/migrations/hardened_rls.sql` | Production security, RPCs, triggers & Realtime | `SECURITY DEFINER` helpers (`is_project_owner`, `is_same_project_owner`, `get_project_role`, `has_project_role`, `get_task_project_id`), strict policies for `Owner`/`Admin`/`Contributor`/`Viewer`, `anon` revoke, `get_project_owner_info`, `get_project_members`, `get_workspace_member_profiles`, `trg_sync_project_progress`, `notifications` table + `trg_notify_task_assigned` + `trg_notify_collaborator_invited`, `supabase_realtime` publication. |
| `tests/core.test.ts` | Native Node TypeScript test suite | 4 tests verifying `verifyGithubSignature`, `extractWebhookSyncUpdate`, `processGithubWebhookRequest`, `parseLocalDate`, and `isDateOverdue` via `node --experimental-strip-types --test`. |
| `vite.config.ts` | Vite 8 + Dev API Middleware | `localGeminiApiPlugin` mounts `/api/gemini` locally using the exact same `processGeminiProxyRequest` handler as Vercel. |
| `vercel.json` | Vercel SPA + API routing | Routes `/((?!api/).*)` to `/index.html` while keeping `/api/gemini` and `/api/github-webhook` serverless. |

### Core React Architecture (`src/App.tsx`, `src/contexts/`, `src/hooks/`)

| File | Role | Key Implementation Details |
| --- | --- | --- |
| `src/App.tsx` | Route table & code splitting | Public auth routes + `<ProtectedRoute><DashboardLayout /></ProtectedRoute>`; lazy-loads all 8 workspace pages via `React.lazy()` + `<Suspense>`. |
| `src/contexts/AuthProvider.tsx` | Supabase Auth state | Listens to `onAuthStateChange`, calls `watchForGithubProviderToken(session)`, exposes `user`, `session`, `logout`, `updateUsername`, `updatePassword`. |
| `src/contexts/ProjectContext.tsx` | Global project state + Realtime | Fetches projects once per `user.id`, subscribes to `postgres_changes` on `public.projects` so `trg_sync_project_progress` updates reflect live across users. |
| `src/contexts/TaskContext.tsx` | Global task, GitHub links & member cache + Realtime | Loads `tasks`, batch-loads `task_github_links` (`getTaskGithubLinksForTasks`) and `getWorkspaceMemberProfiles()`, optimistic updates with snapshot rollback on error, subscribes to `postgres_changes` on `tasks` and `task_github_links`, exposes `syncGithubLinkStates`. |
| `src/hooks/useProjectRole.ts` | Client-side RBAC hook | Combines `resolveProjectRole` + `getRolePermissions`, resolves collaborator role via `getUserCollaboratorRoles`. |
| `src/hooks/useProjectCollaborators.ts` | Team directory & mutations | Loads `collaborators` + `ownerInfo` (`getProjectOwnerInfo`), subscribes to `onCollaboratorsChange`, exposes `addCollaborator`, `updateRole`, `removeCollaborator`. |
| `src/hooks/useGithubCommits.ts`, `useGithubPullRequests.ts`, `useGithubIssues.ts` | Repo activity hooks | Fetch commits/PRs/issues with `allowPublicFallback = !repo.private` so teammates can view public project repos without personal GitHub OAuth. |
| `src/hooks/useProjectHealth.ts`, `useProjectBreakdown.ts`, `useTaskSuggestion.ts`, `useProductivityInsights.ts` | AI workflow hooks | Wrap `aiService.ts` calls with loading/error/refresh state for modals and dashboard. |

### Service, Validation & Utility Layers (`src/services/`, `src/schemas/`, `src/utils/`)

| File | Role | Key Exports & Details |
| --- | --- | --- |
| `src/services/aiService.ts` | AI client engine + cache + fallbacks | 6 Zod schemas, 24h `localStorage` cache (`devboard_ai_*`), `inFlightRequests` deduplication, 12s client `AbortController`, `invalidateAiCache`, `getAiCacheStats`, `clearAllAiCache`, and deterministic fallbacks (`buildHeuristicBreakdown`, `buildHeuristicHealth`, etc.). |
| `src/services/githubApiService.ts` | Resilient GitHub REST client | 10s `AbortController` timeout, 60s GET response cache + `invalidateGithubCache`, parses `401` and `403` rate-limit headers (`x-ratelimit-reset`), supports `allowPublicFallback` on public repos (`commits`, `pulls`, `issues`). |
| `src/services/collaboratorService.ts` | Team & member profile service | `getUserCollaboratorRoles`, `getProjectCollaborators` (30s cache + dedup), `getProjectOwnerInfo`, `getProjectMembers`, `getWorkspaceMemberProfiles`, `addProjectCollaborator`, `updateProjectCollaboratorRole`, `removeProjectCollaborator`. |
| `src/services/projectService.ts` | Project CRUD & progress helper | `getProjects`, `getProjectById`, `createProject`, `updateProject`, `deleteProject`, `updateProjectProgress` (ignores expected `42501` for Contributors since DB trigger `trg_sync_project_progress` reconciles it). |
| `src/services/taskService.ts` | Task CRUD & mapper | `mapTask` (maps `assignee_id` <-> `assigneeId`), `getTasks`, `createTask`, `updateTask`, `deleteTask`, maps `42501` RLS failures cleanly. |
| `src/services/notificationService.ts` | Persistent + Realtime notifications | Queries `public.notifications`, caches per-user in `localStorage` fallback, `formatNotificationTime`, `addWorkspaceNotification`, `markNotificationRead`, `markAllNotificationsRead`, `deleteNotificationById`, `clearAllUserNotifications`. |
| `src/services/githubService.ts` | GitHub OAuth connection persistence | `watchForGithubProviderToken`, `linkGithubIdentity`, `getGithubConnection`, `getGithubAccessToken` (never leaks token into general UI state), `disconnectGithub`. |
| `src/services/repositoryService.ts` | Project-to-repo connections | `getRepositoryConnection`, `getAllRepositoryConnections`, `connectRepository`, `disconnectRepository`. |
| `src/services/taskGithubLinkService.ts` | Task-to-PR/Issue linking | Batched `getTaskGithubLinksForTasks`, `linkTaskToGithub`, `updateTaskGithubLinkState`, `unlinkTaskFromGithub`. |
| `src/schemas/` | Form validation (`authSchema.ts`, `projectSchema.ts`, `taskSchema.ts`) | Client Zod schemas backing `react-hook-form` (`zodResolver`), including `assigneeId` on `taskSchema`. |
| `src/utils/permissions.ts` | Pure RBAC rules | `resolveProjectRole`, `getRolePermissions` (`canEditProject`, `canDeleteProject`, `canManageTeam`, `canManageRepo`, `canMutateTasks`). |
| `src/utils/time.ts` | Timezone-safe dates | `parseLocalDate`, `isDateOverdue`, `formatRelativeTime`. |
| `src/utils/projectProgress.ts` | Progress calculation | `calculateProjectProgress(tasks, projectId, fallback)`. |
| `src/utils/activity.ts`, `src/utils/user.ts` | Feed builder & user helpers | `buildActivityFeed`, `getDisplayName`, `getInitial`. |

### Pages & Feature Components (`src/pages/`, `src/components/`)

| File | Key Capabilities |
| --- | --- |
| `src/pages/Dashboard.tsx` | Actionable Focus Strip (`assigned to me`, `overdue`), 3-step `Workspace Quickstart`, `StatsGrid` (clickable KPI cards), `AiProductivityCard`, `TaskVelocityChart`, `GithubActivityChart` (7-day bars + public repo mode), `ProjectHealthGrid`, `RecentTasks` (`TaskItem` 1-click status cycle), `ProjectProgress`, `ActivityFeed`. |
| `src/pages/Projects.tsx` | Ownership tabs (`All` / `Owned` / `Shared`), URL-synced `statusFilter`, sort (`newest`, `oldest`, `progress`, `name`), `ProjectModal` with templates + GitHub import + Gemini starter-task generation. |
| `src/components/projects/ProjectDetails.tsx` | Live project hub: RBAC-aware AI modals (`ProjectHealthModal`, `AiTaskSuggestionModal`, `ProjectBreakdownModal`), `CollaboratorAvatarStack` -> `InviteCollaboratorModal` (real owner, role selector, self-leave), Markdown sprint report export, `+ Add Task`, task status filter + 1-click cycle + `@assignee`, Live Signals feed. |
| `src/pages/Tasks.tsx` | URL-synced search/filters (`?q=`, `?mine=1`, `?overdue=1`, `?new=1`), priority filter, **Board** (`KanbanBoard` with HTML5 DnD + WIP limit warning + `canDeleteTask` RBAC + `@assignee`), **List** (`TaskList` / `TaskCard`), **Calendar** (`CalendarView`), **Sync PRs** button, PR-Merged 1-click completion prompt. |
| `src/pages/Calendar.tsx` | Month grid (`CalendarView`), click date to create task, Next 7 Days deadlines panel, GitHub issue auto-linking on create. |
| `src/pages/RepositoryHub.tsx` | Workspace repo stats, searchable 1-click GitHub import (`0%` initial progress, notification with `linkPath`), role badges on shared projects, repo picker modal. |
| `src/pages/RepositoryDashboard.tsx` | Commits / PRs / Issues tabs, summary KPIs (`Recent Commits`, `Open PRs`, `Merged PRs`, `Open Issues`), Top Contributors chips, search, 1-click **Create Task** from any PR/Issue with auto-link + `"Linked"` state. |
| `src/pages/Settings.tsx` | Profile & Password forms, GitHub OAuth connect/disconnect, Light/Dark theme switcher, Live Workspace Diagnostics, **Clear AI Cache**, and **Export JSON**. |
| `src/components/Navbar.tsx`, `CommandPaletteModal.tsx`, `NotificationPopover.tsx` | Global `⌘K`/`Ctrl+K` quick actions (`Create New Task`, `Create New Project`, `View My Assigned Tasks`, task/project search), Realtime notification bell with Supabase persistence + `All`/`Unread`/`AI Only` filters. |

---

## 3. Pen-and-Paper Coding & SQL Questions (Practice Writing These From Scratch)

If an interviewer hands you paper/pen or opens a blank editor, these are the exact 5 patterns from DevBoard AI you should be able to sketch cleanly:

### 1. Non-Recursive PostgreSQL RBAC Function (`supabase/migrations/hardened_rls.sql`)
*Why asked:* Shows you understand RLS infinite recursion and `SECURITY DEFINER` safety.

```sql
create or replace function public.get_project_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select case
        when auth.uid() is null then null
        when exists (
            select 1 from public.projects
            where id = p_project_id and user_id = auth.uid()
        ) then 'Owner'
        else (
            select pc.role
            from public.project_collaborators pc
            where pc.project_id = p_project_id
              and lower(pc.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
            limit 1
        )
    end;
$$;
```
- **Key talking points:** `SECURITY DEFINER` bypasses cyclic RLS evaluation between `projects` and `project_collaborators`; `SET search_path = public` blocks schema search-path hijacking; `lower(email)` uses `project_collaborators_email_lower_idx` index.

### 2. Atomic Progress Sync Trigger (`supabase/migrations/hardened_rls.sql`)
*Why asked:* Shows why business invariants belong in DB triggers rather than client patches.

```sql
create or replace function public.sync_project_progress_from_tasks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_project_id uuid := coalesce(new.project_id, old.project_id);
    v_total integer;
    v_completed integer;
begin
    select count(*), count(*) filter (where status = 'Completed')
    into v_total, v_completed
    from public.tasks
    where project_id = v_project_id;

    update public.projects
    set progress = case when v_total > 0 then round((v_completed::numeric / v_total::numeric) * 100)::integer else 0 end
    where id = v_project_id;

    return null;
end;
$$;
```
- **Key talking points:** `Contributor`s cannot `UPDATE public.projects` directly (only `Owner`/`Admin` can), so client-side progress recalculation previously failed with `42501`. Running this trigger `AFTER INSERT OR UPDATE OF status OR DELETE` keeps progress atomic and consistent across concurrent edits.

### 3. Constant-Time GitHub Webhook Signature Verification (`api/github-webhook.ts`)
*Why asked:* Classic security coding question (timing attacks vs `===`).

```ts
export function verifyGithubSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!secret || !signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
  const actualBuf = Buffer.from(signatureHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
```
- **Key talking points:** Must compare raw request bytes (`rawBody`), check equal buffer length before `crypto.timingSafeEqual` (which throws on length mismatch), and use constant-time comparison to prevent timing side-channel leaks.

### 4. Optimistic UI Update with Rollback + Realtime Deduplication (`src/contexts/TaskContext.tsx`)
*Why asked:* Tests async React state reliability.

```ts
async function updateTask(task: Task): Promise<Task> {
  let previousTasks: Task[] = [];
  setTasks((prev) => {
    previousTasks = prev;
    return prev.map((t) => (t.id === task.id ? { ...t, ...task } : t));
  });
  try {
    const updated = await updateTaskService(task);
    setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    return updated;
  } catch (err) {
    setTasks(previousTasks); // Rollback snapshot
    throw err;
  }
}
```
- **Key talking points:** Functional updater avoids stale closures; rollback restores UI state on RLS `42501` or network failures while rethrowing so toasts surface errors; `INSERT` Realtime handler checks `prev.some((t) => t.id === incoming.id)` so local optimistic inserts + Realtime echoes never create duplicate cards.

### 5. Timezone-Safe Local Date Comparison (`src/utils/time.ts`)
*Why asked:* Subtle JavaScript bug interviewers love testing.

```ts
export function parseLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(dateStr);
}
```
- **Why not `new Date("2026-12-09")`?** In ECMAScript, date-only ISO strings parse as **UTC midnight**, whereas `new Date(y, m - 1, d)` parses as **local midnight**. In UTC- negative or near-midnight local comparisons, naive `new Date(dateStr)` causes off-by-one overdue bugs.

---

## 4. Top 12 Tough Interviewer Questions & Code-Grounded Answers

1. **How did you fix the `USING (true)` security vulnerability in Supabase RLS without breaking collaboration?**
   - *Answer*: `hardened_rls.sql` replaces permissive policies with role-checked policies backed by `SECURITY DEFINER` helpers (`get_project_role`, `has_project_role`) with `SET search_path = public`. `Owner` has full control + delete project; `Admin` edits project/repos/team; `Contributor` creates/updates tasks and deletes only their own (`auth.uid() = user_id`); `Viewer` is strictly read-only at both SQL and UI (`useProjectRole.ts`) layers.
2. **Why did `VITE_GEMINI_API_KEY` expose credentials, and how does `/api/gemini` fix it?**
   - *Answer*: Vite statically injects `VITE_*` variables into the public browser bundle. Refactoring behind `POST /api/gemini` (`api/gemini.ts` in Vercel + `localGeminiApiPlugin` in `vite.config.ts`) keeps `GEMINI_API_KEY` strictly on the server while verifying the caller's Supabase JWT via `/auth/v1/user`.
3. **How do you defend against Prompt Injection from GitHub commit messages or PR titles?**
   - *Answer*: Four layers: (1) Server-side prompt construction in `api/gemini.ts` using allowlisted `GeminiAction` enums; (2) `sanitizeText` stripping control characters and enforcing strict length/count bounds; (3) Wrapping untrusted inputs in XML tags (`<project_data>`, `<workspace_data>`) with instructions to treat tagged content strictly as data; (4) Strict client **Zod** validation (`aiService.ts`) before data hits React state.
4. **How do you guarantee Gemini AI works reliably inside Vercel's 10-second timeout budget during a live demo?**
   - *Answer*: `api/gemini.ts` enforces `FUNCTION_BUDGET_MS = 8500`, caps each candidate call at `<= 5500ms` via `AbortController`, and cascades across `gemini-2.5-flash` -> `gemini-2.5-flash-lite` -> `gemini-2.0-flash` (failing immediately on `400`/`401`/`403`). On the client, `aiService.ts` caches responses for 24h (`localStorage`), deduplicates concurrent calls via `inFlightRequests`, and falls back to deterministic heuristic builders if upstream fails or times out (`12s` client timeout).
5. **How does real-time collaboration stay consistent when multiple teammates edit the same Kanban board?**
   - *Answer*: `TaskContext.tsx` and `ProjectContext.tsx` subscribe to Supabase Realtime (`postgres_changes`) on `projects`, `tasks`, and `task_github_links`, deduplicating inserts by `id`. Server-side `trg_sync_project_progress` recomputes `projects.progress` atomically on every task status/count mutation, which pushes live project updates back to connected clients.
6. **Why did you move progress calculation into a PostgreSQL trigger (`trg_sync_project_progress`)?**
   - *Answer*: Previously, when a `Contributor` moved a task, `reconcileProjectProgress` tried to `UPDATE public.projects`, throwing `403`/`42501` because `projects_update_policy` restricts project updates to `Owner`/`Admin`. A `SECURITY DEFINER` trigger on `public.tasks` guarantees consistency without weakening `projects` RLS.
7. **How do collaborators see the real project owner and assignees if `auth.users` isn't directly queryable by clients?**
   - *Answer*: Via audited `SECURITY DEFINER` RPCs `get_project_owner_info`, `get_project_members`, and `get_workspace_member_profiles` (`SET search_path = public, auth`). Each RPC checks `has_project_role(...)` before returning only minimal profile columns (`user_id`, `email`, `display_name`, `role`).
8. **How do cross-user notifications work without letting users forge notifications for other accounts?**
   - *Answer*: `public.notifications` restricts client `INSERT`/`SELECT`/`UPDATE`/`DELETE` strictly to `auth.uid() = user_id`. Cross-user notifications are inserted inside PostgreSQL `SECURITY DEFINER` triggers (`trg_notify_task_assigned` and `trg_notify_collaborator_invited`), and delivered live via filtered Supabase Realtime (`user_id=eq.${userId}`) in `NotificationPopover.tsx`.
9. **How does GitHub integration work for teammates without a personal GitHub OAuth token, and how does webhook sync stay secure?**
   - *Answer*: For public project repositories (`!repo.private`), `githubApiService.ts` supports unauthenticated public REST fallback (`allowPublicFallback`) across `RepositoryDashboard`, `TaskModal`, and `GithubActivityChart` (handling `401`/`403` rate-limit headers cleanly). Server-side `/api/github-webhook` verifies `X-Hub-Signature-256` with `crypto.timingSafeEqual` and updates `task_github_links` + `tasks` via `SUPABASE_SERVICE_ROLE_KEY`.
10. **How did you prevent N+1 queries on Kanban boards and Collaborator avatars?**
    - *Answer*: `TaskContext` batch-fetches all task links in one `.in("task_id", ids)` query (`getTaskGithubLinksForTasks`) and all member display names in one `get_workspace_member_profiles()` RPC. `collaboratorService.ts` caches per-project lists for 30s (`collaboratorCache`) and deduplicates concurrent requests (`inFlightCollabRequests`).
11. **What happens in `Settings.tsx` if an interviewer asks about AI token control and observability?**
    - *Answer*: Beyond server rate limiting (`20 req/min`) and payload truncation (`32KB` body cap, max 15 tasks/commits, `maxOutputTokens: 2048`), Settings Preferences includes a **Workspace Diagnostics & Controls** card showing live project/task counts, Realtime status, active `devboard_ai_*` cache entries, one-click **Clear AI Cache**, and **Export JSON** snapshot.
12. **What would you add next if scaling DevBoard AI to 10,000 teams?**
    - *Answer*: (1) Replace the per-instance in-memory `rateLimitStore` in `api/gemini.ts` and `localStorage` AI cache with **Upstash Redis** for distributed rate limiting and shared team caching; (2) Add `assignee_id` UI email notifications (Resend/Edge Function) for unregistered invitees and task-level comments (`task_comments` table); (3) Encrypt `github_connections.access_token` via Supabase Vault and proxy all GitHub REST calls through `/api/github` for private-repo team sharing.
