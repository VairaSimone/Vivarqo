import { createHash } from "node:crypto";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import {
  createQrExpoPrintDocumentHtml,
  createQrPrintDocumentHtml,
  getDefaultQrLabelCustomization,
  getQrA4Layout,
  getQrPrintMetrics,
  isAllowedExpoPhotoUrl,
  isPublicExpoQrValue,
  qrMatrix,
  renderQrCodeSvg,
  renderQrTemplateSvg,
} from "./qr";

function decodeMatrix(value: string): string | null {
  const matrix = qrMatrix(value);
  const quiet = 4;
  const scale = 8;
  const side = (matrix.length + quiet * 2) * scale;
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const row = Math.floor(y / scale) - quiet;
      const column = Math.floor(x / scale) - quiet;
      const dark = row >= 0 && column >= 0 && row < matrix.length && column < matrix.length ? matrix[row]![column]! : false;
      const offset = (y * side + x) * 4;
      const channel = dark ? 0 : 255;
      rgba[offset] = channel; rgba[offset + 1] = channel; rgba[offset + 2] = channel; rgba[offset + 3] = 255;
    }
  }
  return jsQR(rgba, side, side, { inversionAttempts: "dontInvert" })?.data ?? null;
}

describe("local QR encoder", () => {
  it("is independently decodable for versions 1 through 5 and realistic URL payloads", () => {
    const fixtures = [
      "A".repeat(17), "A".repeat(32), "A".repeat(53), "A".repeat(78), "A".repeat(106),
      "https://vivarqo.it/animals/qr/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv",
      "https://vivarqo.it/?q=a%26b%3Dc%2F%E2%9C%93",
    ];
    for (const value of fixtures) expect(decodeMatrix(value), value).toBe(value);
  });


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
    expect(svg).toContain("ACCESSO CON ACCOUNT VIVARQO");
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
    const ids = ["classic", "breeder", "botanical", "registry", "terracotta", "aquatic", "nocturne", "specimen", "vintage", "expo"] as const;
    const layouts = ids.map((id) => renderQrTemplateSvg(value, id));
    expect(new Set(layouts).size).toBe(ids.length);
    expect(layouts[4]).toContain("TERRA");
    expect(layouts[5]).toContain("AQUATIC COLLECTION");
    expect(layouts[5]).not.toContain("M58 800C");
    expect(layouts[6]).toContain("NOCTURNE / EDITION");
    expect(layouts[7]).toContain("SPECIMEN / DATA CARD");
    expect(layouts[8]).toContain("FIELD ARCHIVE");
    expect(layouts[9]).toContain("FAIR DISPLAY");
  });

  it("renders a public exhibition flyer with selected public details, photo and an independent QR code", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const photoUrl = "https://vivarqo.it/api/v1/public/animals/0123456789abcdefghijklmnopqrstuv/photo";
    expect(isPublicExpoQrValue(value)).toBe(true);
    expect(isPublicExpoQrValue("https://vivarqo.it/animals/qr/" + "A".repeat(32))).toBe(false);
    expect(isPublicExpoQrValue("javascript://vivarqo.it/public/animals/" + "A".repeat(32))).toBe(false);
    expect(isPublicExpoQrValue("https://user:pass@vivarqo.it/public/animals/" + "A".repeat(32))).toBe(false);
    expect(isAllowedExpoPhotoUrl(value, photoUrl, ["photo"])).toBe(true);
    expect(isAllowedExpoPhotoUrl(value, photoUrl, ["name"])).toBe(false);
    expect(isAllowedExpoPhotoUrl(value, "https://other.example/photo.jpg", ["photo"])).toBe(false);

    const qrSvg = renderQrCodeSvg(value);
    expect(qrSvg).toContain('shape-rendering="crispEdges"');
    expect(qrSvg).toMatch(new RegExp('viewBox="0 0 [0-9]+ [0-9]+"'));

    const html = createQrExpoPrintDocumentHtml([{
      value,
      details: {
        name: "Boa <Expo>",
        identifier: "PRIVATE-ID-001",
        species: "Boa constrictor",
        morph: "Hypo",
        sex: "Female",
        birthDate: "2021",
      },
      visibleFields: ["name", "species", "morph", "sex", "birthDate", "photo"],
      publicDescription: "Una descrizione <sicura> per la fiera.",
      photoUrl,
    }], "A3", "it");

    expect(html).toContain("@page { size: A3 portrait");
    expect(html).toContain("width: 297mm");
    expect(html).toContain("height: 420mm");
    expect(html).toContain("Boa &lt;Expo&gt;");
    expect(html).toContain("Una descrizione &lt;sicura&gt; per la fiera.");
    expect(html).toContain(photoUrl);
    expect(html).not.toContain("PRIVATE-ID-001");
    expect(html).not.toContain("SCANSIONA PER SAPERNE DI PIÙ");
    expect(html).not.toContain("Apri la scheda pubblica");
    expect(html).not.toContain("By Vivarqo.it");
    expect(html).toContain('class="qr-code"');
    expect(html).toContain("<svg");
  });

  it("does not print private photo URLs or internal QR links on an Expo flyer", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const privatePhoto = "https://vivarqo.it/api/v1/animals/00000000-0000-4000-8000-000000000001/photo";
    const html = createQrExpoPrintDocumentHtml([{
      value,
      details: { name: "Specimen", species: "Python regius" },
      visibleFields: ["name", "species", "photo"],
      photoUrl: privatePhoto,
    }], "A4", "en");
    expect(html).not.toContain(privatePhoto);
    expect(html).toContain("PHOTO NOT AVAILABLE");

    const absentPhoto = createQrExpoPrintDocumentHtml([{
      value,
      details: { name: "Specimen", species: "Python regius" },
      visibleFields: ["name", "species", "photo"],
      photoAvailable: false,
      photoUrl: "https://vivarqo.it/api/v1/public/animals/0123456789abcdefghijklmnopqrstuv/photo",
    }], "A4", "en");
    expect(absentPhoto).not.toContain("/api/v1/public/animals/");
    expect(absentPhoto).toContain("PHOTO NOT AVAILABLE");

    expect(() => createQrExpoPrintDocumentHtml([{
      value: "https://vivarqo.it/animals/qr/" + "A".repeat(32),
      details: { name: "Private animal" },
      visibleFields: ["name"],
    }])).toThrow("QR_EXPO_REQUIRES_PUBLIC_LINK");
    expect(() => createQrExpoPrintDocumentHtml([])).toThrow("INVALID_QR_EXPO_FLYER_COUNT");
  });

  it("customizes palette, title, footer and optional label elements without changing the QR payload", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const svg = renderQrTemplateSvg(
      value,
      "terracotta",
      { name: "Boa constrictor", species: "Boa constrictor", morph: "Hypo" },
      ["name", "species", "morph"],
      "it",
      undefined,
      "public",
      {
        palette: "terracotta",
        showBrand: false,
        showScope: false,
        showGuidance: true,
        customTitle: "Linea <Terra>",
        customFooter: "Visite: <solo> su appuntamento",
      },
    );
    expect(svg).toContain("Linea &lt;Terra&gt;");
    expect(svg).toContain("Visite: &lt;solo&gt; su appuntamento");
    expect(svg).toContain('fill="#713322"');
    expect(svg).not.toContain("By Vivarqo.it");
    expect(svg).not.toContain("SCHEDA PUBBLICA");
    expect(svg).not.toContain("Private");
    expect(svg).toContain("Boa constrictor");
  });

  it("keeps sign-in guidance only on internal QR labels", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const publicSvg = renderQrTemplateSvg(
      value, "classic", {}, [], "it", undefined, "public",
    );
    const internalSvg = renderQrTemplateSvg(
      value, "classic", {}, [], "it", undefined, "internal",
      getDefaultQrLabelCustomization("internal"),
    );
    expect(publicSvg).not.toContain("SCHEDA PUBBLICA");
    expect(publicSvg).not.toContain("Scansiona per aprire la scheda pubblica");
    expect(publicSvg).not.toContain("ANIMAL LABEL");
    expect(publicSvg).not.toContain("ACCESSO CON ACCOUNT VIVARQO");
    expect(publicSvg).not.toContain("By Vivarqo.it");
    expect(publicSvg).toContain('font-size="40"');
    expect(publicSvg).toMatch(/transform="translate\([^)]+ 460\)"/);
    const publicSvgWithFooter = renderQrTemplateSvg(
      value, "classic", {}, [], "it", undefined, "public",
      { ...getDefaultQrLabelCustomization("public"), showGuidance: true },
    );
    expect(publicSvgWithFooter).toMatch(/transform="translate\([^)]+ 420\)"/);
    expect(internalSvg).toContain("ACCESSO CON ACCOUNT VIVARQO");
    expect(internalSvg).toContain("Scansiona e accedi a Vivarqo per consultare la scheda");
  });

  it("applies the animal-first public layout to every QR template", () => {
    const value = "https://vivarqo.it/public/animals/0123456789abcdefghijklmnopqrstuv";
    const templateIds = [
      "minimal", "classic", "breeder", "botanical", "registry", "terracotta",
      "aquatic", "nocturne", "specimen", "vintage", "expo",
    ] as const;
    const details = { name: "Boa Aurora", species: "Boa constrictor", morph: "Hypo" };
    const fields = ["name", "species", "morph"] as const;
    const customization = getDefaultQrLabelCustomization("public");

    for (const templateId of templateIds) {
      const svg = renderQrTemplateSvg(
        value, templateId, details, fields, "it", undefined, "public", customization,
      );
      expect(svg, templateId).toContain("Boa Aurora");
      expect(svg, templateId).toContain("Boa constrictor");
      expect(svg, templateId).not.toContain("ACCESSO CON ACCOUNT VIVARQO");
      expect(svg, templateId).not.toContain("Scansiona e accedi a Vivarqo");
      expect(svg, templateId).not.toContain("SCHEDA PUBBLICA");
      expect(svg, templateId).not.toContain("Scansiona per aprire la scheda pubblica");
      expect(svg, templateId).not.toContain("By Vivarqo.it");
      expect(svg, templateId).not.toContain("BREEDER SERIES");
      expect(svg, templateId).not.toContain("FIELD NOTES");
      expect(svg, templateId).not.toContain("ANIMAL REGISTRY");
      expect(svg, templateId).not.toContain("AQUATIC COLLECTION");
      expect(svg, templateId).not.toContain("NOCTURNE / EDITION");
      expect(svg, templateId).not.toContain("SPECIMEN / DATA CARD");
      expect(svg, templateId).not.toContain("FIELD ARCHIVE");
      expect(svg, templateId).not.toContain("FAIR DISPLAY");
    }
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

  it("estimates printed QR module size so the UI can warn about tiny labels", () => {
    expect(getQrPrintMetrics("A", { widthMm: 70, heightMm: 92 }).moduleSizeMm).toBeCloseTo(0.7);
    expect(getQrPrintMetrics("A", { widthMm: 30, heightMm: 30 }).moduleSizeMm).toBeCloseTo(0.22826, 4);
  });

  it("centres A4 sheets, uses vector crop marks and gives exact-size print instructions", () => {
    const html = createQrPrintDocumentHtml([
      renderQrTemplateSvg("https://vivarqo.it/animals/qr/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "minimal", { name: "Alpha" }, ["name"]),
      renderQrTemplateSvg("https://vivarqo.it/animals/qr/BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", "minimal", { name: "Beta" }, ["name"]),
    ], { widthMm: 70, heightMm: 92 }, "it");
    expect(html).toContain("justify-content: center; align-content: center");
    expect(html).toContain('class="crop-mark-layer"');
    expect(html).toContain("Stampa a dimensioni reali (100%)");
    expect(html).toContain("Alpha"); expect(html).toContain("Beta");
    expect(html).not.toContain("linear-gradient");
    expect(() => createQrPrintDocumentHtml([], { widthMm: 70, heightMm: 92 })).toThrow("INVALID_QR_PRINT_LABEL_COUNT");
  });
});
