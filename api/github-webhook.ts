import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface WebhookSyncUpdate {
    kind: "sync";
    repoFullName: string;
    linkType: "pull_request" | "issue";
    number: number;
    title: string;
    nextState: string;
    shouldCompleteTasks: boolean;
}

export type WebhookParseResult =
    | { kind: "ping" }
    | { kind: "ignored"; reason: string }
    | WebhookSyncUpdate;

/**
 * Verifies GitHub's X-Hub-Signature-256 HMAC header in constant time.
 */
export function verifyGithubSignature(
    rawBody: string,
    signatureHeader: string | undefined,
    secret: string
): boolean {
    if (!secret || !signatureHeader || !signatureHeader.startsWith("sha256=")) {
        return false;
    }

    const expectedHex = crypto
        .createHmac("sha256", secret)
        .update(rawBody, "utf8")
        .digest("hex");
    const expected = `sha256=${expectedHex}`;

    const actualBuf = Buffer.from(signatureHeader, "utf8");
    const expectedBuf = Buffer.from(expected, "utf8");
    if (actualBuf.length !== expectedBuf.length) {
        return false;
    }

    return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Maps GitHub `pull_request` and `issues` webhook payloads into DevBoard task-link updates.
 */
export function extractWebhookSyncUpdate(
    eventName: string | undefined,
    payload: Record<string, unknown>
): WebhookParseResult {
    const normalizedEvent = (eventName || "").trim().toLowerCase();
    if (normalizedEvent === "ping") {
        return { kind: "ping" };
    }

    const repoObj = payload.repository as Record<string, unknown> | undefined;
    const repoFullName = typeof repoObj?.full_name === "string" ? repoObj.full_name.trim() : "";

    if (normalizedEvent === "pull_request") {
        const pr = payload.pull_request as Record<string, unknown> | undefined;
        const number = typeof pr?.number === "number" ? pr.number : Number.NaN;
        if (!repoFullName || !Number.isInteger(number)) {
            return { kind: "ignored", reason: "Missing repository or PR number." };
        }

        const merged = Boolean(pr?.merged);
        const draft = Boolean(pr?.draft);
        const rawState = typeof pr?.state === "string" ? pr.state.toLowerCase() : "open";
        const nextState = merged ? "merged" : draft && rawState === "open" ? "draft" : rawState;
        const title = typeof pr?.title === "string" ? pr.title.trim() : `PR #${number}`;

        return {
            kind: "sync",
            repoFullName,
            linkType: "pull_request",
            number,
            title,
            nextState,
            shouldCompleteTasks: merged,
        };
    }

    if (normalizedEvent === "issues") {
        const issue = payload.issue as Record<string, unknown> | undefined;
        const number = typeof issue?.number === "number" ? issue.number : Number.NaN;
        if (!repoFullName || !Number.isInteger(number)) {
            return { kind: "ignored", reason: "Missing repository or issue number." };
        }

        const rawState = typeof issue?.state === "string" ? issue.state.toLowerCase() : "open";
        const nextState = rawState === "closed" ? "closed" : "open";
        const title = typeof issue?.title === "string" ? issue.title.trim() : `Issue #${number}`;

        return {
            kind: "sync",
            repoFullName,
            linkType: "issue",
            number,
            title,
            nextState,
            shouldCompleteTasks: nextState === "closed",
        };
    }

    return { kind: "ignored", reason: `Unhandled GitHub event "${normalizedEvent || "unknown"}".` };
}

async function supabaseServiceRequest<T>(
    supabaseUrl: string,
    serviceRoleKey: string,
    path: string,
    init: RequestInit = {}
): Promise<T> {
    const response = await fetch(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/${path}`, {
        ...init,
        headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            "Content-Type": "application/json",
            ...(init.headers ?? {}),
        },
    });

    if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`Supabase REST error ${response.status}: ${text.slice(0, 200)}`);
    }

    if (response.status === 204) {
        return [] as unknown as T;
    }

    const raw = await response.text();
    return (raw ? JSON.parse(raw) : []) as T;
}

async function syncWebhookToSupabase(
    update: WebhookSyncUpdate,
    supabaseUrl: string,
    serviceRoleKey: string
): Promise<{ updatedLinks: number; completedTasks: number }> {
    const connections = await supabaseServiceRequest<Array<{ project_id: string }>>(
        supabaseUrl,
        serviceRoleKey,
        `repository_connections?full_name=ilike.${encodeURIComponent(update.repoFullName)}&select=project_id`
    );

    const projectIds = Array.from(new Set(connections.map((c) => c.project_id).filter(Boolean)));
    if (projectIds.length === 0) {
        return { updatedLinks: 0, completedTasks: 0 };
    }

    const projectList = `(${projectIds.join(",")})`;
    const tasks = await supabaseServiceRequest<
        Array<{ id: string; status: string; title: string; assignee_id: string | null }>
    >(
        supabaseUrl,
        serviceRoleKey,
        `tasks?project_id=in.${encodeURIComponent(projectList)}&select=id,status,title,assignee_id`
    );

    if (tasks.length === 0) {
        return { updatedLinks: 0, completedTasks: 0 };
    }

    const taskList = `(${tasks.map((t) => t.id).join(",")})`;
    const links = await supabaseServiceRequest<Array<{ id: string; task_id: string; state: string }>>(
        supabaseUrl,
        serviceRoleKey,
        `task_github_links?link_type=eq.${update.linkType}&github_number=eq.${update.number}&task_id=in.${encodeURIComponent(taskList)}&select=id,task_id,state`
    );

    if (links.length === 0) {
        return { updatedLinks: 0, completedTasks: 0 };
    }

    const linkIds = links.map((l) => l.id);
    await supabaseServiceRequest(
        supabaseUrl,
        serviceRoleKey,
        `task_github_links?id=in.${encodeURIComponent(`(${linkIds.join(",")})`)}`,
        {
            method: "PATCH",
            body: JSON.stringify({ state: update.nextState, title: update.title }),
        }
    );

    let completedTasks = 0;
    if (update.shouldCompleteTasks) {
        const linkedTaskIds = new Set(links.map((l) => l.task_id));
        const tasksToComplete = tasks.filter(
            (t) => linkedTaskIds.has(t.id) && t.status !== "Completed"
        );

        if (tasksToComplete.length > 0) {
            await supabaseServiceRequest(
                supabaseUrl,
                serviceRoleKey,
                `tasks?id=in.${encodeURIComponent(`(${tasksToComplete.map((t) => t.id).join(",")})`)}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({ status: "Completed" }),
                }
            );
            completedTasks = tasksToComplete.length;

            const notificationsPayload = tasksToComplete
                .filter((t) => Boolean(t.assignee_id))
                .map((t) => ({
                    user_id: t.assignee_id,
                    title: "Linked GitHub Item Closed",
                    message: `"${t.title}" was automatically marked Completed via GitHub #${update.number}.`,
                    type: "success",
                    link_path: "/tasks",
                }));

            if (notificationsPayload.length > 0) {
                await supabaseServiceRequest(
                    supabaseUrl,
                    serviceRoleKey,
                    "notifications",
                    {
                        method: "POST",
                        body: JSON.stringify(notificationsPayload),
                    }
                ).catch(() => {});
            }
        }
    }

    return { updatedLinks: links.length, completedTasks };
}

