import { motion } from "framer-motion";

interface ButtonProps {
  children: React.ReactNode;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  isLoading?: boolean;
  loadingText?: string;
  variant?: "primary" | "secondary" | "danger" | "ai";
  onClick?: () => void;
  className?: string;
}

const variantStyles: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "bg-ember text-ink font-semibold hover:bg-ember-dark disabled:hover:bg-ember shadow-[0_6px_18px_-6px_rgba(245,165,36,0.55)]",
  secondary:
    "bg-white/70 dark:bg-white/5 border border-slate-300/90 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10",
  danger:
    "bg-danger text-white font-semibold hover:bg-danger/90 shadow-[0_6px_18px_-6px_rgba(239,68,68,0.45)]",
  ai:
    "bg-ai text-white font-semibold hover:bg-ai/90 shadow-[0_6px_18px_-6px_rgba(139,92,246,0.55)]",
};

function Button({
  children,
  type = "button",
  disabled = false,
  isLoading = false,
  loadingText = "Loading...",
  variant = "primary",
  onClick,
  className = "",
}: ButtonProps) {
  return (
    <motion.button
      type={type}
      disabled={disabled}
      onClick={onClick}
      whileHover={disabled ? undefined : { scale: 1.01 }}
      whileTap={disabled ? undefined : { scale: 0.985 }}
      transition={{ duration: 0.14 }}
      className={`w-full flex items-center justify-center gap-2 py-2 sm:py-2.5 px-4 rounded-xl mt-3 sm:mt-4 text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${variantStyles[variant]} ${className}`}
    >
      {isLoading && (
        <span className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
      )}
      {isLoading ? loadingText : children}
    </motion.button>
  );
}

export default Button;
