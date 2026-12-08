import { supabase } from "../lib/supabase";
import type { WorkspaceNotification, NotificationType } from "../types/notification";

const NOTIFICATION_EVENT = "devboard:notification_change";

export interface NotificationRow {
    id: string;
    user_id: string;
    title: string;
    message: string;
    type: NotificationType;
    link_path: string | null;
    read: boolean;
    created_at: string;
}

function getStorageKey(userId?: string | null): string {
    return `devboard_notifications_${userId || "guest"}`;
}

function isLocalOnlyId(id: string): boolean {
    return id.startsWith("notif-") || id.startsWith("welcome-");
}

function isMissingNotificationsTable(error: { code?: string; message?: string } | null): boolean {
    if (!error) return false;
    const msg = error.message?.toLowerCase() ?? "";
    return error.code === "42P01" || error.code === "PGRST205" || msg.includes("does not exist");
}

export function formatNotificationTime(isoDate: string): string {
    const ms = Date.now() - new Date(isoDate).getTime();
    if (!Number.isFinite(ms) || ms < 60_000) return "Just now";
    const mins = Math.floor(ms / 60_000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

export function mapDbNotification(row: NotificationRow): WorkspaceNotification {
    return {
        id: row.id,
        title: row.title,
        message: row.message,
        timestamp: formatNotificationTime(row.created_at),
        type: row.type,
        read: row.read,
        linkPath: row.link_path,
    };
}

/**
 * Returns notifications scoped strictly to the authenticated user.
 * Avoids global/shared localStorage leakage across accounts.
 */
export function getStoredNotifications(userId?: string | null): WorkspaceNotification[] {
    if (localStorage.getItem("devboard_notifications")) {
        localStorage.removeItem("devboard_notifications");
    }

    try {
        const key = getStorageKey(userId);
        const raw = localStorage.getItem(key);
        if (raw) {
            return JSON.parse(raw);
        }
    } catch (e) {
        console.warn("Failed to load notifications from localStorage:", e);
    }

    return [
        {
            id: `welcome-${userId || "init"}`,
            title: "Welcome to DevBoard AI",
            message: "Your workspace is ready. Create a project to start planning with Gemini AI.",
            timestamp: "Just now",
            type: "info",
            read: false,
            linkPath: "/projects",
        },
    ];
}

export function saveStoredNotifications(
    userId: string | null | undefined,
    notifications: WorkspaceNotification[]
): void {
    try {
        const key = getStorageKey(userId);
        localStorage.setItem(key, JSON.stringify(notifications));
    } catch (e) {
        console.warn("Failed to save notifications to localStorage:", e);
    }
}

export async function fetchUserNotifications(userId?: string | null): Promise<WorkspaceNotification[]> {
    if (!userId) return getStoredNotifications(null);

    try {
        const { data, error } = await supabase
            .from("notifications")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(30);

        if (error) {
            if (isMissingNotificationsTable(error)) {
                return getStoredNotifications(userId);
            }
            return getStoredNotifications(userId);
        }

        const mapped = ((data ?? []) as NotificationRow[]).map(mapDbNotification);
        if (mapped.length > 0) {
            saveStoredNotifications(userId, mapped);
            return mapped;
        }

        return getStoredNotifications(userId);
    } catch {
        return getStoredNotifications(userId);
    }
}

export function addWorkspaceNotification(
    userId: string | null | undefined,
    item: {
        title: string;
        message: string;
        type: NotificationType;
        linkPath?: string | null;
    }
): void {
    if (!userId) return;

    const current = getStoredNotifications(userId);
    const newNotif: WorkspaceNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: item.title,
        message: item.message,
        type: item.type,
        timestamp: "Just now",
        read: false,
        linkPath: item.linkPath ?? null,
    };

    const updated = [newNotif, ...current.slice(0, 19)];
    saveStoredNotifications(userId, updated);
    window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT, { detail: { userId } }));

    // Best-effort persist to Supabase notifications table
    void Promise.resolve(
        supabase
            .from("notifications")
            .insert({
                user_id: userId,
                title: item.title,
                message: item.message,
                type: item.type,
                link_path: item.linkPath ?? null,
            })
    ).catch(() => {});
}

export async function markNotificationRead(userId: string | undefined, id: string): Promise<void> {
    if (!userId || isLocalOnlyId(id)) return;
    await supabase
        .from("notifications")
        .update({ read: true })
        .eq("id", id)
        .eq("user_id", userId);
}

export async function markAllNotificationsRead(userId: string | undefined): Promise<void> {
    if (!userId) return;
    await supabase
        .from("notifications")
        .update({ read: true })
        .eq("user_id", userId)
        .eq("read", false);
}

export async function deleteNotificationById(userId: string | undefined, id: string): Promise<void> {
    if (!userId || isLocalOnlyId(id)) return;
    await supabase
        .from("notifications")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
}

export async function clearAllUserNotifications(userId: string | undefined): Promise<void> {
    if (!userId) return;
    await supabase
        .from("notifications")
        .delete()
        .eq("user_id", userId);
}
