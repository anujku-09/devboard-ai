import { useEffect } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, XCircle } from "lucide-react";

interface ToastProps {
  message: string;
  type: "success" | "error";
  onClose: () => void;
}

function Toast({
  message,
  type,
  onClose,
}: ToastProps) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, 3000);

    return () => clearTimeout(timer);
  }, [onClose]);

  const Icon = type === "success" ? CheckCircle2 : XCircle;
  const isSuccess = type === "success";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 36, scale: 0.96 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className={`fixed top-5 right-5 z-50 overflow-hidden rounded-2xl border backdrop-blur-xl shadow-2xl min-w-60 max-w-sm ${
        isSuccess
          ? "bg-white/95 dark:bg-surface-dark/95 border-signal/40 text-slate-900 dark:text-white"
          : "bg-white/95 dark:bg-surface-dark/95 border-danger/40 text-slate-900 dark:text-white"
      }`}
    >
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span
          className={`p-1.5 rounded-lg shrink-0 ${
            isSuccess ? "bg-signal/15 text-signal" : "bg-danger/15 text-danger"
          }`}
        >
          <Icon size={17} />
        </span>
        <span className="text-xs sm:text-sm font-medium leading-snug">{message}</span>
      </div>

      <motion.div
        initial={{ scaleX: 1 }}
        animate={{ scaleX: 0 }}
        transition={{ duration: 3, ease: "linear" }}
        style={{ transformOrigin: "left" }}
        className={`h-0.5 w-full ${isSuccess ? "bg-signal" : "bg-danger"}`}
      />
    </motion.div>
  );
}

export default Toast;
