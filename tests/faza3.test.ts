import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  computeSha256Hex,
  computeDHashFromGrayscale9x8,
  hammingDistanceHex,
  isDuplicateReceiptDHash,
} from "@/lib/payments/dhash";
import {
  generateReferenceCode,
  isEntitlementActive,
  calculateNewPeriodEnd,
} from "@/lib/payments/subscriptions";

describe("FAZA 3 Payment Bot, dHash, Subscriptions & Atomic Approval", () => {
  it("computes SHA-256 and pure-JS dHash and detects cropped/near-duplicate receipts", () => {
    const sha = computeSha256Hex(Buffer.from("receipt-bytes"));
    expect(sha).toHaveLength(64);

    const imgA = new Uint8Array(72);
    for (let i = 0; i < 72; i++) imgA[i] = (i * 7) % 255;

    const imgB = new Uint8Array(imgA);
    imgB[0] = imgB[0] === 0 ? 1 : 0; // tiny change

    const hashA = computeDHashFromGrayscale9x8(imgA);
    const hashB = computeDHashFromGrayscale9x8(imgB);
    expect(hashA).toHaveLength(16);
    expect(hammingDistanceHex(hashA, hashB)).toBeLessThanOrEqual(6);
    expect(isDuplicateReceiptDHash(hashA, hashB, 6)).toBe(true);
  });

  it("generates NM-XXXXX reference codes and enforces server-side entitlement expiry", () => {
    const ref = generateReferenceCode();
    expect(ref).toMatch(/^NM-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);

    const now = new Date("2026-12-01T10:00:00Z");
    const active = {
      status: "active" as const,
      period_end: "2026-12-10T10:00:00Z",
      grace_until: null,
    };
    const expiredNoGrace = {
      status: "active" as const,
      period_end: "2026-11-30T10:00:00Z",
      grace_until: null,
    };
    const inGrace = {
      status: "grace" as const,
      period_end: "2026-11-30T10:00:00Z",
      grace_until: "2026-12-03T10:00:00Z",
    };

    expect(isEntitlementActive(active, now)).toBe(true);
    expect(isEntitlementActive(expiredNoGrace, now)).toBe(false);
    expect(isEntitlementActive(inGrace, now)).toBe(true);
  });

  it("extends active same-plan subscriptions by +30 days and resets period on upgrade", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const existing = {
      status: "active",
      plan: "standard",
      period_end: "2026-12-15T00:00:00Z",
    };

    const renewed = calculateNewPeriodEnd(existing, "standard", now);
    expect(renewed.periodEnd.toISOString()).toBe("2027-01-14T00:00:00.000Z");

    const upgraded = calculateNewPeriodEnd(existing, "pro", now);
    expect(upgraded.periodEnd.toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("verifies FAZA 3 migration includes immutable payments ledger, approve_payment_request RPC, and RLS", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261129000003_faza3_payments_subscriptions.sql"),
      "utf-8"
    );
    expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.payments");
    expect(sql).toContain("approve_payment_request");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("REVOKE ALL ON public.payment_requests FROM anon, authenticated");
    expect(sql).toContain("REVOKE ALL ON public.subscriptions FROM anon, authenticated");
  });
});
