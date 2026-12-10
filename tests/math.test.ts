import { describe, expect, it } from "vitest";
import { evaluateMathExpression } from "../src/utils/math.js";

describe("evaluateMathExpression", () => {
  it("respects operator precedence and parentheses", () => {
    expect(evaluateMathExpression("(12 + 8) * 3 / 2")).toBe(30);
  });
  it("supports exponents and unary signs", () => {
    expect(evaluateMathExpression("-2^2")).toBe(-4);
    expect(evaluateMathExpression("2^3^2")).toBe(512);
  });
  it("rejects division by zero", () => {
    expect(() => evaluateMathExpression("4 / 0")).toThrow(/zero/);
  });
  it("rejects code and unsupported syntax", () => {
    expect(() => evaluateMathExpression("process.exit()")).toThrow();
  });
});

