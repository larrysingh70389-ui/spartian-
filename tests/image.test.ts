import { describe, expect, it } from "vitest";
import { imageTransformUrl, validateImageAttachment } from "../src/utils/image.js";

describe("image transformations", () => {
  const source = "https://cdn.discordapp.com/attachments/123/456/photo.jpg";
  it("creates an invert URL using the negate filter", () => {
    const url = new URL(imageTransformUrl(source, "invert"));
    expect(url.hostname).toBe("wsrv.nl");
    expect(url.searchParams.get("filt")).toBe("negate");
  });
  it("maps rotations to right angles", () => {
    expect(new URL(imageTransformUrl(source, "rotate-right")).searchParams.get("ro")).toBe("90");
    expect(new URL(imageTransformUrl(source, "rotate-down")).searchParams.get("ro")).toBe("180");
    expect(new URL(imageTransformUrl(source, "rotate-left")).searchParams.get("ro")).toBe("270");
    expect(new URL(imageTransformUrl(source, "rotate-up")).searchParams.get("ro")).toBe("0");
  });
  it("rejects non-Discord URLs and non-image or oversized attachments", () => {
    expect(() => imageTransformUrl("https://example.com/a.png", "invert")).toThrow();
    expect(() => validateImageAttachment("text/plain", 100)).toThrow();
    expect(() => validateImageAttachment("image/png", 9 * 1024 * 1024)).toThrow();
    expect(() => validateImageAttachment("image/png", 100)).not.toThrow();
  });
});
