export type ImageTransform = "invert" | "rotate-down" | "rotate-left" | "rotate-right" | "rotate-up";
const ROTATIONS: Record<ImageTransform, string> = { invert: "filter", "rotate-down": "180", "rotate-left": "270", "rotate-right": "90", "rotate-up": "0" };
function discordImageUrl(source: string): URL {
  let input: URL;
  try { input = new URL(source); } catch { throw new Error("Attach an image from Discord before running this command."); }
  if (input.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(input.hostname.toLowerCase())) {
    throw new Error("Only HTTPS images uploaded to Discord are supported.");
  }
  return input;
}
export function imageTransformUrl(source: string, transform: ImageTransform): string {
  const output = new URL("https://wsrv.nl/");
  output.searchParams.set("url", discordImageUrl(source).toString());
  output.searchParams.set("output", "png");
  if (transform === "invert") output.searchParams.set("filt", "negate");
  else output.searchParams.set("ro", ROTATIONS[transform]);
  return output.toString();
}
export function imageEnlargeUrl(source: string, width = 2048): string {
  if (!Number.isInteger(width) || width < 512 || width > 4096) throw new Error("Width must be between 512 and 4096 pixels.");
  const output = new URL("https://wsrv.nl/");
  output.searchParams.set("url", discordImageUrl(source).toString());
  output.searchParams.set("w", String(width));
  output.searchParams.set("output", "png");
  // Omit the provider's no-enlargement option so smaller images can be upscaled.
  return output.toString();
}
export function validateImageAttachment(contentType: string | null, size: number): void {
  if (!contentType?.toLowerCase().startsWith("image/")) throw new Error("The attachment must be an image.");
  if (size <= 0 || size > 8 * 1024 * 1024) throw new Error("Image must be smaller than 8 MB.");
}
