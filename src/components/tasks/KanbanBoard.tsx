import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
    CircleDot,
    GitPullRequest,
    Link2,
    Unlink,
    Edit2,
    Trash2,
    ArrowRight,
    ArrowLeft,
    CheckCircle2,
    Clock,
    ListTodo,
    ChevronDown,
    ChevronUp,
    Folder,
    Calendar,
    GripVertical,
    AlertTriangle,
    UserCheck,
} from "lucide-react";
import type { Task } from "../../types/task";
import TaskGithubLinkModal from "./TaskGithubLinkModal";
import { useTasks } from "../../hooks/useTasks";
import { isDateOverdue } from "../../utils/time";

interface KanbanBoardProps {
    tasks: Task[];
    projectsMap?: Map<string, string>;
    isTaskReadOnly?: (task: Task) => boolean;
    canDeleteTask?: (task: Task) => boolean;
    onEdit: (task: Task) => void;
    onDelete: (task: Task) => Promise<void>;
    onStatusChange: (task: Task, newStatus: Task["status"]) => Promise<void>;
}

const WIP_LIMIT = 4;

const statusColumns: Array<{
    status: Task["status"];
    title: string;
    icon: typeof ListTodo;
    accent: string;
    border: string;
}> = [
    {
        status: "Todo",
        title: "To Do",
        icon: ListTodo,
        accent: "bg-slate-500/10 text-slate-500 dark:text-slate-400",
        border: "border-slate-500/30",
    },
    {
        status: "In Progress",
        title: "In Progress",
        icon: Clock,
        accent: "bg-ember/10 text-ember",
        border: "border-ember/30",
    },
    {
        status: "Completed",
        title: "Completed",
        icon: CheckCircle2,
        accent: "bg-signal/10 text-signal",
        border: "border-signal/30",
    },
];

const priorityStyles: Record<Task["priority"], string> = {
    Low: "bg-blue-500/10 text-blue-500 border-blue-500/20",
    Medium: "bg-ember/10 text-ember border-ember/20",
    High: "bg-danger/10 text-danger border-danger/20",
};

const priorityAccentBorders: Record<Task["priority"], string> = {
    Low: "border-l-3 border-l-blue-500",
    Medium: "border-l-3 border-l-ember",
    High: "border-l-3 border-l-danger",
};

const githubStateStyles: Record<string, string> = {
    open: "bg-signal/15 text-signal",
    merged: "bg-purple-500/15 text-purple-400",
    closed: "bg-danger/15 text-danger",
    draft: "bg-slate-500/15 text-slate-400",
};

function CollapsibleTaskDescription({ description }: { description: string }) {
    const [expanded, setExpanded] = useState(false);
    const isLong = description.length > 45;

    if (!isLong) {
        return (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words">
                {description}
            </p>
        );
    }

    return (
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words">
            {expanded ? description : `${description.slice(0, 45)}... `}
            <button
                type="button"
                onClick={(event) => {
                    event.stopPropagation();
                    setExpanded(!expanded);
                }}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ember hover:underline ml-0.5"
            >
                <span>{expanded ? "View less" : "View more"}</span>
            </button>
        </p>
    );
}

