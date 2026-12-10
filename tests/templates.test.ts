import { describe, expect, it } from "vitest";
import { MAX_TEMPLATE_CONTENT_LENGTH, normalizeTemplateName, validateTemplateContent } from "../src/utils/templates.js";

describe("template validation", () => {
  it("trims and normalizes template names", () => {
    expect(normalizeTemplateName("  Welcome   Message ")).toBe("Welcome Message");
    expect(normalizeTemplateName("VIP_01")).toBe("VIP_01");
  });
  it("rejects invalid or overlong names", () => {
    expect(() => normalizeTemplateName("")).toThrow(/cannot be empty/);
    expect(() => normalizeTemplateName("@everyone")).toThrow(/Use letters/);
    expect(() => normalizeTemplateName("x".repeat(33))).toThrow(/32 characters/);
  });
  it("validates content and enforces Discord message size", () => {
    expect(validateTemplateContent("  Hello there  ")).toBe("Hello there");
    expect(() => validateTemplateContent("  ")).toThrow(/cannot be empty/);
    expect(() => validateTemplateContent("x".repeat(MAX_TEMPLATE_CONTENT_LENGTH + 1))).toThrow(/1,800/);
  });
});