export async function processGithubWebhookRequest(params: {
    method: string;
    rawBody: string;
    signatureHeader: string | undefined;
    eventName: string | undefined;
    webhookSecret: string | undefined;
    supabaseUrl: string | undefined;
    supabaseServiceRoleKey: string | undefined;
}): Promise<{ status: number; body: Record<string, unknown> }> {
    if (params.method !== "POST") {
        return { status: 405, body: { error: "Method Not Allowed" } };
    }

    if (!params.webhookSecret) {
        return { status: 503, body: { error: "GITHUB_WEBHOOK_SECRET is not configured on the server." } };
    }

    if (!verifyGithubSignature(params.rawBody, params.signatureHeader, params.webhookSecret)) {
        return { status: 401, body: { error: "Invalid GitHub webhook signature." } };
    }

    let parsedPayload: Record<string, unknown>;
    try {
        parsedPayload = JSON.parse(params.rawBody) as Record<string, unknown>;
    } catch {
        return { status: 400, body: { error: "Malformed JSON webhook body." } };
    }

    const parsed = extractWebhookSyncUpdate(params.eventName, parsedPayload);
    if (parsed.kind === "ping") {
        return { status: 200, body: { ok: true, pong: true } };
    }

    if (parsed.kind === "ignored") {
        return { status: 200, body: { ok: true, ignored: true, reason: parsed.reason } };
    }

    if (!params.supabaseUrl || !params.supabaseServiceRoleKey) {
        return {
            status: 202,
            body: {
                ok: true,
                persisted: false,
                reason: "SUPABASE_SERVICE_ROLE_KEY not configured",
                update: parsed,
            },
        };
    }

    const stats = await syncWebhookToSupabase(
        parsed,
        params.supabaseUrl,
        params.supabaseServiceRoleKey
    );

    return {
        status: 200,
        body: {
            ok: true,
            persisted: true,
            ...stats,
            update: parsed,
        },
    };
}

function readRawNodeBody(req: IncomingMessage & { body?: unknown }): Promise<string> {
    if (typeof req.body === "string") return Promise.resolve(req.body);
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString("utf8"));

    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        req.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 262_144) {
                reject(new Error("Webhook payload too large"));
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            if (raw) {
                resolve(raw);
            } else if (req.body && typeof req.body === "object") {
                resolve(JSON.stringify(req.body));
            } else {
                resolve("");
            }
        });
        req.on("error", reject);
    });
}

export default async function handler(
    req: IncomingMessage & { body?: unknown },
    res: ServerResponse
): Promise<void> {
    try {
        const rawBody = await readRawNodeBody(req);
        const signatureHeader =
            typeof req.headers["x-hub-signature-256"] === "string"
                ? req.headers["x-hub-signature-256"]
                : undefined;
        const eventName =
            typeof req.headers["x-github-event"] === "string"
                ? req.headers["x-github-event"]
                : undefined;

        const result = await processGithubWebhookRequest({
            method: req.method || "GET",
            rawBody,
            signatureHeader,
            eventName,
            webhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
            supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
            supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        });

        res.statusCode = result.status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result.body));
    } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(
            JSON.stringify({
                error: err instanceof Error ? err.message : "GitHub webhook processing error",
            })
        );
    }
}
