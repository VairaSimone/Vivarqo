import { describe, expect, it } from "vitest";
import { detectImportCandidates } from "../src/modules/domain/intelligent-import.routes.js";

describe("intelligent spreadsheet register detection", () => {
  it("recognises common Italian animal profile headers", () => {
    const candidates = detectImportCandidates([
      "Nome animale", "Categoria", "Specie", "Sesso", "Identificativo",
    ]);

    expect(candidates[0]?.entityType).toBe("animals");
    expect(candidates[0]?.confidence).toBe("high");
    expect(candidates[0]?.matchedFields).toEqual(expect.arrayContaining([
      "name", "category", "species", "sex", "identifier",
    ]));
  });

  it("recognises a weight register without asking the user to select its module", () => {
    const candidates = detectImportCandidates([
      "Identificativo", "Data pesata", "Peso (g)", "Note",
    ]);

    expect(candidates[0]?.entityType).toBe("weights");
    expect(candidates[0]?.missingFields).toHaveLength(0);
  });

  it("does not guess from generic or unrelated headers", () => {
    expect(detectImportCandidates(["Campo A", "Campo B", "Valore"])).toEqual([]);
  });
});
