import { describe, expect, it } from "vitest";
import { applyCsvCorrections, parseCsvGrid, serializeCsvGrid } from "./import-csv-corrections";

describe("CSV inline correction helpers", () => {
  it("parses commas, escaped quotes, CRLF and newlines inside quoted cells", () => {
    const rows = parseCsvGrid('Nome,Note\r\nBoa,"mangia, ma dice ""no""\nse disturbato"\r\n');
    expect(rows).toEqual([["Nome", "Note"], ["Boa", 'mangia, ma dice "no"\nse disturbato']]);
  });
  it("removes blank rows in the same way as the backend parser", () => {
    expect(parseCsvGrid(" Nome ,Specie\n\n Boa ,Python regius\n")).toEqual([
      ["Nome", "Specie"],
      [" Boa ", "Python regius"],
    ]);
  });
  it("applies corrections using original CSV row numbers and headers", () => {
    const rows = parseCsvGrid("Nome,Specie\nBoa,\nPitone,Python regius\n");
    expect(applyCsvCorrections(rows, ["Nome", "Specie"], [{ rowNumber: 2, column: "Specie", value: "Boa constrictor" }]))
      .toEqual([["Nome", "Specie"], ["Boa", "Boa constrictor"], ["Pitone", "Python regius"]]);
  });
  it("rejects a row or column outside the source file", () => {
    const rows = [["Nome", "Specie"], ["Boa", ""]];
    expect(() => applyCsvCorrections(rows, ["Nome", "Specie"], [{ rowNumber: 1, column: "Specie", value: "x" }])).toThrow();
    expect(() => applyCsvCorrections(rows, ["Nome", "Specie"], [{ rowNumber: 2, column: "Missing", value: "x" }])).toThrow();
  });
  it("round-trips corrected values with commas, quotes and line breaks", () => {
    const rows = [["Nome", "Note"], ["Boa", 'mangia, "bene"\noggi']];
    expect(parseCsvGrid(serializeCsvGrid(rows))).toEqual(rows);
  });
});
