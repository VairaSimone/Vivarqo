export type CsvCellCorrection = { rowNumber: number; column: string; value: string };

/** Parses CSV with escaped quotes, quoted commas/newlines and CRLF/LF line endings. */
export function parseCsvGrid(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else cell += character;
      continue;
    }
    if (character === '"' && cell.length === 0) quoted = true;
    else if (character === ",") { row.push(cell); cell = ""; }
    else if (character === "\n") { row.push(cell.replace(/\r$/, "")); if (row.some((value) => value.trim() !== "")) rows.push(row); row = []; cell = ""; }
    else if (character === "\r") {
      if (text[index + 1] === "\n") continue;
      row.push(cell); if (row.some((value) => value.trim() !== "")) rows.push(row); row = []; cell = "";
    } else cell += character;
  }
  if (quoted) throw new Error("Il CSV contiene un campo tra virgolette non chiuso.");
  if (cell.length > 0 || row.length > 0) { row.push(cell.replace(/\r$/, "")); if (row.some((value) => value.trim() !== "")) rows.push(row); }
  if (rows.length > 0) rows[0] = rows[0]!.map((value) => value.trim());
  return rows;
}

export function applyCsvCorrections(rows: string[][], headers: string[], corrections: CsvCellCorrection[]): string[][] {
  const updated = rows.map((row) => [...row]);
  for (const correction of corrections) {
    if (!Number.isInteger(correction.rowNumber) || correction.rowNumber < 2) throw new Error("La riga da correggere non è valida.");
    const rowIndex = correction.rowNumber - 1;
    const columnIndex = headers.indexOf(correction.column);
    if (columnIndex < 0 || rowIndex >= updated.length) throw new Error("La cella da correggere non è presente nel CSV.");
    while (updated[rowIndex]!.length <= columnIndex) updated[rowIndex]!.push("");
    updated[rowIndex]![columnIndex] = correction.value;
  }
  return updated;
}

export function serializeCsvGrid(rows: string[][]): string {
  return rows.map((row) => row.map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(",")).join("\r\n") + "\r\n";
}
