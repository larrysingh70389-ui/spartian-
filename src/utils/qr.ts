export type QrKind = "text" | "url" | "upi" | "crypto" | "esewa" | "paypal";

export function buildQrPayload(kind: QrKind, value: string, note?: string): string {
  const input = value.trim();
  if (!input || input.length > 700) throw new Error("Enter a value between 1 and 700 characters.");
  if (kind === "url") {
    let url: URL;
    try { url = new URL(input); } catch { throw new Error("Enter a complete URL including https://."); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only HTTP and HTTPS URLs are supported.");
    return url.toString();
  }
  if (kind === "upi") {
    if (!/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(input)) throw new Error("Enter a valid UPI ID, such as name@bank.");
    const params = new URLSearchParams({ pa: input, pn: note?.trim().slice(0, 60) || "Payment" });
    return `upi://pay?${params.toString()}`;
  }
  if (kind === "crypto") {
    if (!/^[a-zA-Z0-9]{20,120}$/.test(input)) throw new Error("Enter a public wallet address (20–120 letters or numbers). Never enter a seed phrase or private key.");
    return input;
  }
  if (kind === "esewa" || kind === "paypal") {
    let url: URL;
    try { url = new URL(input); } catch { throw new Error("Enter a valid payment URL."); }
    const allowed = kind === "esewa" ? ["esewa.com.np", "esewa.com.np"] : ["paypal.com", "www.paypal.com"];
    if (url.protocol !== "https:" || !allowed.includes(url.hostname.toLowerCase())) throw new Error(`Enter an official https://${kind}.com payment URL.`);
    return url.toString();
  }
  return input;
}

export function qrImageUrl(payload: string): string {
  const url = new URL("https://api.qrserver.com/v1/create-qr-code/");
  url.searchParams.set("size", "600x600");
  url.searchParams.set("format", "png");
  url.searchParams.set("data", payload);
  return url.toString();
}
