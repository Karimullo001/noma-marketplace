import crypto from "crypto";

export type LogLevel = "info" | "warn" | "error";

export interface LogContext {
  request_id?: string;
  bot?: string;
  update_id?: number | string;
  user_hash?: string;
  latency_ms?: number;
  [key: string]: unknown;
}

const SENSITIVE_KEYS = new Set([
  "token",
  "secret",
  "password",
  "card",
  "card_number",
  "cvv",
  "pin",
  "totp_secret",
  "encryption_keys",
  "service_role_key",
  "api_key",
  "authorization",
]);

export function hashForLog(value: string | number): string {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
}

function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (SENSITIVE_KEYS.has(lower) || lower.includes("secret") || lower.includes("token") || lower.includes("password")) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactObject(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logEvent(level: LogLevel, event: string, ctx: LogContext = {}): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...redactObject(ctx),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}
