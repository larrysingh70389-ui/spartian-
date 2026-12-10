const TRACKING_KEYS = new Set([
  "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid",
  "igshid", "si", "ref_src", "ref_url"
]);

export function convertBinary(input: string): string {
  const value = input.trim();
  if (!value) throw new Error("Enter text or a binary sequence.");

  if (/^[01\s]+$/.test(value) && /[01]/.test(value)) {
    const groups = value.split(/\s+/).filter(Boolean);
    if (groups.some((group) => !/^[01]{8}$/.test(group))) {
      throw new Error("Binary input must contain 8-bit groups separated by spaces.");
    }
    return groups.map((group) => String.fromCharCode(Number.parseInt(group, 2))).join("");
  }

  return [...value].map((character) => character.charCodeAt(0).toString(2).padStart(8, "0")).join(" ");
}

export function sanitizeUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid URL including https:// or http://.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only HTTP and HTTPS links are supported.");

  for (const key of [...url.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_KEYS.has(lower) || lower.startsWith("vero_") || lower.startsWith("oly_")) {
      url.searchParams.delete(key);
    }
  }
  url.hash = "";
  return url.toString();
}
