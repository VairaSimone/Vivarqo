const DATA_CODEWORDS = [0, 19, 34, 55, 80, 108];
const ECC_CODEWORDS = [0, 7, 10, 15, 20, 26];

function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function divisor(degree: number): number[] {
  const result = Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 2);
  }
  return result;
}

function remainder(data: number[], degree: number): number[] {
  const gen = divisor(degree);
  const result = [...data, ...Array<number>(degree).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = result[i]!;
    // The divisor omits its leading coefficient (1), so each remaining
    // coefficient applies to the next codeword, not the current one.
    for (let j = 0; j < gen.length; j++) result[i + j + 1] ^= gfMultiply(gen[j]!, factor);
  }
  return result.slice(data.length);
}

function appendBits(target: number[], value: number, length: number): void {
  for (let i = length - 1; i >= 0; i--) target.push((value >>> i) & 1);
}

function dataCodewords(bytes: Uint8Array, version: number): number[] {
  const capacity = DATA_CODEWORDS[version]!;
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);
  for (const byte of bytes) appendBits(bits, byte, 8);
  const maxBits = capacity * 8;
  for (let i = 0; i < Math.min(4, maxBits - bits.length); i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const words: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i + j]!;
    words.push(value);
  }
  for (let pad = 0; words.length < capacity; pad++) words.push(pad % 2 === 0 ? 0xec : 0x11);
  return words;
}

function setFunction(matrix: Array<Array<boolean | null>>, x: number, y: number, dark: boolean): void {
  if (y >= 0 && y < matrix.length && x >= 0 && x < matrix.length) matrix[y]![x] = dark;
}

function finder(matrix: Array<Array<boolean | null>>, centerX: number, centerY: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setFunction(matrix, centerX + dx, centerY + dy, distance !== 2 && distance !== 4);
    }
  }
}

function alignment(matrix: Array<Array<boolean | null>>, centerX: number, centerY: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      setFunction(matrix, centerX + dx, centerY + dy, distance === 2 || distance === 0);
    }
  }
}

function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask; // Error correction level L.
  let remainderBits = data << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if (((remainderBits >>> bit) & 1) !== 0) remainderBits ^= 0x537 << (bit - 10);
  }
  return ((data << 10) | remainderBits) ^ 0x5412;
}

function drawFormat(matrix: Array<Array<boolean | null>>, mask: number): void {
  const size = matrix.length;
  const bits = formatBits(mask);
  for (let i = 0; i <= 5; i++) setFunction(matrix, 8, i, ((bits >>> i) & 1) !== 0);
  setFunction(matrix, 8, 7, ((bits >>> 6) & 1) !== 0);
  setFunction(matrix, 8, 8, ((bits >>> 7) & 1) !== 0);
  setFunction(matrix, 7, 8, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i++) setFunction(matrix, 14 - i, 8, ((bits >>> i) & 1) !== 0);
  for (let i = 0; i < 8; i++) setFunction(matrix, size - 1 - i, 8, ((bits >>> i) & 1) !== 0);
  for (let i = 8; i < 15; i++) setFunction(matrix, 8, size - 15 + i, ((bits >>> i) & 1) !== 0);
  setFunction(matrix, 8, size - 8, true);
}

