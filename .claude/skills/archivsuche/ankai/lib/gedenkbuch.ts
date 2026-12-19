import type { RecordRow, SqliteStore } from "./store.ts";

/**
 * Load a Bundesarchiv Gedenkbuch CSV export (Jewish victims of the Reich) into the local
 * store. The Gedenkbuch is a stateful JSF app with no stable machine URL; its supported
 * machine path is the CSV export of a result set.
 *
 * The export is latin1. Decoding it as UTF-8 corrupts every umlaut and ß, and these are
 * victims' names and birthplaces, so the bytes are sniffed: a file that decodes cleanly
 * as UTF-8 is UTF-8, anything else windows-1252.
 */
export function decodeCsv(bytes: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8;
}

/** Columns vary by export locale; they are mapped by header name and may be absent. */
export function gedenkbuchRows(csv: string): RecordRow[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = header.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  const iLast = col("nachname", "name", "last name", "surname");
  const iFirst = col("vorname", "first name", "given name");
  const iBirthName = col("geburtsname", "name at birth");
  const iBirth = col("geburtsdatum", "date of birth", "geboren");
  const iBirthPlace = col("geburtsort", "place of birth");
  const iDeath = col("todesdatum", "sterbedatum", "date of death");
  const iDeathPlace = col("todesort", "place of death");
  const iResidence = col("wohnort", "place of residence");
  const iFrom = col("deportation ab", "deportation from");
  const iTo = col("deportation nach", "deportation to", "deportation");
  const iFate = col("schicksal", "fate");
  // The export leads with a link column; it is the only stable per-person identifier the
  // Gedenkbuch exposes, so entries deep-link to their own page rather than the search.
  const iLink = col("gedenkbucheintrag (link)", "gedenkbucheintrag", "link", "url");

  const out: RecordRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]!;
    const name = [at(cells, iFirst), at(cells, iLast)].filter(Boolean).join(" ").trim();
    if (!name) continue;
    const link = at(cells, iLink);
    // The entry's own Gedenkbuch URL is the only identifier stable across exports; a row
    // number shifts with every different search, so keying on it duplicated people.
    // Without a link, name and birth date are the next best natural key.
    const sourceId = (link.match(/\/gedenkbuch\/([^/?#]+)/)?.[1] ?? `${name}|${at(cells, iBirth)}`).slice(0, 128);
    const birthName = at(cells, iBirthName);
    // Deportation is what the Gedenkbuch records for most people; it is not a death place,
    // and showing "Litzmannstadt (Lodz), Ghetto" as one (as until 2026-12-19) was wrong.
    const from = at(cells, iFrom);
    const to = at(cells, iTo);
    const notes = [
      at(cells, iResidence) && `wohnhaft in ${at(cells, iResidence)}`,
      (from || to) && `Deportation${from ? ` ab ${from}` : ""}${to ? `: ${to}` : ""}`,
      at(cells, iFate),
    ].filter(Boolean);
    out.push({
      source: "gedenkbuch",
      source_id: sourceId,
      person_name: birthName ? `${name} (geb. ${birthName})` : name,
      role: "victim",
      birth_date: at(cells, iBirth) || null,
      birth_place: at(cells, iBirthPlace) || null,
      death_date: at(cells, iDeath) || null,
      death_place: at(cells, iDeathPlace) || null,
      document_type: "Gedenkbuch-Eintrag",
      holding: "Bundesarchiv",
      reference: null,
      title: birthName ? `${name} (geb. ${birthName})` : name,
      landing_url: link || "https://www.bundesarchiv.de/gedenkbuch/",
      access_note: notes.join("; ") || null,
    });
  }
  return out;
}

/** Re-importing is safe: rows upsert on (source, source_id). Returns the rows read. */
export function importGedenkbuch(store: SqliteStore, bytes: Uint8Array): number {
  const rows = gedenkbuchRows(decodeCsv(bytes));
  store.upsert(rows, new Date().toISOString());
  return rows.length;
}

const at = (cells: string[], i: number) => (i >= 0 ? (cells[i]?.trim() ?? "") : "");

/**
 * Pick the delimiter from the header line. The Bundesarchiv export is semicolon-separated
 * (a German Excel convention) while the parser's RFC-4180 default is a comma; guessing
 * wrong yields one cell per row and every column lookup silently misses.
 */
function detectDelimiter(text: string): string {
  const header = text.slice(0, text.search(/\r?\n/) + 1 || undefined)
  const semicolons = (header.match(/;/g) ?? []).length
  const commas = (header.match(/,/g) ?? []).length
  return semicolons > commas ? ';' : ','
}

/** Small RFC-4180-ish CSV parser: handles quoted fields, embedded commas/quotes/newlines. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

