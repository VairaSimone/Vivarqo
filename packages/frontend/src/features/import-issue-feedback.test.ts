import { describe, expect, it } from "vitest";
import { presentImportIssue } from "./import-issue-feedback";

describe("import validation issue feedback", () => {
  it("resolves an Excel header to its Vivarqo field and explains numeric errors", () => {
    const issue = presentImportIssue({
      column: "Peso (g)", assignments: { "Peso (g)": "weightG" }, fieldLabels: { weightG: "Peso animale" },
      reason: "Invalid input: expected number, received NaN", locale: "it",
    });
    expect(issue.fileColumn).toBe("Peso (g)");
    expect(issue.targetField).toBe("Peso animale");
    expect(issue.reason).toContain("numero valido");
    expect(issue.suggestion).toContain("unità di misura");
  });
  it("resolves backend errors that contain an internal field key instead of a header", () => {
    const issue = presentImportIssue({
      column: "measuredAt", assignments: { "Data pesata": "measuredAt" }, fieldLabels: { measuredAt: "Data pesata" },
      reason: "Use a date and time including a timezone offset", locale: "it",
    });
    expect(issue.fileColumn).toBe("Data pesata");
    expect(issue.targetField).toBe("Data pesata");
    expect(issue.suggestion).toContain("ISO 8601");
  });
  it("translates common schema range and type errors instead of exposing generic validator text", () => {
    const tooSmall = presentImportIssue({
      column: "Peso (g)", assignments: { "Peso (g)": "weightG" }, fieldLabels: { weightG: "Peso animale" },
      reason: "Too small: expected number to be >0", locale: "it",
    });
    const invalid = presentImportIssue({
      column: "Data pesata", assignments: { "Data pesata": "measuredAt" }, fieldLabels: { measuredAt: "Data pesata" },
      reason: "Invalid input", locale: "it",
    });

    expect(tooSmall.reason).toContain("inferiore");
    expect(tooSmall.suggestion).toContain("minimo");
    expect(invalid.reason).toContain("tipo o il formato");
  });

  it("gives a concrete action when a linked animal cannot be found", () => {
    const issue = presentImportIssue({
      column: "Identificativo animale", assignments: { "Identificativo animale": "animalIdentifier" },
      fieldLabels: { animalIdentifier: "Identificativo animale" }, reason: "Animal not found in this account", locale: "it",
    });
    expect(issue.reason).toContain("non è presente");
    expect(issue.suggestion).toContain("Crea prima la scheda");
  });
});
