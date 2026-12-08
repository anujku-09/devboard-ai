# DevBoard AI — Workspace Context & Engineering Rules

## Architecture Overview
- **Stack:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + React Router v7 + Supabase (Auth & PostgreSQL RLS) + Gemini 2.5 Flash (`/api/gemini`) + Vercel.
- **Auth & State:** `AuthProvider` (`src/contexts/AuthProvider.tsx`) + `ProjectProvider` (`src/contexts/ProjectContext.tsx`) + `TaskProvider` (`src/contexts/TaskContext.tsx` — shared tasks + batched `taskLinks`). Custom hooks in `src/hooks/` (`useTasks`, `useProjects`, `useProjectRole`, `useGithubConnection`, `useProjectHealth`, `useProjectBreakdown`, `useTaskSuggestion`, `useProductivityInsights`).
- **AI Engine (`api/gemini.ts` + `src/services/aiService.ts`):**
  - Never call Gemini directly from `src/` or introduce `VITE_GEMINI_API_KEY`. All AI calls go through `POST /api/gemini` with `{ action, payload }` and Supabase JWT.
  - Local `npm run dev` serves `/api/gemini` via `localGeminiApiPlugin` in `vite.config.ts` using the exact same `processGeminiProxyRequest` handler.
  - Responses are cached in `localStorage` (`devboard_ai_*`, 24h TTL), deduplicated in-flight, validated with Zod, and backed by deterministic heuristic fallbacks.
  - Use `invalidateAiCache(\`health_\${projectId}\`)` whenever task completion changes.

## Directory Structure
- `api/gemini.ts` — Vercel Serverless Function & shared Gemini proxy (JWT auth, rate limit, prompt builder, 8.5s timeout budget).
- `supabase/schema.sql` — Base PostgreSQL schema.
- `supabase/migrations/hardened_rls.sql` — Production RBAC/RLS policies (`Owner`, `Admin`, `Contributor`, `Viewer`) + indexes.
- `src/pages/` — Route pages (`Dashboard`, `Projects`, `Tasks`, `Calendar`, `RepositoryHub`, `RepositoryDashboard`, `Settings`, auth pages).
- `src/components/` — Feature UI (`projects/`, `tasks/`, `dashboard/`, `analytics/`, `calendar/`).
- `src/services/` — Supabase, GitHub REST, AI proxy, and notification data access.
- `src/utils/permissions.ts` & `src/hooks/useProjectRole.ts` — Client RBAC resolution (`canEditProject`, `canDeleteProject`, `canManageTeam`, `canManageRepo`, `canMutateTasks`).
- `src/schemas/` — Zod form validation schemas (`authSchema`, `projectSchema`, `taskSchema`).

## Conventions & Guardrails
- **RBAC:** `Viewer` must remain strictly read-only in both UI (`useProjectRole`, `writableProjectIds`) and SQL RLS. Only `Owner` may delete projects; `Owner`/`Admin` manage team and repos.
- **Error Handling:** `useTasks` rethrows mutation errors after optimistic rollback so modals/toasts surface failures. Always attach `.catch()` to background promises.
- **Routing & Search:** `src/App.tsx` lazy-loads route pages via `React.lazy` + `Suspense`; `Navbar.tsx` + `CommandPaletteModal.tsx` provide global `⌘K`/`Ctrl+K` quick search.
- **GitHub & Dates:** `githubApiService.ts` enforces 10s timeouts, 60s in-memory GET caching, and `401`/`403` rate-limit parsing. Use `parseLocalDate`/`isDateOverdue` from `src/utils/time.ts` for `YYYY-MM-DD` due dates.
- **Windows Build Note:** Run `cmd /c npm run build` (`tsc -b && vite build`) to verify changes across both `src/` and `api/`.
