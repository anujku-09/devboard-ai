import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X, UserPlus, Users, Trash2, Mail, ShieldCheck, ShieldAlert, Eye, Crown, LogOut } from "lucide-react";

import { useProjectCollaborators } from "../../hooks/useProjectCollaborators";
import { useAuth } from "../../hooks/useAuth";
import { useProjects } from "../../hooks/useProjects";
import { useTasks } from "../../hooks/useTasks";
import { getRolePermissions, resolveProjectRole } from "../../utils/permissions";
import type { Project, CollaboratorRole } from "../../types/project";

interface InviteCollaboratorModalProps {
    open: boolean;
    project: Project;
    onClose: () => void;
}

const roleBadges: Record<CollaboratorRole, { label: string; style: string; icon: React.ReactNode }> = {
    Admin: {
        label: "Admin",
        style: "bg-ember/15 text-ember border-ember/30",
        icon: <ShieldAlert size={12} />,
    },
    Contributor: {
        label: "Contributor",
        style: "bg-signal/15 text-signal border-signal/30",
        icon: <ShieldCheck size={12} />,
    },
    Viewer: {
        label: "Viewer",
        style: "bg-blue-500/15 text-blue-400 border-blue-500/30",
        icon: <Eye size={12} />,
    },
};

function InviteCollaboratorModal({ open, project, onClose }: InviteCollaboratorModalProps) {
    const { user } = useAuth();
    const { refreshProjects } = useProjects();
    const { refreshTasks } = useTasks();
    const {
        collaborators,
        ownerInfo,
        loading,
        error,
        addCollaborator,
        updateRole,
        removeCollaborator,
    } = useProjectCollaborators(project.id);

    const currentRole = resolveProjectRole(project, user?.id, user?.email ?? undefined, collaborators);
    const { canManageTeam } = getRolePermissions(currentRole);

    const [email, setEmail] = useState("");
    const [role, setRole] = useState<CollaboratorRole>("Contributor");
    const [submitting, setSubmitting] = useState(false);
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [formError, setFormError] = useState<string | null>(null);

    const isActualOwner = Boolean(user?.id && user.id === project.user_id);
    const ownerEmailDisplay =
        ownerInfo?.email ?? (isActualOwner ? user?.email : "Workspace Owner") ?? "Workspace Owner";
    const ownerNameDisplay =
        ownerInfo?.displayName ?? (isActualOwner ? "You (Creator)" : "Workspace Creator");

    async function handleInvite(e: React.FormEvent) {
        e.preventDefault();
        const cleanEmail = email.trim().toLowerCase();

        if (!cleanEmail) {
            setFormError("Please enter a valid email address.");
            return;
        }

        if (
            (user?.email && user.email.toLowerCase() === cleanEmail) ||
            (ownerInfo?.email && ownerInfo.email.toLowerCase() === cleanEmail)
        ) {
            setFormError("You cannot invite the project owner as a collaborator.");
            return;
        }

        if (collaborators.some((c) => c.email.toLowerCase() === cleanEmail)) {
            setFormError("This email address has already been added to the team.");
            return;
        }

        setSubmitting(true);
        setFormError(null);

        try {
            await addCollaborator(cleanEmail, role);
            setEmail("");
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to invite collaborator.");
        } finally {
            setSubmitting(false);
        }
    }

    async function handleRoleChange(id: string, nextRole: CollaboratorRole) {
        setUpdatingId(id);
        setFormError(null);
        try {
            await updateRole(id, nextRole);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to update role.");
        } finally {
            setUpdatingId(null);
        }
    }

    async function handleRemoveOrLeave(id: string, isSelf: boolean) {
        setUpdatingId(id);
        setFormError(null);
        try {
            await removeCollaborator(id);
            if (isSelf) {
                await Promise.all([refreshProjects(), refreshTasks()]);
                onClose();
            }
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to update membership.");
        } finally {
            setUpdatingId(null);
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
                    className="fixed inset-0 bg-ink/50 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4"
                    onClick={onClose}
                >
                    <motion.div
                        initial={{ opacity: 0, y: 12, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 12, scale: 0.97 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        onClick={(event) => event.stopPropagation()}
                        className="bg-white dark:bg-surface-dark border border-slate-200 dark:border-white/10 rounded-2xl shadow-xl w-full max-w-lg p-4 sm:p-6 max-h-[88vh] flex flex-col space-y-4"
                    >
                        {/* Header */}
                        <div className="flex justify-between items-center">
                            <div className="flex items-center gap-2.5">
                                <span className="p-2 rounded-xl bg-ember/10 text-ember shrink-0">
                                    <Users size={20} />
                                </span>
                                <div>
                                    <h2 className="font-display text-base sm:text-xl font-semibold text-slate-900 dark:text-white">
                                        Project Collaborators
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                        Team access & permissions for <span className="font-medium text-slate-700 dark:text-slate-200">{project.name}</span>
                                    </p>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={onClose}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/5 transition-colors shrink-0"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Add Collaborator Form (Owner & Admin Only) */}
                        {canManageTeam ? (
                            <form onSubmit={handleInvite} className="space-y-3 p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-surface-dark-raised/40">
                                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                    <UserPlus size={13} className="text-ember" />
                                    Invite New Team Member
                                </p>

                                <div className="flex flex-col sm:flex-row gap-2">
                                    <div className="relative flex-1">
                                        <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                        <input
                                            type="email"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            placeholder="colleague@company.com"
                                            className="w-full rounded-xl pl-9 pr-3 py-2 text-xs border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-ember/20 focus:border-ember transition-colors"
                                        />
                                    </div>

                                    <select
                                        value={role}
                                        onChange={(e) => setRole(e.target.value as CollaboratorRole)}
                                        className="rounded-xl px-3 py-2 text-xs font-semibold border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
                                    >
                                        <option value="Contributor">Contributor</option>
                                        <option value="Admin">Admin</option>
                                        <option value="Viewer">Viewer</option>
                                    </select>

                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-ember text-ink text-xs font-semibold hover:bg-ember-dark transition-colors disabled:opacity-50 shrink-0 shadow-xs"
                                    >
                                        {submitting ? "Inviting..." : "Invite"}
                                    </button>
                                </div>

                                <p className="text-[10px] text-slate-400">
                                    <span className="font-semibold text-ember">Admin:</span> Edit project, team & repos ·{" "}
                                    <span className="font-semibold text-signal">Contributor:</span> Manage tasks ·{" "}
                                    <span className="font-semibold text-blue-400">Viewer:</span> Read-only
                                </p>

                                {(formError || error) && (
                                    <p className="text-xs text-danger font-medium">{formError || error}</p>
                                )}
                            </form>
                        ) : (
                            <div className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-surface-dark-raised/40 text-xs text-slate-500 dark:text-slate-400">
                                Your role (<span className="font-semibold">{currentRole ?? "Viewer"}</span>) has read-only access to team membership. Only Owners and Admins can invite or manage collaborators.
                            </div>
                        )}

                        {/* Existing Team Members List */}
                        <div className="space-y-2 flex-1 overflow-y-auto min-h-0">
                            <div className="flex items-center justify-between px-1">
                                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                    Active Team Members ({collaborators.length + 1})
                                </p>
                            </div>

                            {/* Real Owner Entry */}
                            <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-ember/30 bg-ember/5 dark:bg-ember/10 transition-colors">
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="h-8 w-8 rounded-full bg-ember text-ink flex items-center justify-center font-bold font-mono text-xs shrink-0">
                                        {ownerEmailDisplay.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                            {ownerEmailDisplay}
                                        </p>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                            {ownerNameDisplay}
                                        </p>
                                    </div>
                                </div>
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-ember/20 text-ember border border-ember/30 shrink-0">
                                    <Crown size={11} />
                                    <span>Owner</span>
                                </span>
                            </div>

                            {loading ? (
                                <div className="space-y-2">
                                    {[1, 2].map((i) => (
                                        <div key={i} className="h-12 rounded-xl bg-slate-200/60 dark:bg-white/5 animate-pulse" />
                                    ))}
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    {collaborators.map((collab) => {
                                        const initial = collab.email.charAt(0).toUpperCase();
                                        const badge = roleBadges[collab.role];
                                        const isSelf = Boolean(
                                            user?.email && user.email.toLowerCase() === collab.email.toLowerCase()
                                        );
                                        const isBusy = updatingId === collab.id;

                                        return (
                                            <div
                                                key={collab.id}
                                                className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-surface-dark-raised/50 transition-colors"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                    <div className="h-8 w-8 rounded-full bg-ember/15 text-ember flex items-center justify-center font-bold font-mono text-xs border border-ember/20 shrink-0">
                                                        {initial}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                                            {collab.email} {isSelf && <span className="text-[10px] text-ember">(You)</span>}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">
                                                            Added {new Date(collab.createdAt).toLocaleDateString()}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    {canManageTeam ? (
                                                        <select
                                                            aria-label={`Change role for ${collab.email}`}
                                                            value={collab.role}
                                                            disabled={isBusy}
                                                            onChange={(e) =>
                                                                void handleRoleChange(collab.id, e.target.value as CollaboratorRole)
                                                            }
                                                            className="rounded-lg px-2 py-1 text-[10px] font-bold border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-surface-dark text-slate-800 dark:text-slate-100 outline-none cursor-pointer disabled:opacity-50"
                                                        >
                                                            <option value="Admin">Admin</option>
                                                            <option value="Contributor">Contributor</option>
                                                            <option value="Viewer">Viewer</option>
                                                        </select>
                                                    ) : (
                                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.style}`}>
                                                            {badge.icon}
                                                            <span>{badge.label}</span>
                                                        </span>
                                                    )}

                                                    {canManageTeam ? (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() => void handleRemoveOrLeave(collab.id, isSelf)}
                                                            className="p-1 rounded text-slate-400 hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-50"
                                                            title="Remove collaborator"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    ) : isSelf ? (
                                                        <button
                                                            type="button"
                                                            disabled={isBusy}
                                                            onClick={() => void handleRemoveOrLeave(collab.id, true)}
                                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold text-danger border border-danger/30 hover:bg-danger/10 transition-colors disabled:opacity-50"
                                                            title="Leave this shared project"
                                                        >
                                                            <LogOut size={11} />
                                                            <span>Leave</span>
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>,
        document.body
    );
}

export default InviteCollaboratorModal;
