import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { qrMatrix } from "./qr";

describe("local QR encoder", () => {
  it("creates valid-sized matrices for QR versions 1 through 5", () => {
    expect(qrMatrix("A")).toHaveLength(21);
    expect(qrMatrix("A".repeat(18))).toHaveLength(25);
    expect(qrMatrix("A".repeat(33))).toHaveLength(29);
    expect(qrMatrix("A".repeat(54))).toHaveLength(33);
    expect(qrMatrix("A".repeat(79))).toHaveLength(37);
  });

  it("returns a square boolean matrix for an animal public URL", () => {
    const matrix = qrMatrix("https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv");
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);
    expect(matrix.flat().every((cell) => typeof cell === "boolean")).toBe(true);
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[0]?.[6]).toBe(true);
  });

  it("encodes an internal animal QR route within supported capacity", () => {
    const value = "https://vivarqo.it/animals/qr/" + "A".repeat(32);
    const matrix = qrMatrix(value);
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix.length).toBeLessThanOrEqual(37);
    expect(matrix.every((row) => row.length === matrix.length)).toBe(true);
  });

  it("matches standards-compliant QR matrices for public and internal animal links", () => {
    const fixtures = [
      {
        value: "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv",
        sha256: "8978a6ff30a78f4961439e7c702615ade438ccbb95c9df5a228f4529d401d63a"
      },
      {
        value: "https://vivarqo.it/animals/qr/" + "A".repeat(32),
        sha256: "f9df64d9af56f6eedf10b6aeedbd16283b94281fd8cddf62a8c9ef99e9d1158e"
      }
    ];

    for (const fixture of fixtures) {
      const matrix = qrMatrix(fixture.value);
      const encoded = matrix.map((row) => row.map((dark) => dark ? "1" : "0").join("")).join("\n");
      expect(createHash("sha256").update(encoded).digest("hex")).toBe(fixture.sha256);
    }
  });

  it("rejects values longer than the supported QR versions", () => {
    expect(() => qrMatrix("A".repeat(107))).toThrow("QR_VALUE_TOO_LONG");
  });
});
