import crypto from "crypto";

export interface EncryptedPayload {
  ciphertext: string; // base64(iv + authTag + encrypted)
  keyVersion: string;
}

export type EncryptionKeyRing = Record<string, string>;

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

/**
 * Parses ENCRYPTION_KEYS JSON env var, e.g. '{"v1":"<64-hex>","v2":"<64-hex>"}'.
 * Falls back to a deterministic dev-only key if not set in non-production.
 */
export function getEncryptionKeyRing(overrideKeys?: EncryptionKeyRing): {
  keys: Record<string, Buffer>;
  latestVersion: string;
} {
  let rawMap: EncryptionKeyRing | undefined = overrideKeys;

  if (!rawMap) {
    const envVal = process.env.ENCRYPTION_KEYS;
    if (envVal) {
      rawMap = JSON.parse(envVal) as EncryptionKeyRing;
    } else if (process.env.NODE_ENV !== "production") {
      // Development/test fallback only
      const fallbackHex = crypto
        .createHash("sha256")
        .update(process.env.SUPABASE_SERVICE_ROLE_KEY || "noma-dev-encryption-key")
        .digest("hex");
      rawMap = { v1: fallbackHex };
    } else {
      throw new Error("ENCRYPTION_KEYS environment variable is required in production");
    }
  }

  const entries = Object.entries(rawMap).filter(([, hex]) => typeof hex === "string" && hex.length >= 64);
  if (entries.length === 0) {
    throw new Error("No valid 32-byte hex keys found in ENCRYPTION_KEYS");
  }

  const keys: Record<string, Buffer> = {};
  for (const [ver, hex] of entries) {
    keys[ver] = Buffer.from(hex.slice(0, 64), "hex");
  }

  // Latest version is the last key in the map (or highest vN)
  const sortedVersions = Object.keys(keys).sort((a, b) => {
    const na = parseInt(a.replace(/\D/g, ""), 10);
    const nb = parseInt(b.replace(/\D/g, ""), 10);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  });

  return {
    keys,
    latestVersion: sortedVersions[sortedVersions.length - 1],
  };
}

export function encryptSensitive(
  plaintext: string,
  overrideKeys?: EncryptionKeyRing
): EncryptedPayload {
  const { keys, latestVersion } = getEncryptionKeyRing(overrideKeys);
  const key = keys[latestVersion];
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const combined = Buffer.concat([iv, authTag, encrypted]);
  return {
    ciphertext: combined.toString("base64"),
    keyVersion: latestVersion,
  };
}

export function decryptSensitive(
  ciphertextBase64: string,
  keyVersion: string,
  overrideKeys?: EncryptionKeyRing
): string {
  const { keys } = getEncryptionKeyRing(overrideKeys);
  const key = keys[keyVersion];
  if (!key) {
    throw new Error(`Encryption key version '${keyVersion}' not found`);
  }

  const combined = Buffer.from(ciphertextBase64, "base64");
  if (combined.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error("Invalid encrypted payload");
  }

  const iv = combined.subarray(0, IV_LENGTH);
  const authTag = combined.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = combined.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function rotateEncryptedValue(
  ciphertextBase64: string,
  currentVersion: string,
  overrideKeys?: EncryptionKeyRing
): EncryptedPayload {
  const plaintext = decryptSensitive(ciphertextBase64, currentVersion, overrideKeys);
  return encryptSensitive(plaintext, overrideKeys);
}

/**
 * Computes HMAC-SHA256 blind index for duplicate detection (phone_hash, card_hash).
 */
export function computeBlindIndex(value: string, overrideKey?: string): string {
  const key =
    overrideKey ||
    process.env.BLIND_INDEX_KEY ||
    (process.env.NODE_ENV !== "production" ? "noma-dev-blind-index-key" : "");

  if (!key) {
    throw new Error("BLIND_INDEX_KEY is required in production");
  }

  const normalized = value.replace(/\s+/g, "").trim();
  return crypto.createHmac("sha256", key).update(normalized).digest("hex");
}

export function maskCardNumber(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, "");
  if (digits.length < 8) return "****";
  return `${digits.slice(0, 4)} **** **** ${digits.slice(-4)}`;
}
