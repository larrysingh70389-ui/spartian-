import { describe, expect, it } from "vitest";
import { convertBinary, sanitizeUrl } from "../src/utils/text.js";

describe("text utilities", () => {
  it("converts text to 8-bit binary and back", () => {
    expect(convertBinary("A")).toBe("01000001");
    expect(convertBinary("01000001")).toBe("A");
  });
  it("rejects malformed binary groups", () => {
    expect(() => convertBinary("101")).toThrow(/8-bit/);
  });
  it("removes common tracking parameters but preserves useful query values", () => {
    expect(sanitizeUrl("https://example.com/path?utm_source=x&id=42#section")).toBe("https://example.com/path?id=42");
  });
  it("rejects non-http protocols", () => {
    expect(() => sanitizeUrl("javascript:alert(1)")).toThrow(/HTTP/);
  });
});
