import { Link } from "react-router-dom";
import { Plus, UserCheck, AlertCircle } from "lucide-react";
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
import { getDisplayName } from "../utils/user";
import { isDateOverdue } from "../utils/time";

function Dashboard() {
    const { user } = useAuth();
    const { tasks } = useTasks();
    const { projects } = useProjects();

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
