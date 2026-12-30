import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
export function seal(master: Buffer, id: string, key: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master, nonce);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([
    nonce,
    cipher.update(key, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
export function decrypt(master: Buffer, id: string, value: string) {
  const b = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", master, b.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(b.subarray(-16));
  return Buffer.concat([
    cipher.update(b.subarray(12, -16)),
    cipher.final(),
  ]).toString();
}
