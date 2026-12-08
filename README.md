# DevBoard AI — Developer Workspace & Task Intelligence 🚀

[![Live Production App](https://img.shields.io/badge/Live_App-devboard--ai--app.vercel.app-ff5500?style=for-the-badge&logo=vercel&logoColor=white)](https://devboard-ai-app.vercel.app)
[![React 19](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![Gemini 2.5 Flash](https://img.shields.io/badge/Gemini_2.5_Flash-4285F4?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)

**DevBoard AI** is a production-ready, full-stack developer workspace and task management platform engineered for software teams. It unifies project tracking, Kanban backlog management, GitHub repository metrics, and Gemini 2.5 Flash AI assistance into a single responsive dashboard.

---

## ✨ Key Features

- 🤖 **Gemini 2.5 Flash AI Engine**:
  - **Project Health Diagnostics**: Evaluates project risks, health scores (0-100), and actionable recommendations.
  - **Feature Breakdown**: Automatically decomposes feature descriptions into 5–10 structured, prioritized tasks.
  - **Task Suggestion**: Analyzes commit history and task backlog to recommend the exact next task to work on.
  - **24h Persistent Cache & Heuristic Fallback**: Caches AI responses in `localStorage` with in-flight deduplication, Zod schema validation, and deterministic heuristic fallbacks during API rate limits or outages.

- 📊 **Dynamic Task-Calculated Progress**:
    > **Progress Formula**: `Progress (%) = (Completed Tasks / Total Tasks) × 100`
  - Displays real-time task ratios (e.g. `33% (3/9 tasks)`) across project cards, dashboards, and project detail headers.

- 👥 **Team Collaborators & Access Control**:
  - Invite team members by email address and assign permission roles (`Admin`, `Contributor`, `Viewer`).
  - Displays overlapping avatar stack badges (`[A] [B] + Team`) and modal management wrappers using React `createPortal`.

- 🐙 **GitHub Repository Integration & PR Sync**:
  - Central **Repository Hub** (`/repositories`) with 1-click repository picker.
  - Live **7-day commit cadence chart**, open/merged PR counts, branch activity, and 1-click **Sync PRs** to detect merged pull requests on linked Kanban tasks.

- 🎯 **Interactive Kanban Board & Task Filters**:
  - HTML5 Drag-and-Drop across columns (`Todo`, `In Progress`, `Completed`), WIP limit warnings, search/priority/overdue filters, and 1-click **Markdown Sprint Report** export.

- 🔐 **Supabase Auth & Database Security**:
  - Secure email/password authentication, password recovery flows, and Row-Level Security (RLS) data isolation.

---

## 🛠️ Technology Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend Framework** | React 19, TypeScript, Vite 8, React Router v7 |
| **Styling & UI** | Tailwind CSS v4, Lucide React Icons, Framer Motion |
| **Form & Validation** | React Hook Form, Zod, Zod-Resolver |
| **Backend & Database** | Supabase (PostgreSQL, Row Level Security, Auth Listener) |
| **AI Engine** | Google Gemini 2.5 Flash via `/api/gemini` Serverless Proxy + Zod |
| **Deployment** | Vercel (SPA Rewrites + Serverless API Functions) |

---

## 🚀 Quick Start Guide

### 1. Prerequisites
- **Node.js**: v18.0.0 or higher
- **npm**: v9.0.0 or higher

### 2. Clone Repository & Install Dependencies
```bash
git clone https://github.com/YOUR_USERNAME/devboard-ai.git
cd devboard-ai
npm install
```

### 3. Environment Setup
Create a `.env` file in the project root:
```env
VITE_SUPABASE_URL=https://your-supabase-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
GEMINI_API_KEY=your_google_gemini_api_key
```
> Note: `GEMINI_API_KEY` is read strictly on the server (`/api/gemini` Vercel Serverless Function and Vite dev middleware) and is never bundled into client JavaScript.

### 4. Database Setup (Supabase SQL Editor)
1. Run `supabase/schema.sql` in your **Supabase SQL Editor** to create all core tables (`projects`, `tasks`, `github_connections`, `repository_connections`, `task_github_links`, `project_collaborators`).
2. Run `supabase/migrations/hardened_rls.sql` immediately afterward to enforce role-based Row Level Security (`Owner`, `Admin`, `Contributor`, `Viewer`) and eliminate permissive `USING (true)` policies:

```sql
-- See supabase/migrations/hardened_rls.sql for the complete production migration.
-- Core RBAC Enforcement Summary:
--   - projects: Owner/Admin/Contributor/Viewer can SELECT; Owner/Admin can UPDATE; Owner only DELETE.
--   - tasks: Owner/Admin/Contributor can INSERT/UPDATE; Viewer is read-only; Owner/Admin/own-Contributor can DELETE.
--   - project_collaborators: Team members can SELECT; Owner/Admin only INSERT/UPDATE.
--   - repository_connections: Team members can SELECT; Owner/Admin only manage.
--   - github_connections: Strictly scoped to auth.uid() = user_id.
```

### 5. Run Development Server
```bash
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## 📦 Production Build & Deployment

```bash
# Verify TypeScript & Vite build
npm run build

# Deploy to Vercel
npx vercel --prod
```

---

## 📄 License

This project is open-source under the **MIT License**. Engineered for modern software teams.