function buildMatrix(data: number[], version: number): boolean[][] {
  const size = 17 + version * 4;
  const matrix: Array<Array<boolean | null>> = Array.from({ length: size }, () => Array<boolean | null>(size).fill(null));
  finder(matrix, 3, 3);
  finder(matrix, size - 4, 3);
  finder(matrix, 3, size - 4);
  // Version 1 has no alignment pattern; versions 2–5 need only the bottom-right one.
  const centers = version === 1 ? [] : [6, 10 + 4 * version];
  for (const y of centers) {
    for (const x of centers) {
      if (matrix[y]?.[x] === null) alignment(matrix, x, y);
    }
  }
  for (let i = 8; i < size - 8; i++) {
    if (matrix[6]![i] === null) setFunction(matrix, i, 6, i % 2 === 0);
    if (matrix[i]![6] === null) setFunction(matrix, 6, i, i % 2 === 0);
  }
  drawFormat(matrix, 0);
  const allBits: number[] = [];
  for (const word of data) appendBits(allBits, word, 8);
  const ecc = remainder(data, ECC_CODEWORDS[version]!);
  for (const word of ecc) appendBits(allBits, word, 8);

  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      for (let offset = 0; offset < 2; offset++) {
        const x = right - offset;
        if (matrix[y]![x] !== null) continue;
        let dark = bitIndex < allBits.length && allBits[bitIndex] === 1;
        bitIndex++;
        if ((x + y) % 2 === 0) dark = !dark;
        matrix[y]![x] = dark;
      }
    }
    upward = !upward;
  }
  drawFormat(matrix, 0);
  return matrix.map((row) => row.map((value) => value === true));
}

export function qrMatrix(value: string): boolean[][] {
  const bytes = new TextEncoder().encode(value);
  const version = [1, 2, 3, 4, 5].find((candidate) => bytes.length <= (DATA_CODEWORDS[candidate]! - 2));
  if (!version) throw new Error("QR_VALUE_TOO_LONG");
  return buildMatrix(dataCodewords(bytes, version), version);
}


export type QrTemplateId =
  | "minimal" | "classic" | "breeder" | "botanical" | "registry"
  | "terracotta" | "aquatic" | "nocturne" | "specimen" | "vintage";
export type QrLabelField = "name" | "identifier" | "species" | "morph" | "sex" | "birthDate";
export type QrLabelVisibility = "internal" | "public";
export interface QrLabelSize { widthMm: number; heightMm: number }
export interface QrPrintMetrics { matrixSize: number; moduleSizeMm: number; symbolSizeMm: number }

export const QR_LABEL_PALETTES = [
  { id: "forest", labelIt: "Verde bosco", labelEn: "Forest green", accent: "#315d50", qr: "#183a34", title: "#203b34", body: "#203b34", muted: "#6c7f75" },
  { id: "terracotta", labelIt: "Terracotta", labelEn: "Terracotta", accent: "#a84f38", qr: "#713322", title: "#713322", body: "#482d27", muted: "#8a6558" },
  { id: "ocean", labelIt: "Oceano", labelEn: "Ocean blue", accent: "#28788a", qr: "#16495b", title: "#16495b", body: "#23434c", muted: "#527985" },
  { id: "graphite", labelIt: "Grafite", labelEn: "Graphite", accent: "#69737d", qr: "#252b34", title: "#252b34", body: "#303943", muted: "#65717b" },
  { id: "plum", labelIt: "Prugna", labelEn: "Plum", accent: "#80577e", qr: "#49304f", title: "#49304f", body: "#493c4b", muted: "#7d6a80" },
] as const;
export type QrLabelPaletteId = typeof QR_LABEL_PALETTES[number]["id"];
export interface QrLabelCustomization {
  palette: QrLabelPaletteId;
  showBrand: boolean;
  showScope: boolean;
  showGuidance: boolean;
  customTitle: string;
  customFooter: string;
}
export const DEFAULT_QR_LABEL_CUSTOMIZATION: QrLabelCustomization = {
  palette: "forest",
  showBrand: true,
  showScope: true,
  showGuidance: true,
  customTitle: "",
  customFooter: "",
};
export const DEFAULT_QR_LABEL_SIZE: QrLabelSize = { widthMm: 70, heightMm: 92 };
export const QR_LABEL_PRESETS = [
  { id: "small", widthMm: 50, heightMm: 66, labelIt: "Piccola · 50 × 66 mm", labelEn: "Small · 50 × 66 mm" },
  { id: "medium", widthMm: 60, heightMm: 79, labelIt: "Media · 60 × 79 mm", labelEn: "Medium · 60 × 79 mm" },
  { id: "standard", widthMm: 70, heightMm: 92, labelIt: "Standard · 70 × 92 mm", labelEn: "Standard · 70 × 92 mm" },
  { id: "large", widthMm: 80, heightMm: 105, labelIt: "Grande · 80 × 105 mm", labelEn: "Large · 80 × 105 mm" },
  { id: "extra-large", widthMm: 90, heightMm: 118, labelIt: "Extra large · 90 × 118 mm", labelEn: "Extra large · 90 × 118 mm" },
];

