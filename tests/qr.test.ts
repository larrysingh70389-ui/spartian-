import { describe, expect, it } from "vitest";
import { buildQrPayload, qrImageUrl } from "../src/utils/qr.js";

describe("QR payloads", () => {
  it("builds text, URL and UPI payloads", () => {
    expect(buildQrPayload("text", "hello")).toBe("hello");
    expect(buildQrPayload("url", "https://example.com")).toBe("https://example.com/");
    expect(buildQrPayload("upi", "name@bank", "Leonidas")).toContain("upi://pay?");
  });
  it("accepts public crypto addresses but rejects secrets and malformed values", () => {
    expect(buildQrPayload("crypto", "0x1234567890abcdef1234567890abcdef12345678")).toContain("0x");
    expect(() => buildQrPayload("crypto", "seed phrase secret words")).toThrow(/public wallet/);
  });
  it("restricts payment links to official hosts", () => {
    expect(buildQrPayload("paypal", "https://www.paypal.com/paypalme/example")).toContain("paypal.com");
    expect(() => buildQrPayload("paypal", "https://evil.example/pay")).toThrow(/official/);
  });
  it("creates an encoded QR image URL", () => {
    const url = new URL(qrImageUrl("hello world"));
    expect(url.hostname).toBe("api.qrserver.com");
    expect(url.searchParams.get("data")).toBe("hello world");
  });
});
