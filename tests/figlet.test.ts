import { describe, expect, it } from "vitest";
import { renderFiglet } from "../src/utils/figlet.js";

describe("renderFiglet", () => {
  it("renders block ASCII text", () => {
    expect(renderFiglet("A").split("\n")).toHaveLength(7);
    expect(renderFiglet("A")[1]).toContain("#   #");
  });
  it("rejects empty, long, and unsupported input", () => {
    expect(() => renderFiglet(" ")).toThrow();
    expect(() => renderFiglet("ABCDEFGHIJKLMNOPQRS")).toThrow();
    expect(() => renderFiglet("<script>")).toThrow();
  });
});
