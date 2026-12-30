import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { getQrA4Layout, qrMatrix, renderQrTemplateSvg } from "./qr";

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
        sha256: "1e14ed5f7ea38ad30d39d0836cc13d7f7d5c84502abe95d446757c5ac726a5fe"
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

  it("renders a branded minimal print label and keeps the QR quiet zone", () => {
    const svg = renderQrTemplateSvg("https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv");
    expect(svg).toContain("By Vivarqo.it");
    expect(svg).toContain('width="70mm" height="92mm"');
    expect(svg).toContain("shape-rendering=\"crispEdges\"");
    expect(svg).toContain("M");
  });

  it("prints only selected label fields and escapes user-entered values", () => {
    const svg = renderQrTemplateSvg(
      "https://vivarqo.it/animals/qr/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "breeder",
      { name: "Boa <A>", species: "Boa constrictor", morph: "Anery", identifier: "B-001", sex: "Male" },
      ["name", "species", "identifier"],
      "it",
    );
    expect(svg).toContain("Boa &lt;A&gt;");
    expect(svg).toContain("Boa constrictor");
    expect(svg).toContain("B-001");
    expect(svg).not.toContain("Anery");
    expect(svg).not.toContain("Male");
  });

  it("supports distinct premium print layouts", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const classic = renderQrTemplateSvg(value, "classic");
    const botanical = renderQrTemplateSvg(value, "botanical");
    const registry = renderQrTemplateSvg(value, "registry");
    expect(classic).not.toBe(botanical);
    expect(botanical).not.toBe(registry);
    expect(registry).toContain("ANIMAL REGISTRY");
  });

  it("does not expose fields hidden from a public QR label", () => {
    const svg = renderQrTemplateSvg(
      "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv",
      "classic",
      { name: "Private specimen name", species: "Boa constrictor" },
      ["species"],
      "it",
    );
    expect(svg).toContain("Boa constrictor");
    expect(svg).not.toContain("Private specimen name");
  });
});


describe("QR print sizing", () => {
  it("supports configurable physical label dimensions without changing the vector viewBox", () => {
    const svg = renderQrTemplateSvg(
      "https://vivarqo.it/animals/qr/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "classic",
      {},
      [],
      "it",
      { widthMm: 50, heightMm: 50 },
    );
    expect(svg).toContain('width="50mm" height="50mm"');
    expect(svg).toContain('viewBox="0 0 700 920"');
    expect(svg).toContain("By Vivarqo.it");
  });

  it("calculates a multi-label A4 layout for common physical sizes", () => {
    expect(getQrA4Layout({ widthMm: 70, heightMm: 92 })).toMatchObject({
      columns: 2, rows: 2, labelsPerPage: 4,
    });
    expect(getQrA4Layout({ widthMm: 50, heightMm: 50 }).labelsPerPage).toBe(12);
    expect(() => getQrA4Layout({ widthMm: 20, heightMm: 50 })).toThrow("INVALID_QR_LABEL_SIZE");
    expect(() => getQrA4Layout({ widthMm: 121, heightMm: 50 })).toThrow("INVALID_QR_LABEL_SIZE");
  });
});
