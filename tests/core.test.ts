import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
    extractWebhookSyncUpdate,
    processGithubWebhookRequest,
    verifyGithubSignature,
} from "../api/github-webhook.ts";
import { isDateOverdue, parseLocalDate } from "../src/utils/time.ts";

test("verifyGithubSignature accepts valid HMAC-SHA256 signatures and rejects invalid ones", () => {
    const secret = "devboard-test-secret";
    const body = JSON.stringify({ action: "closed", pull_request: { number: 12, merged: true } });
    const digest = crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

    assert.equal(verifyGithubSignature(body, `sha256=${digest}`, secret), true);
    assert.equal(verifyGithubSignature(body, `sha256=${"0".repeat(64)}`, secret), false);
    assert.equal(verifyGithubSignature(body, "sha1=deadbeef", secret), false);
    assert.equal(verifyGithubSignature(body, undefined, secret), false);
    assert.equal(verifyGithubSignature(body, `sha256=${digest}`, ""), false);
});

test("extractWebhookSyncUpdate normalizes pull_request, issues, and ping events", () => {
    assert.deepEqual(extractWebhookSyncUpdate("ping", {}), { kind: "ping" });

    const mergedPr = extractWebhookSyncUpdate("pull_request", {
        repository: { full_name: "anujku-09/devboard-ai" },
        pull_request: {
            number: 42,
            title: "Add real-time Kanban sync",
            state: "closed",
            merged: true,
            draft: false,
        },
    });
    assert.deepEqual(mergedPr, {
        kind: "sync",
        repoFullName: "anujku-09/devboard-ai",
        linkType: "pull_request",
        number: 42,
        title: "Add real-time Kanban sync",
        nextState: "merged",
        shouldCompleteTasks: true,
    });

    const draftPr = extractWebhookSyncUpdate("pull_request", {
        repository: { full_name: "anujku-09/devboard-ai" },
        pull_request: {
            number: 43,
            title: "WIP feature",
            state: "open",
            merged: false,
            draft: true,
        },
    });
    assert.equal(draftPr.kind, "sync");
    if (draftPr.kind === "sync") {
        assert.equal(draftPr.nextState, "draft");
        assert.equal(draftPr.shouldCompleteTasks, false);
    }

    const closedIssue = extractWebhookSyncUpdate("issues", {
        repository: { full_name: "anujku-09/devboard-ai" },
        issue: {
            number: 18,
            title: "Fix RBAC owner badge",
            state: "closed",
        },
    });
    assert.deepEqual(closedIssue, {
        kind: "sync",
        repoFullName: "anujku-09/devboard-ai",
        linkType: "issue",
        number: 18,
        title: "Fix RBAC owner badge",
        nextState: "closed",
        shouldCompleteTasks: true,
    });
});

test("processGithubWebhookRequest enforces POST, signature, and graceful 202 without service role", async () => {
    const methodResp = await processGithubWebhookRequest({
        method: "GET",
        rawBody: "",
        signatureHeader: undefined,
        eventName: "ping",
        webhookSecret: "sec",
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
    });
    assert.equal(methodResp.status, 405);

    const body = JSON.stringify({
        repository: { full_name: "anujku-09/devboard-ai" },
        issue: { number: 7, title: "Demo issue", state: "closed" },
    });
    const sig = `sha256=${crypto.createHmac("sha256", "sec").update(body, "utf8").digest("hex")}`;

    const badSigResp = await processGithubWebhookRequest({
        method: "POST",
        rawBody: body,
        signatureHeader: "sha256=bad",
        eventName: "issues",
        webhookSecret: "sec",
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
    });
    assert.equal(badSigResp.status, 401);

    const okNoDbResp = await processGithubWebhookRequest({
        method: "POST",
        rawBody: body,
        signatureHeader: sig,
        eventName: "issues",
        webhookSecret: "sec",
        supabaseUrl: undefined,
        supabaseServiceRoleKey: undefined,
    });
    assert.equal(okNoDbResp.status, 202);
    assert.equal(okNoDbResp.body.ok, true);
    assert.equal(okNoDbResp.body.persisted, false);
});

test("parseLocalDate and isDateOverdue evaluate local YYYY-MM-DD dates accurately", () => {
    const parsed = parseLocalDate("2026-12-09");
    assert.equal(parsed.getFullYear(), 2026);
    assert.equal(parsed.getMonth(), 11);
    assert.equal(parsed.getDate(), 9);

    assert.equal(isDateOverdue("2000-01-01", "Todo"), true);
    assert.equal(isDateOverdue("2000-01-01", "In Progress"), true);
    assert.equal(isDateOverdue("2000-01-01", "Completed"), false);
    assert.equal(isDateOverdue("2099-12-31", "Todo"), false);
    assert.equal(isDateOverdue(null, "Todo"), false);
});
