import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
    Search,
    Folder,
    CheckSquare,
    LayoutDashboard,
    GitBranch,
    Calendar,
    Settings,
    Sun,
    Moon,
    ArrowRight,
    X,
    Plus,
    UserCheck,
} from "lucide-react";

import { useProjects } from "../hooks/useProjects";
import { useTasks } from "../hooks/useTasks";
import { useTheme } from "../hooks/useTheme";

interface CommandPaletteModalProps {
    open: boolean;
    onClose: () => void;
}

interface PaletteItem {
    id: string;
    group: "Projects" | "Tasks" | "Quick Actions";
    title: string;
    subtitle?: string;
    icon: React.ReactNode;
    onSelect: () => void;
}

function CommandPaletteModal({ open, onClose }: CommandPaletteModalProps) {
    const navigate = useNavigate();
    const { projects } = useProjects();
    const { tasks } = useTasks();
    const { theme, toggleTheme } = useTheme();

    const [query, setQuery] = useState("");
    const [activeIndex, setActiveIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const projectMap = useMemo(
        () => new Map(projects.map((p) => [p.id, p.name])),
        [projects]
    );

    const items = useMemo<PaletteItem[]>(() => {
        const q = query.trim().toLowerCase();

        const projectItems: PaletteItem[] = projects
            .filter(
                (p) =>
                    !q ||
                    p.name.toLowerCase().includes(q) ||
                    p.description.toLowerCase().includes(q)
            )
            .slice(0, 6)
            .map((p) => ({
                id: `proj-${p.id}`,
                group: "Projects",
                title: p.name,
                subtitle: `${p.status} · ${p.progress}%`,
                icon: <Folder size={15} className="text-ember shrink-0" />,
                onSelect: () => {
                    navigate(`/projects/${p.id}`);
                    onClose();
                },
            }));

        const taskItems: PaletteItem[] = tasks
            .filter(
                (t) =>
                    !q ||
                    t.title.toLowerCase().includes(q) ||
                    t.description.toLowerCase().includes(q)
            )
            .slice(0, 6)
            .map((t) => ({
                id: `task-${t.id}`,
                group: "Tasks",
                title: t.title,
                subtitle: `${t.status} · ${t.priority}${projectMap.get(t.projectId) ? ` · ${projectMap.get(t.projectId)}` : ""}`,
                icon: <CheckSquare size={15} className="text-signal shrink-0" />,
                onSelect: () => {
                    navigate(`/tasks?q=${encodeURIComponent(t.title)}`);
                    onClose();
                },
            }));

        const rawActions: PaletteItem[] = [
            {
                id: "act-new-task",
                group: "Quick Actions",
                title: "Create New Task",
                subtitle: "Open quick task creation with AI & GitHub link",
                icon: <Plus size={15} className="text-ember shrink-0" />,
                onSelect: () => {
                    navigate("/tasks?new=1");
                    onClose();
                },
            },
            {
                id: "act-new-project",
                group: "Quick Actions",
                title: "Create New Project",
                subtitle: "Start from a template or GitHub repo",
                icon: <Plus size={15} className="text-signal shrink-0" />,
                onSelect: () => {
                    navigate("/projects?new=1");
                    onClose();
                },
            },
            {
                id: "act-my-tasks",
                group: "Quick Actions",
                title: "View My Assigned Tasks",
                subtitle: "Filter Kanban & task board to tasks assigned to you",
                icon: <UserCheck size={15} className="text-ember shrink-0" />,
                onSelect: () => {
                    navigate("/tasks?mine=1");
                    onClose();
                },
            },
            {
                id: "act-dashboard",
                group: "Quick Actions",
                title: "Go to Dashboard",
                subtitle: "Workspace metrics & AI productivity insights",
                icon: <LayoutDashboard size={15} className="text-slate-400 shrink-0" />,
                onSelect: () => {
                    navigate("/dashboard");
                    onClose();
                },
            },
            {
                id: "act-repos",
                group: "Quick Actions",
                title: "Open Repository Hub",
                subtitle: "Sync GitHub repositories, commits & PRs",
                icon: <GitBranch size={15} className="text-slate-400 shrink-0" />,
                onSelect: () => {
                    navigate("/repositories");
                    onClose();
                },
            },
            {
                id: "act-calendar",
                group: "Quick Actions",
                title: "Open Calendar & Deadlines",
                subtitle: "View upcoming task due dates",
                icon: <Calendar size={15} className="text-slate-400 shrink-0" />,
                onSelect: () => {
                    navigate("/calendar");
                    onClose();
                },
            },
            {
                id: "act-theme",
                group: "Quick Actions",
                title: `Switch to ${theme === "dark" ? "Light" : "Dark"} Mode`,
                subtitle: "Toggle workspace appearance",
                icon: theme === "dark" ? (
                    <Sun size={15} className="text-amber-400 shrink-0" />
                ) : (
                    <Moon size={15} className="text-purple-400 shrink-0" />
                ),
                onSelect: () => {
                    toggleTheme();
                    onClose();
                },
            },
            {
                id: "act-settings",
                group: "Quick Actions",
                title: "Open Settings & Integrations",
                subtitle: "Profile, password & GitHub OAuth",
                icon: <Settings size={15} className="text-slate-400 shrink-0" />,
                onSelect: () => {
                    navigate("/settings");
                    onClose();
                },
            },
        ];

        const actions = rawActions.filter(
            (a) =>
                !q ||
                a.title.toLowerCase().includes(q) ||
                (a.subtitle?.toLowerCase().includes(q) ?? false)
        );

        return [...projectItems, ...taskItems, ...actions];
    }, [projects, tasks, projectMap, query, theme, navigate, toggleTheme, onClose]);

    useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => inputRef.current?.focus(), 20);
        return () => clearTimeout(timer);
    }, [open]);

    const safeIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

    function handleKeyDown(e: React.KeyboardEvent) {
        if (e.key === "Escape") {
            e.preventDefault();
            onClose();
            return;
        }
        if (items.length === 0) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((prev) => (prev + 1) % items.length);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
        } else if (e.key === "Enter") {
            e.preventDefault();
            items[safeIndex]?.onSelect();
        }
    }

    return createPortal(
        <AnimatePresence>
            {open && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="fixed inset-0 z-50 bg-ink/60 bg-[radial-gradient(circle_at_top,rgba(245,165,36,0.14),transparent_52%),radial-gradient(circle_at_bottom_right,rgba(139,92,246,0.14),transparent_50%)] backdrop-blur-md flex items-start justify-center pt-[12vh] px-3 sm:px-4"
                    onClick={onClose}
                >
                    <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.97 }}
                        transition={{ type: "spring", duration: 0.18, bounce: 0.15 }}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={handleKeyDown}
                        className="glass-card w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
                    >
                        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-white/10">
                            <Search size={17} className="text-ember shrink-0" />
                            <input
                                ref={inputRef}
                                type="text"
                                value={query}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    setActiveIndex(0);
                                }}
                                placeholder="Search projects, tasks, or jump to a page..."
                                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
                            />
                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5"
                                aria-label="Close search"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="overflow-y-auto p-2 space-y-1">
                            {items.length === 0 ? (
                                <p className="py-8 text-center text-xs text-slate-400">
                                    No projects, tasks, or commands match "{query}".
                                </p>
                            ) : (
                                items.map((item, idx) => {
                                    const isActive = idx === safeIndex;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onMouseEnter={() => setActiveIndex(idx)}
                                            onClick={item.onSelect}
                                            className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                                                isActive
                                                    ? "bg-ember/10 text-slate-900 dark:text-white"
                                                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
                                            }`}
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <span className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 shrink-0">
                                                    {item.icon}
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-xs sm:text-sm font-semibold truncate">
                                                        {item.title}
                                                    </p>
                                                    {item.subtitle && (
                                                        <p className="text-[11px] text-slate-400 truncate">
                                                            {item.group} · {item.subtitle}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                            <ArrowRight
                                                size={14}
                                                className={`shrink-0 transition-opacity ${
                                                    isActive ? "opacity-100 text-ember" : "opacity-0"
                                                }`}
                                            />
                                        </button>
                                    );
                                })
                            )}
                        </div>

                        <div className="px-4 py-2 border-t border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-surface-dark-raised/40 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                            <span>↑↓ Navigate · ↵ Open</span>
                            <span>ESC Close</span>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>,
        document.body
    );
}

export default CommandPaletteModal;
