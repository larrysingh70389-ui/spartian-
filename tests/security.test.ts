import { describe, expect, it } from "vitest";
import { decryptText, encryptText, generateTotp } from "../src/utils/security.js";

describe("security utilities", () => {
  it("encrypts and decrypts text with authenticated encryption", () => {
    const encrypted = encryptText("private note", "a-long-test-password");
    expect(decryptText(encrypted, "a-long-test-password")).toBe("private note");
  });
  it("rejects a wrong password or modified ciphertext", () => {
    const encrypted = encryptText("private note", "a-long-test-password");
    expect(() => decryptText(encrypted, "a-different-password")).toThrow(/decrypt/);
    const parsed = JSON.parse(Buffer.from(encrypted, "base64").toString("utf8"));
    parsed.data = Buffer.from("tampered").toString("base64");
    expect(() => decryptText(Buffer.from(JSON.stringify(parsed)).toString("base64"), "a-long-test-password")).toThrow(/decrypt/);
  });
  it("matches the RFC 6238 SHA-1 test vector at a fixed timestamp", () => {
    expect(generateTotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000)).toBe("287082");
  });
  it("rejects invalid secrets and weak passwords", () => {
    expect(() => generateTotp("not a base32 secret!")).toThrow(/Base32/);
    expect(() => encryptText("hello", "short")).toThrow(/password/i);
  });
});
