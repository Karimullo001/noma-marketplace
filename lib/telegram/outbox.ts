import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendTelegramMessage } from "./client";
import type { BotType } from "./config";
import type { OutboxPayload } from "./types";

export interface EnqueueOptions {
  botType: BotType;
  chatId: string | number;
  payload: OutboxPayload;
  delaySeconds?: number;
  dedupeKey?: string;
}

/**
 * Enqueues a Telegram notification in notifications_outbox and triggers immediate dispatch.
 */
export async function enqueueTelegramNotification({
  botType,
  chatId,
  payload,
  delaySeconds = 0,
  dedupeKey,
}: EnqueueOptions): Promise<{ success: boolean; outboxId?: string; error?: string }> {
  const admin = createAdminSupabaseClient();
  const chatIdStr = String(chatId).trim();

  if (!chatIdStr) {
    return { success: false, error: "Empty chat_id" };
  }

  const nextAttemptAt = new Date(Date.now() + delaySeconds * 1000).toISOString();

  if (!admin) {
    return { success: false, error: "Supabase outbox is unavailable; notification was not sent" };
  }

  try {
    const insertRow: Record<string, unknown> = {
      bot_type: botType,
      chat_id: chatIdStr,
      payload,
      status: "pending",
      attempts: 0,
      max_attempts: 8,
      next_attempt_at: nextAttemptAt,
      deliver_after: nextAttemptAt,
    };
    if (dedupeKey) {
      insertRow.dedupe_key = dedupeKey;
    }

    const { data, error } = await admin
      .from("notifications_outbox")
      .insert(insertRow)
      .select("id")
      .single();

    if (error) {
      // Unique violation on dedupe_key means already enqueued
      if (error.code === "23505" && dedupeKey) {
        return { success: true };
      }
      console.error("[Outbox] Failed to enqueue notification:", error);
      // Never bypass durable idempotency after an ambiguous insert failure.
      return { success: false, error: "Notification could not be persisted to the outbox" };
    }

    const outboxId = data.id;

    // Attempt immediate delivery before the request finishes. Failed deliveries remain
    // persisted as failed outbox rows for the worker/retry path.
    if (delaySeconds <= 0) {
      try {
        await dispatchOutboxItem(outboxId);
      } catch (err) {
        console.error(`[Outbox] Immediate dispatch failed for ${outboxId}:`, err);
      }
    }

    return { success: true, outboxId };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Enqueue error";
    return { success: false, error: message };
  }
}

/**
 * Dispatches a single outbox row with Telegram 429 and 403 handling.
 */
export async function dispatchOutboxItem(outboxId: string): Promise<boolean> {
  const admin = createAdminSupabaseClient();
  if (!admin) return false;

  const { data: item, error: fetchErr } = await admin
    .from("notifications_outbox")
    .select("*")
    .eq("id", outboxId)
    .single();

  if (fetchErr || !item || item.status === "sent" || item.status === "dead") {
    return false;
  }

  const attempts = item.status === "processing"
    ? Math.max(1, item.attempts || 1)
    : (item.attempts || 0) + 1;
  const maxAttempts = item.max_attempts || 5;

  const res = await sendTelegramMessage(item.bot_type as BotType, item.chat_id, item.payload);

  if (res.ok) {
    await admin
      .from("notifications_outbox")
      .update({
        status: "sent",
        attempts,
        locked_until: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", outboxId);
    return true;
  }

  // Handle Telegram 403 (User blocked bot) -> mark dead immediately
  const desc = res.description || "";
  const isBlocked =
    res.error_code === 403 ||
    desc.includes("bot was blocked by the user") ||
    desc.includes("user is deactivated");

  if (isBlocked) {
    await admin
      .from("notifications_outbox")
      .update({
        status: "dead",
        attempts,
        last_error: desc,
        updated_at: new Date().toISOString(),
      })
      .eq("id", outboxId);

    // Unlink invalid chat id from profile so we don't attempt in future
    await admin
      .from("profiles")
      .update({ telegram_chat_id: null })
      .eq("telegram_chat_id", item.chat_id);

    return false;
  }

  // Handle Telegram 429 (Too Many Requests / rate limit)
  let retryAfterSeconds = res.parameters?.retry_after;
  if (!retryAfterSeconds && res.error_code === 429) {
    retryAfterSeconds = 30; // default safe cooldown
  }

  // Calculate exponential backoff: 10s, 30s, 90s, 270s...
  const backoffSeconds = retryAfterSeconds || Math.min(3600, Math.pow(3, attempts) * 10);
  const nextAttempt = new Date(Date.now() + backoffSeconds * 1000).toISOString();
  const nextStatus = attempts >= maxAttempts ? "dead" : "failed";

  await admin
    .from("notifications_outbox")
    .update({
      status: nextStatus,
      attempts,
      next_attempt_at: nextAttempt,
      locked_until: null,
      last_error: desc,
      updated_at: new Date().toISOString(),
    })
    .eq("id", outboxId);

  return false;
}

/**
 * Claims and dispatches a batch of due outbox items using FOR UPDATE SKIP LOCKED.
 */
export async function processOutboxBatch(limit = 20): Promise<{ claimed: number; sent: number; failed: number }> {
  const admin = createAdminSupabaseClient();
  if (!admin) return { claimed: 0, sent: 0, failed: 0 };

  const { data: items, error } = await admin.rpc("claim_outbox_batch", {
    p_limit: limit,
    p_lease_seconds: 60,
  });

  if (error) {
    console.error("[Outbox] claim_outbox_batch RPC failed:", error);
    return { claimed: 0, sent: 0, failed: 1 };
  }

  if (!Array.isArray(items)) {
    console.error("[Outbox] claim_outbox_batch returned an invalid payload");
    return { claimed: 0, sent: 0, failed: 1 };
  }

  if (items.length === 0) {
    return { claimed: 0, sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;
  for (const item of items) {
    const ok = await dispatchOutboxItem(item.id);
    if (ok) sent++;
    else failed++;
    // Respect Telegram ~30 msg/s global rate limit
    await new Promise((r) => setTimeout(r, 35));
  }

  return { claimed: items.length, sent, failed };
}
