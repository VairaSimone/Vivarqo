import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalStyles } from "./readGlobalStyles";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("font delivery", () => {
  it("does not fetch web fonts from a third-party host at runtime", () => {
    const html = read("index.html");
    const theme = read("src/theme.css");
    const styles = readGlobalStyles();
    expect(html).not.toContain("fonts.googleapis.com");
    expect(html).not.toContain("fonts.gstatic.com");
    expect(theme).toContain("--font-body-family: system-ui");
    expect(theme).toContain("--font-heading-family: system-ui");
    expect(styles).not.toMatch(/font-family:\s*[^;]*(DM Sans|Manrope)/);
  });
});
