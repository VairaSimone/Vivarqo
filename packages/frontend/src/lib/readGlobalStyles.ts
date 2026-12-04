import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Reconstructs global CSS in Vite import order for source-contract tests. */
export function readGlobalStyles(): string {
  const entry = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
  const imports = [...entry.matchAll(/^\s*@import\s+["'](.+?)["'];\s*$/gm)].map((match) => match[1]!);
  if (!imports.length) return entry;
  return imports.map((path) => readFileSync(resolve(process.cwd(), "src", path), "utf8")).join("\n");
}
