import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Search, Sun, Moon, ArrowLeft } from "lucide-react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useTheme } from "../hooks/useTheme";
import { getDisplayName, getInitial } from "../utils/user";
import NotificationPopover from "./NotificationPopover";
import CommandPaletteModal from "./CommandPaletteModal";

const pageTitles: Record<string, string> = {
    "/dashboard": "Dashboard",
    "/projects": "Projects",
    "/tasks": "Tasks",
    "/calendar": "Calendar",
    "/repositories": "Repository Hub",
    "/settings": "Settings",
};

interface NavbarProps {
    isOpen: boolean;
    setIsOpen: Dispatch<SetStateAction<boolean>>;
}

function getPageTitle(pathname: string): string {
    if (pathname.startsWith("/projects/")) {
        if (pathname.includes("/repository")) return "Repository";
        return "Project Details";
    }
    return pageTitles[pathname] ?? "Workspace";
}

function Navbar({ isOpen, setIsOpen }: NavbarProps) {
    const { user } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const location = useLocation();
    const navigate = useNavigate();
    const [paletteOpen, setPaletteOpen] = useState(false);

    useEffect(() => {
        function handleGlobalShortcut(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setPaletteOpen((prev) => !prev);
            }
        }
        window.addEventListener("keydown", handleGlobalShortcut);
        return () => window.removeEventListener("keydown", handleGlobalShortcut);
    }, []);

    const title = getPageTitle(location.pathname);

    // Check if on sub-page detail route
    const isSubPage = location.pathname.startsWith("/projects/");

    function handleBack() {
        if (location.pathname.includes("/repository")) {
            const projectId = location.pathname.split("/")[2];
            navigate(`/projects/${projectId}`);
        } else {
            navigate("/projects");
        }
    }

    return (
        <>
            <header className="h-16 shrink-0 bg-white/75 dark:bg-surface-dark/70 backdrop-blur-xl border-b border-slate-200/80 dark:border-white/8 flex items-center justify-between px-4 sm:px-6 sticky top-0 z-30 shadow-2xs">
                {/* Left Section */}
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                    {/* Hamburger toggle for mobile */}
                    <button
                        onClick={() => setIsOpen(!isOpen)}
                        className="md:hidden p-2 rounded-xl bg-slate-100/90 dark:bg-surface-dark-raised text-slate-700 dark:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition-colors shrink-0 border border-slate-200/80 dark:border-white/10"
                        aria-label="Toggle navigation menu"
                    >
                        {isOpen ? (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                            </svg>
                        )}
                    </button>

                    {/* Back Button for Desktop Detail Sub-pages */}
                    {isSubPage && (
                        <button
                            type="button"
                            onClick={handleBack}
                            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200/90 dark:border-white/10 bg-slate-100/80 dark:bg-surface-dark-raised text-slate-700 dark:text-slate-200 hover:text-ember hover:border-ember/40 transition-colors text-xs font-semibold shrink-0"
                            title="Go back"
                        >
                            <ArrowLeft size={14} />
                            <span>Back</span>
                        </button>
                    )}

                    <div className="min-w-0">
                        <h2 className="font-display tracking-tight text-base sm:text-xl font-bold text-slate-900 dark:text-white leading-tight truncate">
                            {title}
                        </h2>
                        <p className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            <span className="h-1.5 w-1.5 rounded-full bg-signal animate-pulse shrink-0" />
                            <span>Realtime Telemetry</span>
                            <span className="text-slate-300 dark:text-slate-600">•</span>
                            <span className="text-ai font-medium">Gemini 2.5 Flash</span>
                        </p>
                    </div>
                </div>

                {/* Right Section */}
                <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                    {/* Command Palette Trigger */}
                    <button
                        type="button"
                        onClick={() => setPaletteOpen(true)}
                        className="relative flex items-center gap-2 w-9 sm:w-52 lg:w-64 justify-center sm:justify-start sm:pl-3 sm:pr-12 py-1.5 text-xs rounded-xl border border-slate-200/90 dark:border-white/10 bg-slate-100/70 dark:bg-surface-dark-raised/75 text-slate-500 dark:text-slate-400 hover:border-ember/50 hover:text-slate-800 dark:hover:text-slate-100 transition-all cursor-pointer shadow-2xs"
                        aria-label="Open quick search"
                    >
                        <Search size={14} className="shrink-0 text-slate-400" />
                        <span className="hidden sm:inline truncate">Quick jump or action...</span>
                        <kbd className="hidden sm:inline-block absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md text-[10px] font-mono text-slate-500 dark:text-slate-300 bg-white/80 dark:bg-white/10 border border-slate-300/80 dark:border-white/10">
                            ⌘K
                        </kbd>
                    </button>

                    {/* Theme toggle */}
                    <button
                        onClick={toggleTheme}
                        aria-label="Toggle color theme"
                        className="p-2 rounded-xl border border-slate-200/90 dark:border-white/10 bg-slate-100/70 dark:bg-surface-dark-raised/75 text-slate-600 dark:text-slate-300 hover:text-ember dark:hover:text-ember hover:border-ember/40 transition-colors"
                    >
                        {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                    </button>

                    {/* Notifications Popover */}
                    <NotificationPopover />

                    {/* Profile Pill */}
                    <NavLink
                        to="/settings"
                        className="flex items-center gap-2 p-1 sm:pl-1.5 sm:pr-2.5 rounded-xl hover:bg-slate-100/90 dark:hover:bg-white/5 transition-colors border border-transparent hover:border-slate-200/80 dark:hover:border-white/10"
                    >
                        <div className="h-8 w-8 rounded-xl bg-ember text-ink flex items-center justify-center font-bold font-mono text-xs shadow-[0_4px_12px_-4px_rgba(245,165,36,0.5)] shrink-0">
                            {getInitial(user)}
                        </div>
                        <span className="hidden lg:inline text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {getDisplayName(user)}
                        </span>
                    </NavLink>
                </div>
            </header>

            <CommandPaletteModal open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </>
    );
}

export default Navbar;
