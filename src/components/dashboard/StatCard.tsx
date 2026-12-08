import type { LucideIcon } from "lucide-react";
import { handleSpotlightMouseMove } from "../../utils/spotlight";

interface StatCardProps {
    title: string;
    value: number;
    subtitle: string;
    icon: LucideIcon;
    accent?: "ember" | "signal" | "danger";
    onClick?: () => void;
}

const accentStyles: Record<string, { icon: string; border: string }> = {
    ember: {
        icon: "bg-ember/15 text-ember",
        border: "border-l-3 sm:border-l-4 border-l-ember",
    },
    signal: {
        icon: "bg-signal/15 text-signal",
        border: "border-l-3 sm:border-l-4 border-l-signal",
    },
    danger: {
        icon: "bg-danger/15 text-danger",
        border: "border-l-3 sm:border-l-4 border-l-danger",
    },
};

function StatCard({
    title,
    value,
    subtitle,
    icon: Icon,
    accent = "ember",
    onClick,
}: StatCardProps) {
    return (
        <div
            onMouseMove={handleSpotlightMouseMove}
            onClick={onClick}
            role={onClick ? "button" : undefined}
            tabIndex={onClick ? 0 : undefined}
            onKeyDown={
                onClick
                    ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onClick();
                          }
                      }
                    : undefined
            }
            className={`glass-card-hover spotlight-card p-3 sm:p-5 ${accentStyles[accent].border} ${
                onClick ? "cursor-pointer" : ""
            }`}
        >
            <div className="flex items-center justify-between gap-1.5 min-w-0">
                <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400 truncate">
                    {title}
                </p>

                <span className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl ${accentStyles[accent].icon} shrink-0`}>
                    <Icon size={14} className="sm:w-4 sm:h-4" />
                </span>
            </div>

            <h2 className="font-display font-mono tabular-nums text-xl sm:text-3xl font-extrabold mt-1.5 sm:mt-2 text-slate-900 dark:text-white tracking-tight">
                {value}
            </h2>

            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 sm:mt-1 truncate">
                {subtitle}
            </p>
        </div>
    );
}

export default StatCard;
