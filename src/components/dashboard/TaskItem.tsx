import { useState } from "react";
import { UserCheck } from "lucide-react";
import type { Task } from "../../types/task";
import { isDateOverdue, parseLocalDate } from "../../utils/time";

const statusStyles: Record<Task["status"], string> = {
    Todo: "bg-slate-500/10 text-slate-500 dark:text-slate-400",
    "In Progress": "bg-signal/10 text-signal",
    Completed: "bg-ember/10 text-ember",
};

const nextStatusMap: Record<Task["status"], Task["status"]> = {
    Todo: "In Progress",
    "In Progress": "Completed",
    Completed: "Todo",
};

interface TaskItemProps {
    task: Task;
    projectName?: string;
    assigneeName?: string;
    onCycleStatus?: (task: Task, nextStatus: Task["status"]) => Promise<void>;
}

function TaskItem({ task, projectName, assigneeName, onCycleStatus }: TaskItemProps) {
    const [updating, setUpdating] = useState(false);
    const overdue = isDateOverdue(task.dueDate, task.status);

    async function handleStatusClick() {
        if (!onCycleStatus || updating) return;
        setUpdating(true);
        try {
            await onCycleStatus(task, nextStatusMap[task.status]);
        } finally {
            setUpdating(false);
        }
    }

    return (
        <div className="flex items-center justify-between gap-3 py-3 border-b border-slate-100 dark:border-white/5 last:border-b-0 min-w-0">
            <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-800 dark:text-slate-200 text-xs sm:text-sm truncate">
                    {task.title}
                </p>
                <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    {projectName && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-36">
                            {projectName}
                        </span>
                    )}
                    {task.dueDate && (
                        <span
                            className={`text-[10px] sm:text-xs font-mono ${
                                overdue ? "text-danger font-semibold" : "text-slate-500 dark:text-slate-400"
                            }`}
                        >
                            Due {parseLocalDate(task.dueDate).toLocaleDateString()}
                            {overdue ? " · Overdue" : ""}
                        </span>
                    )}
                    {assigneeName && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-ember">
                            <UserCheck size={10} />
                            <span>@{assigneeName}</span>
                        </span>
                    )}
                </div>
            </div>

            {onCycleStatus ? (
                <button
                    type="button"
                    disabled={updating}
                    onClick={() => void handleStatusClick()}
                    title={`Click to move to ${nextStatusMap[task.status]}`}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 disabled:opacity-50 ${statusStyles[task.status]}`}
                >
                    {task.status}
                </button>
            ) : (
                <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap shrink-0 ${statusStyles[task.status]}`}
                >
                    {task.status}
                </span>
            )}
        </div>
    );
}

export default TaskItem;
