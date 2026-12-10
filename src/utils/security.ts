import { createCipheriv, createDecipheriv, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";

const ITERATIONS = 310_000;
const KEY_LENGTH = 32;
const ALGORITHM = "aes-256-gcm";

export function encryptText(plaintext: string, password: string): string {
  if (!plaintext || plaintext.length > 4000) throw new Error("Text must contain 1–4,000 characters.");
  if (password.length < 8 || password.length > 256) throw new Error("Use a password between 8 and 256 characters.");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, "sha256");
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.from(JSON.stringify({
    v: 1, kdf: "pbkdf2-sha256", iterations: ITERATIONS,
    salt: salt.toString("base64"), iv: iv.toString("base64"),
    tag: tag.toString("base64"), data: ciphertext.toString("base64")
  })).toString("base64");
}

export function decryptText(payload: string, password: string): string {
  if (!payload || payload.length > 12_000) throw new Error("Encrypted input is empty or too long.");
  if (password.length < 8 || password.length > 256) throw new Error("Password must be between 8 and 256 characters.");
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
    if (!parsed || typeof parsed !== "object") throw new Error();
    const value = parsed as Record<string, unknown>;
    if (value.v !== 1 || value.kdf !== "pbkdf2-sha256" || value.iterations !== ITERATIONS ||
        typeof value.salt !== "string" || typeof value.iv !== "string" ||
        typeof value.tag !== "string" || typeof value.data !== "string") throw new Error();
    const salt = Buffer.from(value.salt, "base64");
    const iv = Buffer.from(value.iv, "base64");
    const tag = Buffer.from(value.tag, "base64");
    const data = Buffer.from(value.data, "base64");
    if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16 || data.length === 0) throw new Error();
    const key = pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, "sha256");
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Could not decrypt. Check the encrypted text and password.");
  }
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  if (!/^[A-Z2-7]+$/.test(clean) || clean.length < 16 || clean.length > 128) {
    throw new Error("Enter a valid Base32 authenticator secret (16–128 characters).");
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function generateTotp(secret: string, timestamp = Date.now()): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(timestamp / 30_000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(message).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}
