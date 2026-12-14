import { decryptStorePaymentCard } from "@/lib/payments/store-card";
import { transferLink } from "@/lib/payments/transfer";
import { createHash } from "node:crypto";

export const AI_RECEIPT_BUCKET = "ai-payment-receipts";
export const MAX_RECEIPT_SIZE = 4 * 1024 * 1024;

export function readAiReceipt(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_RECEIPT_SIZE) return null;
  let contentType: string;
  let extension: string;
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    contentType = "image/png";
    extension = "png";
  } else if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    contentType = "image/jpeg";
    extension = "jpg";
  } else if (bytes.toString("ascii", 0, 5) === "%PDF-") {
    contentType = "application/pdf";
    extension = "pdf";
  } else {
    return null;
  }
  return { contentType, extension, digest: createHash("sha256").update(bytes).digest("hex") };
}

export function getAiPaymentDetails() {
  const raw = process.env.PAYMENT_CARD_NUMBER?.trim().replace(/\s/g, "") ?? "";
  const holder = process.env.PAYMENT_CARD_HOLDER?.trim();
  if (!/^[0-9]{16}$/.test(raw) || !holder) return null;
  return { cardNumber: raw.replace(/(.{4})(?=.)/g, "$1 "), holder,
    clickUrl: transferLink("click", process.env.PAYMENT_CLICK_TRANSFER_URL),
    paymeUrl: transferLink("payme", process.env.PAYMENT_PAYME_TRANSFER_URL),
  };
}

export function unpackWebTransfer(row: { card_encrypted: string; card_key_version: string }) {
  const card = decryptStorePaymentCard(row.card_encrypted, row.card_key_version);
  if (!card) throw new Error("Invalid stored payment destination");
  return { cardNumber: card.cardNumber.replace(/(.{4})(?=.)/g, "$1 "), holder: card.cardHolderName,
    clickUrl: card.clickUrl ?? null, paymeUrl: card.paymeUrl ?? null };
}
