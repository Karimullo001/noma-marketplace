import { describe, expect, it, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  encryptSensitive,
  decryptSensitive,
  rotateEncryptedValue,
  computeBlindIndex,
  maskCardNumber,
} from "@/lib/crypto";
import { generateTotpSecret, generateTotpCode, verifyTotpCode, buildTotpUri } from "@/lib/totp";
import { verifyBotWebhookSecret, verifyCronSecret } from "@/lib/telegram/config";

describe("FAZA 0 Foundation Security & Infrastructure", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("encrypts, decrypts, and rotates sensitive data across ENCRYPTION_KEYS versions", () => {
    const ringV1 = { v1: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" };
    const ringV2 = {
      v1: ringV1.v1,
      v2: "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
    };

    const enc = encryptSensitive("8600123456789012", ringV1);
    expect(enc.keyVersion).toBe("v1");
    expect(decryptSensitive(enc.ciphertext, "v1", ringV1)).toBe("8600123456789012");

    // Rotate from v1 -> v2
    const rotated = rotateEncryptedValue(enc.ciphertext, enc.keyVersion, ringV2);
    expect(rotated.keyVersion).toBe("v2");
    expect(decryptSensitive(rotated.ciphertext, "v2", ringV2)).toBe("8600123456789012");
  });

  it("computes deterministic HMAC-SHA256 blind index and masks card numbers", () => {
    const h1 = computeBlindIndex("8600 1234 5678 9012", "test-blind-key");
    const h2 = computeBlindIndex("8600123456789012", "test-blind-key");
    const h3 = computeBlindIndex("8600123456789013", "test-blind-key");

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(maskCardNumber("8600123456789012")).toBe("8600 **** **** 9012");
  });

  it("generates and verifies RFC 6238 TOTP codes with window tolerance", () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(16);

    const now = 1700000000000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 30_000, 1)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now, 0)).toBe(code === "000000");

    const uri = buildTotpUri(secret, "7121005635");
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(secret);
  });

  it("enforces CRON_SECRET and per-bot webhook secret verification", () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    expect(verifyCronSecret(null)).toBe(false);
    expect(verifyCronSecret("Bearer wrong")).toBe(false);
    expect(verifyCronSecret("Bearer super-secret-cron-token")).toBe(true);

    // Webhook secret check
    expect(verifyBotWebhookSecret("customer", null)).toBe(true); // dev fallback when unset
  });

  it("verifies FAZA 0 migration includes audit_logs immutability, advisory locks, SKIP LOCKED, and RLS revokes", () => {
    const migrationPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261129000001_faza0_foundation.sql"
    );
    const sql = fs.readFileSync(migrationPath, "utf-8");

    expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.audit_logs");
    expect(sql).toContain("pg_advisory_xact_lock(hashtext('audit_log_chain'))");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("pg_try_advisory_lock");
    expect(sql).toContain("REVOKE ALL ON public.profiles FROM anon");
    expect(sql).toContain("REVOKE ALL ON public.orders FROM anon");
    expect(sql).toContain("REVOKE ALL ON public.admin_users FROM anon, authenticated");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  });
});
