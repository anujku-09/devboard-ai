import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, UserCheck, AlertCircle, CheckCircle2, Sparkles, X, ArrowRight } from "lucide-react";
import StatsGrid from "../components/dashboard/StatsGrid";
import RecentTasks from "../components/dashboard/RecentTasks";
import ProjectProgress from "../components/dashboard/ProjectProgress";
import ActivityFeed from "../components/dashboard/ActivityFeed";
import AiProductivityCard from "../components/dashboard/AiProductivityCard";
import TaskVelocityChart from "../components/analytics/TaskVelocityChart";
import GithubActivityChart from "../components/analytics/GithubActivityChart";
import ProjectHealthGrid from "../components/analytics/ProjectHealthGrid";
import { useAuth } from "../hooks/useAuth";
import { useTasks } from "../hooks/useTasks";
import { useProjects } from "../hooks/useProjects";
import { useGithubConnection } from "../hooks/useGithubConnection";
import { getDisplayName } from "../utils/user";
import { isDateOverdue } from "../utils/time";

function Dashboard() {
    const { user } = useAuth();
    const { tasks, loading: tasksLoading } = useTasks();
    const { projects, loading: projectsLoading } = useProjects();
    const { connection: githubConnection } = useGithubConnection();
    const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
        try {
            return localStorage.getItem("devboard_onboarding_dismissed") === "1";
        } catch {
            return false;
        }
    });

    function handleDismissOnboarding() {
        setOnboardingDismissed(true);
        try {
            localStorage.setItem("devboard_onboarding_dismissed", "1");
        } catch {
            // Ignore storage errors
        }
    }

    const showQuickstart =
        !projectsLoading &&
        !tasksLoading &&
        !onboardingDismissed &&
        (projects.length === 0 || tasks.length === 0);

    const myOpenTasksCount = tasks.filter(
        (t) => user?.id && t.assigneeId === user.id && t.status !== "Completed"
    ).length;
    const overdueCount = tasks.filter((t) => isDateOverdue(t.dueDate, t.status)).length;

    return (
        <div className="space-y-4 sm:space-y-6 max-w-full overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200">
                        Welcome back, {getDisplayName(user)}
                    </p>

                    <Link
                        to="/tasks?mine=1"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-ember/30 bg-ember/10 text-ember text-[11px] font-semibold hover:bg-ember/20 transition-colors"
                    >
                        <UserCheck size={11} />
                        <span>{myOpenTasksCount} assigned to me</span>
                    </Link>

                    {overdueCount > 0 && (
                        <Link
                            to="/tasks?overdue=1"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-danger/30 bg-danger/10 text-danger text-[11px] font-semibold hover:bg-danger/20 transition-colors"
                        >
                            <AlertCircle size={11} />
                            <span>{overdueCount} overdue</span>
                        </Link>
                    )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <Link
                        to="/projects?new=1"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-ember/40 hover:text-ember transition-colors"
                    >
                        <Plus size={12} />
                        <span>New Project</span>
                    </Link>
                    <Link
                        to="/tasks?new=1"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-ember text-ink text-xs font-semibold hover:bg-ember-dark transition-colors"
                    >
                        <Plus size={12} />
                        <span>New Task</span>
                    </Link>
                </div>
            </div>

            {showQuickstart && (
                <div className="rounded-2xl border border-ember/30 bg-ember/5 p-4 sm:p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <Sparkles size={16} className="text-ember shrink-0" />
                            <div>
                                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                    Workspace Quickstart
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Complete these 3 steps to unlock live AI sprint diagnostics and GitHub tracking.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleDismissOnboarding}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors"
                            aria-label="Dismiss quickstart"
                        >
                            <X size={15} />
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {[
                            {
                                done: Boolean(githubConnection),
                                step: "1. Connect GitHub",
                                desc: "Sync repos, commits, PRs & issues.",
                                to: "/settings",
                            },
                            {
                                done: projects.length > 0,
                                step: "2. Create or Import Project",
                                desc: "Start from template or 1-click GitHub import.",
                                to: "/projects?new=1",
                            },
                            {
                                done: tasks.length > 0,
                                step: "3. Generate Tasks with AI",
                                desc: "Use AI Breakdown or add your first task.",
                                to: projects.length > 0 ? `/projects/${projects[0].id}` : "/tasks?new=1",
                            },
                        ].map((item) => (
                            <Link
                                key={item.step}
                                to={item.to}
                                className={`flex items-center justify-between gap-2 p-3 rounded-xl border transition-colors ${
                                    item.done
                                        ? "border-signal/30 bg-signal/5 text-signal"
                                        : "border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark hover:border-ember/40"
                                }`}
                            >
                                <div className="min-w-0">
                                    <p className="text-xs font-bold flex items-center gap-1.5 text-slate-900 dark:text-white">
                                        <CheckCircle2
                                            size={13}
                                            className={item.done ? "text-signal shrink-0" : "text-slate-300 dark:text-slate-600 shrink-0"}
                                        />
                                        <span className="truncate">{item.step}</span>
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                        {item.desc}
                                    </p>
                                </div>
                                <ArrowRight size={13} className="text-slate-400 shrink-0" />
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            <StatsGrid />

            <AiProductivityCard tasks={tasks} projects={projects} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                <TaskVelocityChart tasks={tasks} />
                <GithubActivityChart />
            </div>

            <ProjectHealthGrid projects={projects} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                <RecentTasks />
                <ProjectProgress />
            </div>

            <ActivityFeed />
        </div>
    );
}

export default Dashboard;
