import { describe, expect, it } from "vitest";
import {
  getSnakeBeeCell,
  normalizeSnakeBeeText,
  snakeBeeRequiredSheets,
  snakeBeeSheetAliases,
} from "../src/modules/domain/snakebee-import-format.js";

describe("SnakeBee XLSX export compatibility", () => {
  it("reads event dates and types from the actual Italian export headers", () => {
    const row = { Tipo: "Muta", Data: "31/12/2025" };
    expect(getSnakeBeeCell(row, "eventType")).toBe("Muta");
    expect(getSnakeBeeCell(row, "eventDate")).toBe("31/12/2025");
  });

  it("reads financial movements from the actual Italian export header", () => {
    const row = {
      "Tipo movimento": "Uscita",
      "Categoria": "Spesa veterinaria",
      "Importo": "35,50",
      "Valuta": "EUR",
      "Data": "31/12/2025",
    };
    expect(getSnakeBeeCell(row, "movementType")).toBe("Uscita");
    expect(getSnakeBeeCell(row, "date")).toBe("31/12/2025");
    expect(getSnakeBeeCell(row, "amount")).toBe("35,50");
    expect(getSnakeBeeCell(row, "currency")).toBe("EUR");
  });

  it("reads food inventory from the actual Italian export header", () => {
    const row = { "Tipo di cibo": "Ratto", "Quantità": "8" };
    expect(getSnakeBeeCell(row, "itemType")).toBe("Ratto");
    expect(getSnakeBeeCell(row, "quantity")).toBe("8");
  });

  it("supports the localized English, German and French event and inventory headers", () => {
    expect(getSnakeBeeCell({ Type: "Shed", Date: "2025-12-31" }, "eventType")).toBe("Shed");
    expect(getSnakeBeeCell({ Typ: "Häutung", Datum: "31.12.2025" }, "eventType")).toBe("Häutung");
    expect(getSnakeBeeCell({ Type: "Mue", Date: "31/12/2025" }, "eventType")).toBe("Mue");
    expect(getSnakeBeeCell({ "Futtertyp": "Maus", Menge: "3" }, "itemType")).toBe("Maus");
    expect(getSnakeBeeCell({ "Type de nourriture": "Rat", "Quantité": "4" }, "itemType")).toBe("Rat");
  });

  it("requires exactly one canonical entry for each of the eight exported worksheets", () => {
    expect(snakeBeeRequiredSheets.map(({ type }) => type)).toEqual([
      "animals", "pcr", "feedings", "events", "reproductions", "offspring", "finance", "inventory",
    ]);
  });

  it("recognizes the localized SnakeBee worksheet names", () => {
    expect(snakeBeeSheetAliases[normalizeSnakeBeeText("Reptilien")]).toBe("animals");
    expect(snakeBeeSheetAliases[normalizeSnakeBeeText("Événements")]).toBe("events");
    expect(snakeBeeSheetAliases[normalizeSnakeBeeText("Nouveau-nés")]).toBe("offspring");
    expect(snakeBeeSheetAliases[normalizeSnakeBeeText("Inventario cibo")]).toBe("inventory");
  });
});
