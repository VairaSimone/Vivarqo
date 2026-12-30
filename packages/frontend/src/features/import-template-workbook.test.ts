import { describe, expect, it } from "vitest";
import { createImportTemplateWorkbook } from "./import-template-workbook";

async function readStoredZipEntries(blob: Blob): Promise<Map<string, string>> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressedSize;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    entries.set(name, decoder.decode(bytes.subarray(dataStart, dataEnd)));
    offset = dataEnd;
  }
  return entries;
}
describe("Vivarqo Excel import template", () => {
  it("creates a valid XLSX ZIP package with all starter worksheets", async () => {
    const workbook = createImportTemplateWorkbook();
    const entries = await readStoredZipEntries(workbook);
    const document = entries.get("xl/workbook.xml") ?? "";
    expect(workbook.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(entries.get("xl/workbook.xml")).toContain("<bookViews><workbookView/></bookViews>");
    expect(entries.has("[Content_Types].xml")).toBe(true);
    expect(entries.has("_rels/.rels")).toBe(true);
    expect(entries.has("xl/_rels/workbook.xml.rels")).toBe(true);
    expect(entries.has("xl/styles.xml")).toBe(true);
    for (const name of ["Animali", "Pesate", "Mute", "Alimentazioni", "Note", "Finanze", "Inventario", "Cicli riproduttivi"]) {
      expect(document).toContain(`name="${name}"`);
    }
    expect([...entries.keys()].filter((path) => path.startsWith("xl/worksheets/sheet"))).toHaveLength(8);
  });
  it("uses recognised Italian headers and contains no demo records", async () => {
    const entries = await readStoredZipEntries(createImportTemplateWorkbook());
    const animals = entries.get("xl/worksheets/sheet1.xml") ?? "";
    const weights = entries.get("xl/worksheets/sheet2.xml") ?? "";
    const finance = entries.get("xl/worksheets/sheet6.xml") ?? "";
    expect(animals).toContain("Nome");
    expect(animals).toContain("Specie");
    expect(animals).toContain("Categoria");
    expect(weights).toContain("Identificativo animale");
    expect(weights).toContain("Data pesata");
    expect(finance).toContain("Importo EUR");
    expect(animals).toContain('<col min="1" max="16" width="22" style="1" customWidth="1"/>');
    expect(animals.match(/<row\b/g)).toHaveLength(1);
    expect(weights.match(/<row\b/g)).toHaveLength(1);
  });
});