function normalizedQrLabelSize(size: QrLabelSize): QrLabelSize {
  const valid = [size.widthMm, size.heightMm].every((value) =>
    Number.isFinite(value) && value >= 30 && value <= 120
  );
  if (!valid) throw new Error("INVALID_QR_LABEL_SIZE");
  return {
    widthMm: Math.round(size.widthMm * 10) / 10,
    heightMm: Math.round(size.heightMm * 10) / 10,
  };
}

export interface QrA4Layout { columns: number; rows: number; labelsPerPage: number }
export function getQrA4Layout(size: QrLabelSize): QrA4Layout {
  const normalized = normalizedQrLabelSize(size);
  const marginMm = 10;
  const gapMm = 2;
  const cropPaddingMm = 3;
  const cellWidth = normalized.widthMm + cropPaddingMm * 2;
  const cellHeight = normalized.heightMm + cropPaddingMm * 2;
  const columns = Math.max(1, Math.floor((210 - marginMm * 2 + gapMm) / (cellWidth + gapMm)));
  const rows = Math.max(1, Math.floor((297 - marginMm * 2 + gapMm) / (cellHeight + gapMm)));
  return { columns, rows, labelsPerPage: columns * rows };
}

/** Estimates the physical size of one QR module after the SVG is fitted to the label. */
export function getQrPrintMetrics(value: string, size: QrLabelSize): QrPrintMetrics {
  const normalized = normalizedQrLabelSize(size);
  const matrixSize = qrMatrix(value).length;
  const fitScaleMm = Math.min(normalized.widthMm / 700, normalized.heightMm / 920);
  const moduleSizeMm = 7 * fitScaleMm;
  return { matrixSize, moduleSizeMm, symbolSizeMm: (matrixSize + 8) * moduleSizeMm };
}

