export const MAX_STYLIST_IMAGE_BYTES = 2 * 1024 * 1024;

export function validStylistImage(input: unknown): input is string {
  if (typeof input !== "string" || input.length > Math.ceil(MAX_STYLIST_IMAGE_BYTES / 3) * 4 + 32) {
    return false;
  }
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!match || match[2].length % 4 !== 0) return false;
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > MAX_STYLIST_IMAGE_BYTES) return false;
  if (match[1] === "jpeg") return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (match[1] === "png") return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}
