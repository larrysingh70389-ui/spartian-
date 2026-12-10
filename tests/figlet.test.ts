import { describe, expect, it } from "vitest";
import { renderFiglet } from "../src/utils/figlet.js";

describe("renderFiglet", () => {
  it("renders block ASCII text", () => {
    const rows = renderFiglet("A").split("\n");
    expect(rows).toHaveLength(7);
    expect(rows[1]).toContain("#   #");
  });
  it("rejects empty, long, and unsupported input", () => {
    expect(() => renderFiglet(" ")).toThrow();
    expect(() => renderFiglet("ABCDEFGHIJKLMNOPQRS")).toThrow();
    expect(() => renderFiglet("<script>")).toThrow();
  });
});
