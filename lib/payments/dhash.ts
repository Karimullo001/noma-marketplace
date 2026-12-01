import crypto from "crypto";

/**
 * Computes SHA-256 hex digest of raw receipt bytes.
 */
export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Pure-JS perceptual 64-bit dHash over an 8x8 grayscale matrix.
 * Never requires native bindings (sharp/canvas) so it runs safely on Vercel serverless.
 */
export function computeDHashFromGrayscale9x8(pixels9x8: Uint8Array): string {
  if (pixels9x8.length < 72) {
    throw new Error("Expected at least 72 grayscale pixels (9x8)");
  }
  let bits = BigInt(0);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = pixels9x8[row * 9 + col];
      const right = pixels9x8[row * 9 + col + 1];
      bits = (bits << BigInt(1)) | BigInt(left > right ? 1 : 0);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export function hammingDistanceHex(hashA: string, hashB: string): number {
  if (hashA.length !== hashB.length) return 64;
  let xor = BigInt("0x" + hashA) ^ BigInt("0x" + hashB);
  let dist = 0;
  while (xor > BigInt(0)) {
    dist += Number(xor & BigInt(1));
    xor >>= BigInt(1);
  }
  return dist;
}

export function isDuplicateReceiptDHash(hashA: string, hashB: string, threshold = 6): boolean {
  return hammingDistanceHex(hashA, hashB) <= threshold;
}
