import { describe, expect, it } from "vitest";
import { imageEnlargeUrl, imageTransformUrl, validateImageAttachment } from "../src/utils/image.js";
describe("image transformations", () => {
  const source = "https://cdn.discordapp.com/attachments/123/456/photo.jpg";
  it("creates an invert URL using the negate filter", () => {
    const url = new URL(imageTransformUrl(source, "invert"));
    expect(url.hostname).toBe("wsrv.nl"); expect(url.searchParams.get("filt")).toBe("negate");
  });
  it("maps rotations to right angles", () => {
    expect(new URL(imageTransformUrl(source, "rotate-right")).searchParams.get("ro")).toBe("90");
    expect(new URL(imageTransformUrl(source, "rotate-down")).searchParams.get("ro")).toBe("180");
    expect(new URL(imageTransformUrl(source, "rotate-left")).searchParams.get("ro")).toBe("270");
    expect(new URL(imageTransformUrl(source, "rotate-up")).searchParams.get("ro")).toBe("0");
  });
  it("builds a resize URL that permits enlargement", () => {
    const url = new URL(imageEnlargeUrl(source));
    expect(url.searchParams.get("w")).toBe("2048"); expect(url.searchParams.has("we")).toBe(false);
    expect(new URL(imageEnlargeUrl(source, 3072)).searchParams.get("w")).toBe("3072");
  });
  it("rejects invalid widths, non-Discord URLs and invalid attachments", () => {
    expect(() => imageEnlargeUrl(source, 200)).toThrow(/512 and 4096/);
    expect(() => imageEnlargeUrl(source, 5000)).toThrow(/512 and 4096/);
    expect(() => imageTransformUrl("https://example.com/a.png", "invert")).toThrow();
    expect(() => validateImageAttachment("text/plain", 100)).toThrow();
    expect(() => validateImageAttachment("image/png", 9 * 1024 * 1024)).toThrow();
    expect(() => validateImageAttachment("image/png", 100)).not.toThrow();
  });
});
