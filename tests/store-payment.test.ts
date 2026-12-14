import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptStorePaymentCard, encryptStorePaymentCard } from "@/lib/payments/store-card";

const previousEncryptionKeys = process.env.ENCRYPTION_KEYS;
const previousBlindIndexKey = process.env.BLIND_INDEX_KEY;
const TEST_CARD = "4111111111111111";

describe("Store payout card encryption", () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEYS = JSON.stringify({ v1: "ab".repeat(32) });
    process.env.BLIND_INDEX_KEY = "unit-test-only-blind-index-key";
  });

  afterEach(() => {
    if (previousEncryptionKeys === undefined) delete process.env.ENCRYPTION_KEYS;
    else process.env.ENCRYPTION_KEYS = previousEncryptionKeys;
    if (previousBlindIndexKey === undefined) delete process.env.BLIND_INDEX_KEY;
    else process.env.BLIND_INDEX_KEY = previousBlindIndexKey;
  });

  it("encrypts merchant card details and decrypts them for a server-side authorized flow", () => {
    const encrypted = encryptStorePaymentCard(TEST_CARD, "ALI VALIYEV");
    expect(encrypted.card_encrypted).not.toContain(TEST_CARD);
    expect(encrypted.card_hash).not.toBe(TEST_CARD);
    expect(encrypted.card_key_version).toBe("v1");
    expect(decryptStorePaymentCard(encrypted.card_encrypted, encrypted.card_key_version)).toEqual({
      cardNumber: TEST_CARD,
      cardHolderName: "ALI VALIYEV",
    });
  });

  it("rejects invalid card numbers and missing cardholder names", () => {
    expect(() => encryptStorePaymentCard("1234", "ALI VALIYEV")).toThrow();
    expect(() => encryptStorePaymentCard(TEST_CARD, "")).toThrow();
  });

  it("returns no card when a store has no payout details", () => {
    expect(decryptStorePaymentCard(null, null)).toBeNull();
  });
});

it("preserves omitted recipient links only while the payout card stays the same", async () => {
  const { mergeStoreRecipientLinks } = await import("@/lib/payments/store-card");
  const previous = { cardNumber: TEST_CARD, cardHolderName: "TEST HOLDER", clickUrl: "https://my.click.uz/clickp2p/" + "A".repeat(64) };
  expect(mergeStoreRecipientLinks(TEST_CARD, {}, previous).clickUrl).toBe(previous.clickUrl);
  expect(mergeStoreRecipientLinks(TEST_CARD, { click_url: "" }, previous).clickUrl).toBe("");
  expect(mergeStoreRecipientLinks("4000000000000002", {}, previous).clickUrl).toBeUndefined();
});
