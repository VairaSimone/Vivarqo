export type ImportLocale = "it" | "en";
export interface ImportIssuePresentation { fileColumn: string; targetField: string; reason: string; suggestion: string; }
type IssueKind = "required" | "animal" | "datetime" | "date" | "duplicate" | "number" | "choice" | "dogCat" | "generic";

function safeLabel(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}
function classifyReason(reason: string): IssueKind {
  const value = reason.toLocaleLowerCase("en-US");
  if (/choose dog or cat/.test(value)) return "dogCat";
  if (/animal not found/.test(value)) return "animal";
  if (/duplicate identifier|identifier already exists|already exists in your account/.test(value)) return "duplicate";
  if (/timezone offset|date and time/.test(value)) return "datetime";
  if (/yyyy-mm-dd|calendar date|invalid date/.test(value)) return "date";
  if (/expected number|received nan|not a number|must be a number/.test(value)) return "number";
  if (/invalid option|invalid enum|expected .+ received .+/.test(value)) return "choice";
  if (/\brequired\b|received undefined|expected .+ undefined/.test(value)) return "required";
  return "generic";
}
function localizeReason(reason: string, kind: IssueKind, locale: ImportLocale): string {
  const it: Record<IssueKind, string> = {
    required: "Manca un valore obbligatorio.",
    animal: "L'animale indicato non è presente in questo account.",
    datetime: "Data o ora non valida: serve anche il fuso orario.",
    date: "La data non è valida o non usa il formato richiesto.",
    duplicate: "Identificativo duplicato o già presente nell'account.",
    number: "Il valore deve essere un numero valido.",
    choice: "Il valore non corrisponde a una delle opzioni ammesse.",
    dogCat: "Per la categoria cani e gatti devi indicare il tipo cane oppure gatto.",
    generic: safeLabel(reason) || "Il valore non supera la validazione.",
  };
  const en: Record<IssueKind, string> = {
    required: "A required value is missing.",
    animal: "The selected animal does not exist in this account.",
    datetime: "The date or time is invalid; a timezone offset is required.",
    date: "The date is invalid or does not use the required format.",
    duplicate: "This identifier is duplicated or already exists in the account.",
    number: "The value must be a valid number.",
    choice: "The value does not match one of the allowed options.",
    dogCat: "For the dogs and cats category, choose either dog or cat.",
    generic: safeLabel(reason) || "The value did not pass validation.",
  };
  return (locale === "it" ? it : en)[kind];
}
function suggestionFor(kind: IssueKind, locale: ImportLocale): string {
  const it: Record<IssueKind, string> = {
    required: "Compila questa colonna nella riga indicata. I campi richiesti sono mostrati anche nella schermata di mappatura.",
    animal: "Crea prima la scheda dell'animale oppure verifica che l'identificativo corrisponda esattamente a uno già presente in Vivarqo.",
    datetime: "Usa ISO 8601 con offset, ad esempio 2026-12-30T14:30:00+01:00.",
    date: "Usa AAAA-MM-GG per le date senza orario e verifica che il giorno esista nel calendario.",
    duplicate: "Controlla il codice identificativo: non deve ripetersi nel file né essere già assegnato a un altro record.",
    number: "Inserisci solo il numero, senza unità di misura. Per i decimali usa il punto.",
    choice: "Usa uno dei codici ammessi dal campo, non una descrizione libera. Controlla maiuscole, spazi e valori.",
    dogCat: "Nel campo Tipo animale inserisci dog oppure cat.",
    generic: "Controlla il formato del valore e le regole del campo Vivarqo indicato.",
  };
  const en: Record<IssueKind, string> = {
    required: "Fill in this column on the specified row. Required fields are also listed in the mapping step.",
    animal: "Create the animal profile first, or verify that the identifier exactly matches one already stored in Vivarqo.",
    datetime: "Use ISO 8601 with an offset, for example 2026-12-30T14:30:00+01:00.",
    date: "Use YYYY-MM-DD for date-only values and check that the calendar date exists.",
    duplicate: "Check the identifier: it must not repeat in the file or already belong to another record.",
    number: "Enter the number only, without a unit. Use a period for decimal values.",
    choice: "Use one of the field's accepted codes rather than free text. Check spelling and spaces.",
    dogCat: "In the Animal type field, enter dog or cat.",
    generic: "Check the value format and the rules for the indicated Vivarqo field.",
  };
  return (locale === "it" ? it : en)[kind];
}
export function presentImportIssue(input: {
  column: string; assignments: Record<string, string>; fieldLabels: Record<string, string>;
  reason: string; locale: ImportLocale;
}): ImportIssuePresentation {
  const column = safeLabel(input.column);
  // Import APIs may return either the original file header or the internal field key.
  let header = column;
  let field = input.assignments[column] ?? "";
  if (!field) {
    const reverse = Object.entries(input.assignments).find(([, target]) => target === column);
    if (reverse) { header = safeLabel(reverse[0]); field = reverse[1]; }
  }
  if (!field) field = column;
  const reason = safeLabel(input.reason);
  const kind = classifyReason(reason);
  const fallbackField = field.replace(/([a-z])([A-Z])/g, "$1 $2");
  return {
    fileColumn: header || (input.locale === "it" ? "Colonna non indicata" : "Column not provided"),
    targetField: input.fieldLabels[field] || fallbackField || (input.locale === "it" ? "Campo non indicato" : "Field not provided"),
    reason: localizeReason(reason, kind, input.locale),
    suggestion: suggestionFor(kind, input.locale),
  };
}