/** Builds one physical A4 document containing distinct labels, centred on every sheet. */
export function createQrPrintDocumentHtml(labels: readonly string[], size: QrLabelSize, locale: "it" | "en" = "it"): string {
  const normalized = normalizedQrLabelSize(size);
  if (labels.length < 1 || labels.length > 500) throw new Error("INVALID_QR_PRINT_LABEL_COUNT");
  const layout = getQrA4Layout(normalized);
  const cropPaddingMm = 3;
  const gapMm = 2;
  const cellWidth = normalized.widthMm + cropPaddingMm * 2;
  const cellHeight = normalized.heightMm + cropPaddingMm * 2;
  const sheets: string[] = [];
  for (let offset = 0; offset < labels.length; offset += layout.labelsPerPage) {
    const cells = labels.slice(offset, offset + layout.labelsPerPage).map((svg) => {
      const left = cropPaddingMm;
      const top = cropPaddingMm;
      const right = cellWidth - cropPaddingMm;
      const bottom = cellHeight - cropPaddingMm;
      const rightStart = right + 0.8;
      const bottomStart = bottom + 0.8;
      const cropPath = [
        `M0 ${top}H2.2`, `M${left} 0V2.2`,
        `M${rightStart} ${top}H${cellWidth}`, `M${right} 0V2.2`,
        `M0 ${bottom}H2.2`, `M${left} ${bottomStart}V${cellHeight}`,
        `M${rightStart} ${bottom}H${cellWidth}`, `M${right} ${bottomStart}V${cellHeight}`,
      ].join(" ");
      return `<div class="label-cell">
        <svg class="crop-mark-layer" xmlns="http://www.w3.org/2000/svg" width="${cellWidth}mm" height="${cellHeight}mm" viewBox="0 0 ${cellWidth} ${cellHeight}" aria-hidden="true">
          <path d="${cropPath}" fill="none" stroke="#666" stroke-width="0.2"/>
        </svg>
        <div class="qr-label-svg">${svg}</div>
      </div>`;
    }).join("");
    sheets.push(`<section class="sheet">${cells}</section>`);
  }
  const instructions = locale === "en"
    ? "<strong>Print at actual size (100%).</strong> Disable “Fit to page”, scaling, headers and footers. Use A4 portrait paper. Check the first printed label with a phone before printing the full batch."
    : "<strong>Stampa a dimensioni reali (100%).</strong> Disattiva “Adatta alla pagina”, ridimensionamento, intestazioni e piè di pagina. Usa foglio A4 verticale. Prova la scansione della prima etichetta con il telefono prima di stampare tutto il lotto.";
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${locale === "en" ? "Vivarqo QR labels — A4" : "Etichette QR Vivarqo — A4"}</title>
<style>
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
.print-instructions { max-width: 860px; margin: 18px auto; padding: 12px 16px; font: 14px/1.5 Arial,sans-serif; color: #24352f; background: #f0f3ef; border: 1px solid #d5ded8; border-radius: 8px; }
.sheet { width: 210mm; height: 297mm; padding: 10mm; margin: 0 auto; display: grid;
  grid-template-columns: repeat(${layout.columns}, ${cellWidth}mm);
  grid-template-rows: repeat(${layout.rows}, ${cellHeight}mm);
  gap: ${gapMm}mm; justify-content: center; align-content: center;
  break-after: page; page-break-after: always; overflow: hidden; }
.sheet:last-child { break-after: auto; page-break-after: auto; }
.label-cell { width: ${cellWidth}mm; height: ${cellHeight}mm; position: relative; }
.crop-mark-layer { position: absolute; inset: 0; display: block; pointer-events: none; }
.qr-label-svg { position: absolute; left: ${cropPaddingMm}mm; top: ${cropPaddingMm}mm; width: ${normalized.widthMm}mm; height: ${normalized.heightMm}mm; }
.qr-label-svg svg { display: block; width: 100%; height: 100%; }
@media screen { body { min-height: 100vh; padding: 1px 0 24px; background: #e8e8e8; } .sheet { background: #fff; margin: 12px auto; box-shadow: 0 1px 8px #0002; } }
@media print { html,body { width:210mm; height:auto; } .print-instructions { display:none !important; } .sheet { margin:0; box-shadow:none; } * { -webkit-print-color-adjust:exact; print-color-adjust:exact; } }
</style>
</head>
<body><div class="print-instructions">${instructions}</div>${sheets.join("\n")}</body>
</html>`;
}

export function printQrTemplateA4(svg: string | readonly string[], size: QrLabelSize, copies = 1, locale: "it" | "en" = "it"): void {
  const labels = Array.isArray(svg)
    ? [...svg]
    : Array.from({ length: Number.isFinite(copies) ? Math.min(48, Math.max(1, Math.round(copies))) : 1 }, () => svg as string);
  const html = createQrPrintDocumentHtml(labels, size, locale);
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("QR_PRINT_WINDOW_BLOCKED");
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  window.setTimeout(() => { popup.focus(); popup.print(); }, 250);
}

export interface QrLabelDetails {
  name?: string | null;
  identifier?: string | null;
  species?: string | null;
  morph?: string | null;
  sex?: string | null;
  birthDate?: string | null;
}
const XML_LABELS: Record<QrLabelField, { it: string; en: string }> = {
  name: { it: "Nome", en: "Name" },
  identifier: { it: "Codice", en: "ID" },
  species: { it: "Specie", en: "Species" },
  morph: { it: "Morph", en: "Morph" },
  sex: { it: "Sesso", en: "Sex" },
  birthDate: { it: "Nascita", en: "Born" },
};
function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[character] ?? character);
}
function fitLabel(value: string, maxLength = 28): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return clean.length > maxLength ? clean.slice(0, maxLength - 1) + "…" : clean;
}
function qrLabelEntries(details: QrLabelDetails, fields: readonly QrLabelField[], locale: "it" | "en") {
  return fields.map((field) => {
    const raw = details[field];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) return null;
    return { label: XML_LABELS[field][locale], value: fitLabel(value) };
  }).filter((entry): entry is { label: string; value: string } => Boolean(entry));
}
function qrDataPath(matrix: boolean[][], quiet: number, scale: number): string {
  const parts: string[] = [];
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) parts.push(`M${(x + quiet) * scale} ${(y + quiet) * scale}h${scale}v${scale}h-${scale}z`);
  }));
  return parts.join("");
}

/** Creates a print-ready vector label. The QR matrix is not decorated or
 * covered, and the four-module quiet zone remains clear on every template. */
export function renderQrTemplateSvg(
  value: string,
  templateId: QrTemplateId = "minimal",
  details: QrLabelDetails = {},
  fields: readonly QrLabelField[] = [],
  locale: "it" | "en" = "it",
  size: QrLabelSize = DEFAULT_QR_LABEL_SIZE,
  visibility: QrLabelVisibility = "internal",
  customization: QrLabelCustomization = DEFAULT_QR_LABEL_CUSTOMIZATION,
): string {
  const labelSize = normalizedQrLabelSize(size);
  const palette = QR_LABEL_PALETTES.find((item) => item.id === customization.palette) ?? QR_LABEL_PALETTES[0]!;
  const customTitle = fitLabel(customization.customTitle, 32);
  const customFooter = fitLabel(customization.customFooter, 48);
  const matrix = qrMatrix(value);
  const quiet = 4;
  const scale = 7;
  const qrWidth = (matrix.length + quiet * 2) * scale;
  const qrX = (700 - qrWidth) / 2;
  const qrY = 370;
  const entries = qrLabelEntries(details, fields.filter((field) => field !== "name" || Boolean(customTitle)), locale);
  const darkBackground = templateId === "breeder" || templateId === "nocturne";
  const brandColor = darkBackground ? "#e5eee7" : palette.accent;
  const brand = customization.showBrand
    ? `<text x="350" y="875" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="24" letter-spacing="1.5" fill="${brandColor}">By Vivarqo.it</text>`
    : "";
  const qrPanel = (round = 22) =>
    `<rect x="${qrX - 24}" y="${qrY - 24}" width="${qrWidth + 48}" height="${qrWidth + 48}" rx="${round}" fill="#fff"/>` +
    `<path d="${qrDataPath(matrix, quiet, scale)}" transform="translate(${qrX} ${qrY})" fill="${palette.qr}" shape-rendering="crispEdges"/>`;
  const heading = (color: string, eyebrow: string) =>
    `<text x="350" y="76" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="20" font-weight="700" letter-spacing="4" fill="${color}">${eyebrow}</text>`;
  const title = customTitle || (fields.includes("name") && details.name ? fitLabel(details.name, 32) : (locale === "it" ? "Scheda animale" : "Animal profile"));
  const titleMarkup = `<text x="350" y="126" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="34" font-weight="700" fill="${palette.title}">${escapeXml(title)}</text>`;
  const accentDivider = `<rect x="310" y="145" width="80" height="5" rx="2.5" fill="${palette.accent}"/>`;
  const infoMarkup = entries.map((entry, index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = column === 0 ? 72 : 365;
    const y = 172 + row * 54;
    return `<g><text x="${x}" y="${y}" font-family="Arial,Helvetica,sans-serif" font-size="13" font-weight="700" letter-spacing="1.2" fill="${palette.muted}">${escapeXml(entry.label.toUpperCase())}</text><text x="${x}" y="${y + 23}" font-family="Arial,Helvetica,sans-serif" font-size="20" font-weight="600" fill="${palette.body}">${escapeXml(entry.value)}</text></g>`;
  }).join("");
  let artwork = "";
  switch (templateId) {
    case "classic":
      artwork = `<rect width="700" height="920" rx="26" fill="#faf8f1"/><rect x="28" y="28" width="644" height="864" rx="20" fill="none" stroke="${palette.accent}" stroke-width="3"/><rect x="28" y="28" width="644" height="12" rx="6" fill="${palette.accent}"/>${heading(palette.accent,"VIVARQO  /  ANIMAL LABEL")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel()}`;
      break;
    case "breeder":
      artwork = `<rect width="700" height="920" rx="30" fill="#183a34"/><path d="M0 0H700V150Q350 220 0 150Z" fill="#254f45"/><circle cx="630" cy="85" r="44" fill="${palette.accent}" opacity=".92"/>${heading("#e5eee7","BREEDER SERIES")}${titleMarkup.replace(`fill="${palette.title}"`,'fill="#fff"')}${infoMarkup.replaceAll(`fill="${palette.muted}"`,'fill="#bfd1c7"').replaceAll(`fill="${palette.body}"`,'fill="#fff"')}${accentDivider}${qrPanel(16)}`;
      break;
    case "botanical":
      artwork = `<rect width="700" height="920" rx="34" fill="#f1f0e5"/><path d="M0 0H700V16H0Z" fill="${palette.accent}"/><circle cx="70" cy="92" r="24" fill="#d5ddc8"/><circle cx="632" cy="220" r="35" fill="#e7c4a9"/><path d="M42 700C115 650 134 770 66 805M658 650C590 700 580 790 646 820" fill="none" stroke="${palette.accent}" stroke-width="5" stroke-linecap="round"/>${heading(palette.accent,"FIELD NOTES  •  VIVARQO")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(30)}`;
      break;
    case "registry":
      artwork = `<rect width="700" height="920" fill="#fff"/><rect x="24" y="24" width="652" height="872" fill="none" stroke="${palette.accent}" stroke-width="4"/><path d="M24 152H676M24 760H676" stroke="${palette.accent}" stroke-width="3"/><path d="M48 42H652M48 878H652" stroke="#a5aca8" stroke-width="1"/>${heading(palette.accent,"ANIMAL REGISTRY / VIVARQO")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(0)}`;
      break;
    case "terracotta":
      artwork = `<rect width="700" height="920" rx="34" fill="#fbf0e8"/><path d="M0 0H700V190Q350 105 0 190Z" fill="#ead0c0"/><path d="M42 42H658V878H42Z" fill="none" stroke="${palette.accent}" stroke-width="3"/><circle cx="350" cy="72" r="12" fill="${palette.accent}"/>${heading(palette.accent,"TERRA / VIVARQO")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(28)}`;
      break;
    case "aquatic":
      artwork = `<rect width="700" height="920" rx="30" fill="#eaf5f6"/><path d="M0 0H700V145C560 190 420 110 280 150S80 184 0 146Z" fill="#c7e5e8"/><path d="M28 34H672V886H28Z" fill="none" stroke="${palette.accent}" stroke-width="3"/><path d="M58 800C130 766 190 834 262 800S394 766 466 800S598 834 642 800" fill="none" stroke="${palette.accent}" stroke-width="5" stroke-linecap="round"/>${heading(palette.accent,"AQUATIC COLLECTION")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(30)}`;
      break;
    case "nocturne":
      artwork = `<rect width="700" height="920" rx="28" fill="#202a30"/><rect x="28" y="28" width="644" height="864" rx="18" fill="none" stroke="${palette.accent}" stroke-width="3"/><path d="M48 160H652M48 744H652" stroke="${palette.accent}" stroke-width="2"/><circle cx="350" cy="72" r="7" fill="${palette.accent}"/>${heading("#e8d9b8","NOCTURNE / EDITION")}${titleMarkup.replace(`fill="${palette.title}"`,'fill="#f7f3e8"')}${infoMarkup.replaceAll(`fill="${palette.muted}"`,'fill="#d0c7b5"').replaceAll(`fill="${palette.body}"`,'fill="#fff"')}${qrPanel(12)}`;
      break;
    case "specimen":
      artwork = `<rect width="700" height="920" fill="#f8faf8"/><path d="M24 24H676V896H24Z" fill="none" stroke="${palette.accent}" stroke-width="2"/><path d="M24 180H676M24 732H676" stroke="#c6d1cc" stroke-width="2" stroke-dasharray="6 6"/><path d="M50 54H650M50 866H650" stroke="${palette.accent}" stroke-width="1"/>${heading(palette.accent,"SPECIMEN / DATA CARD")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(4)}`;
      break;
    case "vintage":
      artwork = `<rect width="700" height="920" rx="12" fill="#f3e8d3"/><rect x="30" y="30" width="640" height="860" rx="8" fill="none" stroke="${palette.accent}" stroke-width="3"/><rect x="42" y="42" width="616" height="836" rx="4" fill="none" stroke="#c9b18a" stroke-width="1.5"/><path d="M310 68L350 48L390 68L350 88Z" fill="${palette.accent}"/>${heading(palette.accent,"FIELD ARCHIVE  •  VIVARQO")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(0)}`;
      break;
    default:
      artwork = `<rect width="700" height="920" fill="#fff"/><rect x="24" y="24" width="652" height="872" rx="18" fill="none" stroke="${palette.accent}" stroke-width="2"/><rect x="24" y="24" width="652" height="8" rx="4" fill="${palette.accent}"/>${heading(palette.accent,"ANIMAL QR")}${titleMarkup}${accentDivider}${infoMarkup}${qrPanel(12)}`;
      break;
  }
  const scope = visibility === "public"
    ? (locale === "it" ? "SCHEDA PUBBLICA" : "PUBLIC PROFILE")
    : (locale === "it" ? "ACCESSO CON ACCOUNT VIVARQO" : "VIVARQO ACCOUNT REQUIRED");
  const defaultGuidance = visibility === "public"
    ? (locale === "it" ? "Scansiona per aprire la scheda pubblica" : "Scan to open the public profile")
    : (locale === "it" ? "Scansiona e accedi a Vivarqo per consultare la scheda" : "Scan and sign in to Vivarqo to view the profile");
  const guidance = customFooter || defaultGuidance;
  const accessibility = [customization.showScope ? scope : "", customization.showGuidance ? guidance : ""].filter(Boolean).join(". ");
  const footerColor = darkBackground ? "#e5eee7" : palette.muted;
  const footer = `<g font-family="Arial,Helvetica,sans-serif" fill="${footerColor}">${customization.showScope ? `<text x="350" y="792" text-anchor="middle" font-size="18" font-weight="700" letter-spacing="1.5">${escapeXml(scope)}</text>` : ""}${customization.showGuidance ? `<text x="350" y="828" text-anchor="middle" font-size="17">${escapeXml(guidance)}</text>` : ""}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${labelSize.widthMm}mm" height="${labelSize.heightMm}mm" viewBox="0 0 700 920" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeXml(accessibility || title)}"><title>${escapeXml(title)}${customization.showBrand ? " — By Vivarqo.it" : ""}</title>${artwork}${footer}${brand}</svg>`;
}

export function downloadQrTemplateSvg(
  value: string,
  filename: string,
  templateId: QrTemplateId,
  details: QrLabelDetails,
  fields: readonly QrLabelField[],
  locale: "it" | "en",
  size: QrLabelSize = DEFAULT_QR_LABEL_SIZE,
  visibility: QrLabelVisibility = "internal",
  customization: QrLabelCustomization = DEFAULT_QR_LABEL_CUSTOMIZATION,
): void {
  const svg = renderQrTemplateSvg(value, templateId, details, fields, locale, size, visibility, customization);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.toLowerCase().endsWith(".svg") ? filename : filename + ".svg";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadQrSvg(value: string, filename = "vivarqo-qr.svg"): void {
  downloadQrTemplateSvg(value, filename, "minimal", {}, [], "it");
}