function KanbanCard({
    task,
    projectName,
    readOnly = false,
    allowDelete = true,
    isDragging = false,
    onDragStart,
    onDragEnd,
    onEdit,
    onDelete,
    onStatusChange,
}: {
    task: Task;
    projectName?: string;
    readOnly?: boolean;
    allowDelete?: boolean;
    isDragging?: boolean;
    onDragStart?: (task: Task, event: React.DragEvent<HTMLDivElement>) => void;
    onDragEnd?: () => void;
    onEdit: (task: Task) => void;
    onDelete: (task: Task) => Promise<void>;
    onStatusChange: (task: Task, newStatus: Task["status"]) => Promise<void>;
}) {
    const [linkModalOpen, setLinkModalOpen] = useState(false);
    const { taskLinks, memberProfiles, linkTaskToGithub, unlinkTaskFromGithub } = useTasks();
    const link = taskLinks[task.id] ?? null;
    const assignee = task.assigneeId ? memberProfiles[task.assigneeId] : undefined;
    const [isUpdating, setIsUpdating] = useState(false);
    const overdue = isDateOverdue(task.dueDate, task.status);

    async function handleStatusShift(newStatus: Task["status"]) {
        setIsUpdating(true);
        try {
            await onStatusChange(task, newStatus);
        } finally {
            setIsUpdating(false);
        }
    }

    const nextStatus = task.status === "Todo" ? "In Progress" : task.status === "In Progress" ? "Completed" : null;
    const prevStatus = task.status === "Completed" ? "In Progress" : task.status === "In Progress" ? "Todo" : null;
    const showMergeCompletePrompt =
        !readOnly &&
        link?.linkType === "pull_request" &&
        link.state.toLowerCase() === "merged" &&
        task.status !== "Completed";

    return (
        <motion.div
            layout
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: isDragging ? 0.45 : 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            draggable={!readOnly && !isUpdating}
            onDragStartCapture={(e) => onDragStart?.(task, e)}
            onDragEndCapture={onDragEnd}
            className={`glass-card-hover p-3.5 sm:p-4 space-y-2.5 w-full max-w-full overflow-hidden ${priorityAccentBorders[task.priority]} ${
                !readOnly ? "cursor-grab active:cursor-grabbing" : ""
            }`}
        >
            <div className="flex items-center justify-between gap-1.5 min-w-0">
                {projectName && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-surface-dark-raised text-slate-600 dark:text-slate-300 text-[10px] font-semibold border border-slate-200/60 dark:border-white/10 w-fit">
                        <Folder size={10} className="text-ember shrink-0" />
                        <span className="truncate max-w-[130px]">{projectName}</span>
                    </span>
                )}
                <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {overdue && (
                        <span className="px-1.5 py-0.5 rounded bg-danger/10 text-danger border border-danger/20 text-[10px] font-semibold">
                            Overdue
                        </span>
                    )}
                    {!readOnly && (
                        <GripVertical size={13} className="hidden md:inline text-slate-300 dark:text-slate-600" />
                    )}
                </div>
            </div>

            <div className="flex items-start justify-between gap-2 min-w-0">
                <h4 className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm leading-snug break-words flex-1 min-w-0">
                    {task.title}
                </h4>
                <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap shrink-0 ${priorityStyles[task.priority]}`}
                >
                    {task.priority}
                </span>
            </div>

            {task.description && (
                <CollapsibleTaskDescription description={task.description} />
            )}

            {(task.dueDate || assignee) && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    {task.dueDate && (
                        <div className="flex items-center gap-1 text-[11px] font-mono text-slate-400 dark:text-slate-400">
                            <Calendar size={11} className={overdue ? "text-danger" : "text-slate-400"} />
                            <span className={overdue ? "text-danger font-semibold" : ""}>
                                Due: {task.dueDate}
                            </span>
                        </div>
                    )}
                    {assignee && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-ember/10 text-ember border border-ember/20 text-[10px] font-semibold">
                            <UserCheck size={10} />
                            <span>@{assignee.displayName}</span>
                        </span>
                    )}
                </div>
            )}

            {/* GitHub Link Badge & Live State */}
            <div className="min-w-0 space-y-1.5">
                {link ? (
                    <>
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark-raised p-2 text-xs min-w-0">
                            <a
                                href={link.htmlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1.5 min-w-0 font-medium text-slate-700 dark:text-slate-200 hover:text-ember transition-colors truncate"
                            >
                                {link.linkType === "issue" ? (
                                    <CircleDot size={13} className="shrink-0 text-signal" />
                                ) : (
                                    <GitPullRequest size={13} className="shrink-0 text-signal" />
                                )}
                                <span className="truncate text-xs">
                                    #{link.number} {link.title}
                                </span>
                            </a>

                            <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                        githubStateStyles[link.state.toLowerCase()] ?? "bg-slate-500/15 text-slate-400"
                                    }`}
                                >
                                    {link.state}
                                </span>

                                {!readOnly && (
                                    <button
                                        type="button"
                                        onClick={() => void unlinkTaskFromGithub(task.id)}
                                        className="p-1 text-slate-400 hover:text-danger rounded"
                                        title="Unlink"
                                    >
                                        <Unlink size={13} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {showMergeCompletePrompt && (
                            <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => void handleStatusShift("Completed")}
                                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-400 text-[11px] font-semibold transition-colors disabled:opacity-50"
                            >
                                <CheckCircle2 size={12} />
                                <span>PR Merged · Mark Task Done</span>
                            </button>
                        )}
                    </>
                ) : !readOnly ? (
                    <button
                        type="button"
                        onClick={() => setLinkModalOpen(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-ember transition-colors"
                    >
                        <Link2 size={13} />
                        <span>Link to GitHub</span>
                    </button>
                ) : null}
            </div>

            {/* Actions & Intuitive Status Shift Controls */}
            {!readOnly ? (
                <div className="pt-2 border-t border-slate-200/60 dark:border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0 flex-wrap">
                        {prevStatus && (
                            <button
                                type="button"
                                onClick={() => void handleStatusShift(prevStatus)}
                                disabled={isUpdating}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-xs font-medium border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors disabled:opacity-50 shrink-0"
                                title={`Move to ${prevStatus}`}
                            >
                                <ArrowLeft size={12} />
                                <span>{prevStatus}</span>
                            </button>
                        )}

                        {nextStatus && (
                            <button
                                type="button"
                                onClick={() => void handleStatusShift(nextStatus)}
                                disabled={isUpdating}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-xs font-semibold bg-ember/10 text-ember border border-ember/20 hover:bg-ember/20 transition-colors disabled:opacity-50 shrink-0"
                                title={`Move to ${nextStatus}`}
                            >
                                <span>{nextStatus}</span>
                                <ArrowRight size={12} />
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => onEdit(task)}
                            className="text-xs text-ember hover:underline font-medium flex items-center gap-1"
                        >
                            <Edit2 size={12} />
                            <span>Edit</span>
                        </button>
                        {allowDelete && (
                            <button
                                type="button"
                                onClick={() => void onDelete(task)}
                                className="text-xs text-danger hover:underline font-medium flex items-center gap-1"
                            >
                                <Trash2 size={12} />
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <div className="pt-2 border-t border-slate-200/60 dark:border-white/10 text-[10px] font-medium text-slate-400">
                    Viewer (Read-Only)
                </div>
            )}

            <TaskGithubLinkModal
                open={linkModalOpen}
                projectId={task.projectId}
                onClose={() => setLinkModalOpen(false)}
                onSelect={async (linkType, item) => {
                    await linkTaskToGithub(task.id, linkType, item);
                }}
            />
        </motion.div>
    );
}

function KanbanBoard({ tasks, projectsMap, isTaskReadOnly, canDeleteTask, onEdit, onDelete, onStatusChange }: KanbanBoardProps) {
    const [mobileActiveStatus, setMobileActiveStatus] = useState<Task["status"]>("Todo");
    const [showAllMobileTasks, setShowAllMobileTasks] = useState(false);
    const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
    const [dragOverStatus, setDragOverStatus] = useState<Task["status"] | null>(null);

    function handleDragStart(task: Task, event: React.DragEvent<HTMLDivElement>) {
        if (isTaskReadOnly?.(task)) {
            event.preventDefault();
            return;
        }
        setDraggedTaskId(task.id);
        event.dataTransfer.setData("text/plain", task.id);
        event.dataTransfer.effectAllowed = "move";
    }

    function handleDragEnd() {
        setDraggedTaskId(null);
        setDragOverStatus(null);
    }

    function handleDragOverColumn(status: Task["status"], event: React.DragEvent<HTMLDivElement>) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (dragOverStatus !== status) {
            setDragOverStatus(status);
        }
    }

    async function handleDropColumn(targetStatus: Task["status"], event: React.DragEvent<HTMLDivElement>) {
        event.preventDefault();
        const taskId = event.dataTransfer.getData("text/plain") || draggedTaskId;
        setDraggedTaskId(null);
        setDragOverStatus(null);

        if (!taskId) return;
        const task = tasks.find((t) => t.id === taskId);
        if (!task || task.status === targetStatus || isTaskReadOnly?.(task)) return;

        await onStatusChange(task, targetStatus);
    }

    return (
        <div className="w-full max-w-full space-y-4">
            {/* Mobile Column Tabs Switcher */}
            <div className="md:hidden flex p-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-surface-dark-raised gap-1 min-w-0">
                {statusColumns.map((col) => {
                    const count = tasks.filter((t) => t.status === col.status).length;
                    const isActive = mobileActiveStatus === col.status;
                    return (
                        <button
                            key={col.status}
                            type="button"
                            onClick={() => {
                                setMobileActiveStatus(col.status);
                                setShowAllMobileTasks(false);
                            }}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all truncate ${
                                isActive
                                    ? "bg-white dark:bg-surface-dark text-slate-900 dark:text-white shadow-xs"
                                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                            }`}
                        >
                            <span className="truncate">{col.title}</span>
                            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200/60 dark:bg-white/10 shrink-0">
                                {count}
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* Mobile Single Column View */}
            <div className="md:hidden space-y-3">
                {(() => {
                    const columnTasks = tasks.filter((t) => t.status === mobileActiveStatus);
                    const visibleMobileTasks = showAllMobileTasks ? columnTasks : columnTasks.slice(0, 4);

                    if (columnTasks.length === 0) {
                        return (
                            <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-6 text-center text-xs text-slate-400">
                                No tasks in {mobileActiveStatus.toLowerCase()}
                            </div>
                        );
                    }

                    return (
                        <>
                            <AnimatePresence mode="popLayout">
                                {visibleMobileTasks.map((task) => (
                                    <KanbanCard
                                        key={task.id}
                                        task={task}
                                        projectName={projectsMap?.get(task.projectId)}
                                        readOnly={isTaskReadOnly?.(task)}
                                        allowDelete={canDeleteTask ? canDeleteTask(task) : true}
                                        onEdit={onEdit}
                                        onDelete={onDelete}
                                        onStatusChange={onStatusChange}
                                    />
                                ))}
                            </AnimatePresence>

                            {columnTasks.length > 4 && (
                                <div className="pt-2 text-center">
                                    <button
                                        type="button"
                                        onClick={() => setShowAllMobileTasks(!showAllMobileTasks)}
                                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                                    >
                                        {showAllMobileTasks ? (
                                            <>
                                                <span>Show Less</span>
                                                <ChevronUp size={14} />
                                            </>
                                        ) : (
                                            <>
                                                <span>Show {columnTasks.length - 4} More Tasks</span>
                                                <ChevronDown size={14} />
                                            </>
                                        )}
                                    </button>
                                </div>
                            )}
                        </>
                    );
                })()}
            </div>

            {/* Desktop 3-Column Grid View with Drag-and-Drop */}
            <div className="hidden md:grid md:grid-cols-3 gap-6 items-start">
                {statusColumns.map((col) => {
                    const columnTasks = tasks.filter((t) => t.status === col.status);
                    const Icon = col.icon;
                    const isDropTarget = dragOverStatus === col.status;
                    const isWipExceeded = col.status === "In Progress" && columnTasks.length > WIP_LIMIT;

                    return (
                        <div
                            key={col.status}
                            onDragOver={(e) => handleDragOverColumn(col.status, e)}
                            onDragLeave={() => {
                                if (dragOverStatus === col.status) setDragOverStatus(null);
                            }}
                            onDrop={(e) => void handleDropColumn(col.status, e)}
                            className={`space-y-4 rounded-2xl p-2 -m-2 transition-all ${
                                isDropTarget ? "ring-2 ring-ember/60 bg-ember/5" : ""
                            }`}
                        >
                            {/* Column Header */}
                            <div
                                className={`glass-card flex items-center justify-between p-3 ${col.border}`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className={`p-1.5 rounded-lg ${col.accent}`}>
                                        <Icon size={16} />
                                    </span>
                                    <h3 className="font-semibold text-slate-900 dark:text-white text-sm truncate">
                                        {col.title}
                                    </h3>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    {isWipExceeded && (
                                        <span
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30"
                                            title={`More than ${WIP_LIMIT} tasks in progress increases context switching`}
                                        >
                                            <AlertTriangle size={10} />
                                            <span>WIP</span>
                                        </span>
                                    )}
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200">
                                        {columnTasks.length}
                                    </span>
                                </div>
                            </div>

                            {/* Column Cards */}
                            <div className="space-y-3 min-h-[260px]">
                                <AnimatePresence mode="popLayout">
                                    {columnTasks.length === 0 ? (
                                        <motion.div
                                            initial={{ opacity: 0 }}
                                            animate={{ opacity: 1 }}
                                            className="rounded-xl border border-dashed border-slate-300 dark:border-white/10 p-6 text-center text-xs text-slate-400"
                                        >
                                            {isDropTarget
                                                ? `Drop here to move to ${col.title}`
                                                : `No tasks in ${col.title.toLowerCase()}`}
                                        </motion.div>
                                    ) : (
                                        columnTasks.map((task) => (
                                            <KanbanCard
                                                key={task.id}
                                                task={task}
                                                projectName={projectsMap?.get(task.projectId)}
                                                readOnly={isTaskReadOnly?.(task)}
                                                allowDelete={canDeleteTask ? canDeleteTask(task) : true}
                                                isDragging={draggedTaskId === task.id}
                                                onDragStart={handleDragStart}
                                                onDragEnd={handleDragEnd}
                                                onEdit={onEdit}
                                                onDelete={onDelete}
                                                onStatusChange={onStatusChange}
                                            />
                                        ))
                                    )}
                                </AnimatePresence>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export default KanbanBoard;
