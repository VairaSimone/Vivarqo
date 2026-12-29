import { describe, expect, it } from "vitest";
import {
  formatSnakeBeeInventoryName,
  getSnakeBeeCell,
  isFutureSnakeBeeReminder,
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

  it("reads prey weight and unit cost from the actual Italian export headers", () => {
    const row = {
      "Tipo di cibo": "Ratto",
      "Peso per unità (g)": "150",
      "Costo unitario": "2,50",
      "Quantità": "8",
    };
    expect(getSnakeBeeCell(row, "itemType")).toBe("Ratto");
    expect(getSnakeBeeCell(row, "itemWeight")).toBe("150");
    expect(getSnakeBeeCell(row, "unitCost")).toBe("2,50");
    expect(getSnakeBeeCell(row, "quantity")).toBe("8");
  });

  it("keeps SnakeBee prey sizes distinguishable in Vivarqo inventory", () => {
    expect(formatSnakeBeeInventoryName("Ratto", 150)).toBe("Ratto · 150 g");
    expect(formatSnakeBeeInventoryName("Ratto", 300)).toBe("Ratto · 300 g");
    expect(formatSnakeBeeInventoryName("Topo", null)).toBe("Topo");
    expect(formatSnakeBeeInventoryName(" Ratto ", 150.5)).toBe("Ratto · 150.5 g");
  });

  it("creates imported reminders only when their due timestamp is still in the future", () => {
    const now = new Date("2026-12-29T10:00:00.000Z");
    expect(isFutureSnakeBeeReminder(new Date("2026-12-29T10:00:01.000Z"), now)).toBe(true);
    expect(isFutureSnakeBeeReminder(new Date("2026-12-29T10:00:00.000Z"), now)).toBe(false);
    expect(isFutureSnakeBeeReminder(new Date("2025-08-22T14:00:00.000Z"), now)).toBe(false);
    expect(isFutureSnakeBeeReminder(new Date("invalid"), now)).toBe(false);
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
