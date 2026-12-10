export type ImageTransform = "invert" | "rotate-down" | "rotate-left" | "rotate-right" | "rotate-up";

const ROTATIONS: Record<ImageTransform, string> = {
  invert: "filter",
  "rotate-down": "180",
  "rotate-left": "270",
  "rotate-right": "90",
  "rotate-up": "0"
};

export function imageTransformUrl(source: string, transform: ImageTransform): string {
  let input: URL;
  try {
    input = new URL(source);
  } catch {
    throw new Error("Attach an image from Discord before running this command.");
  }

  const allowedHosts = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
  if (input.protocol !== "https:" || !allowedHosts.has(input.hostname.toLowerCase())) {
    throw new Error("Only HTTPS images uploaded to Discord are supported.");
  }

  const output = new URL("https://wsrv.nl/");
  output.searchParams.set("url", input.toString());
  output.searchParams.set("output", "png");
  if (transform === "invert") output.searchParams.set("filt", "negate");
  else output.searchParams.set("ro", ROTATIONS[transform]);
  return output.toString();
}

export function validateImageAttachment(contentType: string | null, size: number): void {
  if (!contentType?.toLowerCase().startsWith("image/")) {
    throw new Error("The attachment must be an image.");
  }
  if (size <= 0 || size > 8 * 1024 * 1024) {
    throw new Error("Image must be smaller than 8 MB.");
  }
}
