import { computeBlindIndex, decryptSensitive, encryptSensitive } from "@/lib/crypto";

export interface StorePaymentCard {
  cardNumber: string;
  cardHolderName: string;
}

/** Strip internal encrypted card fields before returning store data to a client. */
export function omitObjectKeys<T extends object, K extends string>(
  value: T,
  keys: readonly K[]
): Omit<T, Extract<K, keyof T>> {
  const safe = { ...value } as unknown as Record<string, unknown>;
  for (const key of keys) delete safe[key];
  return safe as Omit<T, Extract<K, keyof T>>;
}

export function omitStorePaymentSecrets<T extends object>(value: T) {
  return omitObjectKeys(value, ["card_encrypted", "card_key_version", "card_hash"] as const);
}

export function normalizeStoreCardNumber(value: string): string {
  return value.replace(/\D/g, "");
}

export function encryptStorePaymentCard(cardNumberInput: string, cardHolderNameInput: string) {
  const cardNumber = normalizeStoreCardNumber(cardNumberInput);
  const cardHolderName = cardHolderNameInput.trim().replace(/\s+/g, " ");

  if (!/^\d{16}$/.test(cardNumber)) {
    throw new Error("Karta raqami 16 ta raqamdan iborat bo'lishi kerak.");
  }
  if (cardHolderName.length < 3 || cardHolderName.length > 100) {
    throw new Error("Karta egasining F.I.Sh. kamida 3 ta belgidan iborat bo'lishi kerak.");
  }

  const encrypted = encryptSensitive(JSON.stringify({ version: 1, cardNumber, cardHolderName }));
  return {
    card_encrypted: encrypted.ciphertext,
    card_key_version: encrypted.keyVersion,
    card_hash: computeBlindIndex(cardNumber),
  };
}

export function decryptStorePaymentCard(
  ciphertext: string | null | undefined,
  keyVersion: string | null | undefined
): StorePaymentCard | null {
  if (!ciphertext || !keyVersion) return null;
  const plaintext = decryptSensitive(ciphertext, keyVersion);
  try {
    const parsed = JSON.parse(plaintext) as Partial<StorePaymentCard>;
    const cardNumber = typeof parsed.cardNumber === "string" ? normalizeStoreCardNumber(parsed.cardNumber) : "";
    const cardHolderName = typeof parsed.cardHolderName === "string" ? parsed.cardHolderName.trim() : "";
    if (!/^\d{16}$/.test(cardNumber)) return null;
    return { cardNumber, cardHolderName };
  } catch {
    const cardNumber = normalizeStoreCardNumber(plaintext);
    if (!/^\d{16}$/.test(cardNumber)) return null;
    return { cardNumber, cardHolderName: "" };
  }
}
