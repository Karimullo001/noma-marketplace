import { z } from "zod";

export type TransferProvider = "click" | "payme";

// Recipient links are issued by the provider. A card number alone cannot generate one.
export function transferLink(provider: TransferProvider, value?: string | null) {
  const url = value?.trim();
  if (!url) return null;
  const recipient = provider === "click"
    ? /^https:\/\/my\.click\.uz\/clickp2p\/[a-fA-F0-9]{64}$/
    : /^https:\/\/payme\.uz\/[a-fA-F0-9]{24}$/;
  return recipient.test(url) ? url : null;
}

export const transferChangeSchema = z.object({
  action: z.enum(["submit", "approve", "reject"]),
  reference: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{5,64}$/).refine(value => value.replace(/-/g, "").length >= 5),
  amount: z.number().positive().finite().max(999999999999.99),
  claimId: z.string().uuid(),
});
