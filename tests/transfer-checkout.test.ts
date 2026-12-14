import { expect, it, vi, afterEach } from "vitest";
import { storeCreateSchema, storeUpdateSchema } from "@/lib/validation/schemas";
import { transferLink, transferChangeSchema } from "@/lib/payments/transfer";
import { getAiPaymentDetails } from "@/lib/payments/ai-receipts";

const store = { name: "Atlas", description: "Sinov uchun tavsif", address: "Namangan", category: "Libos", phone: "+998901234567" };
const card = { payment_card_number: "4111111111111111", payment_card_holder_name: "TEST HOLDER" };
const click = "https://my.click.uz/clickp2p/" + "A".repeat(64);
const payme = "https://payme.uz/" + "1".repeat(24);

afterEach(() => vi.unstubAllEnvs());

it("requires a payout card to open a store and supports edits to an existing store", () => {
  expect(storeCreateSchema.safeParse(store).success).toBe(false);
  expect(storeCreateSchema.safeParse({ ...store, ...card }).success).toBe(true);
  expect(storeUpdateSchema.safeParse(store).success).toBe(true);
});

it("accepts only provider-issued recipient paths for the selected app", () => {
  expect(transferLink("click", click)).toBe(click);
  expect(transferLink("payme", payme)).toBe(payme);
  for (const url of [payme + "?next=https://example.org", payme.replace("payme.uz", "payme.uz.example.org"), payme.replace("https:", "http:"), payme.replace("//", "//info@"), click]) {
    expect(transferLink("payme", url)).toBeNull();
  }
  expect(storeCreateSchema.safeParse({ ...store, ...card, click_url: payme }).success).toBe(false);
});

it("uses the platform owner's configured links for web subscriptions", () => {
  vi.stubEnv("PAYMENT_CARD_NUMBER", card.payment_card_number);
  vi.stubEnv("PAYMENT_CARD_HOLDER", card.payment_card_holder_name);
  vi.stubEnv("PAYMENT_CLICK_TRANSFER_URL", click);
  expect(getAiPaymentDetails()?.clickUrl).toBe(click);
});

it("requires an amount and reference, and binds decisions to one claim", () => {
  expect(transferChangeSchema.safeParse({ action: "submit", reference: " TX-0123 ", amount: 19900, claimId: crypto.randomUUID() }).success).toBe(true);
  expect(transferChangeSchema.safeParse({ action: "approve", reference: "TX-0123", amount: 19900 }).success).toBe(false);
  expect(transferChangeSchema.safeParse({ action: "submit", reference: " ", amount: 19900 }).success).toBe(false);
});
