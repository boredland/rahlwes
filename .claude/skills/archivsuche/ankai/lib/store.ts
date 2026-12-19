import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ArchiveRecord, RecordStore } from "../types.ts";

/**
 * The local copy of sources held rather than queried live, today only the Bundesarchiv
 * Gedenkbuch. It was a D1 table while the search ran in the Worker; it is a SQLite file
 * on this machine now, same columns, same FTS5 prefix search.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS records (
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  person_name TEXT,
  role TEXT,
  birth_date TEXT,
  birth_place TEXT,
  death_date TEXT,
  death_place TEXT,
  document_type TEXT,
  holding TEXT,
  reference TEXT,
  title TEXT,
  landing_url TEXT NOT NULL,
  access_note TEXT,
  updated_at TEXT,
  PRIMARY KEY (source, source_id)
);
CREATE VIRTUAL TABLE IF NOT EXISTS records_fts USING fts5(
  person_name, title, birth_place, death_place, access_note,
  content='records', content_rowid='rowid'
);
CREATE TRIGGER IF NOT EXISTS records_ai AFTER INSERT ON records BEGIN
  INSERT INTO records_fts(rowid, person_name, title, birth_place, death_place, access_note)
  VALUES (new.rowid, new.person_name, new.title, new.birth_place, new.death_place, new.access_note);
END;
CREATE TRIGGER IF NOT EXISTS records_ad AFTER DELETE ON records BEGIN
  INSERT INTO records_fts(records_fts, rowid, person_name, title, birth_place, death_place, access_note)
  VALUES ('delete', old.rowid, old.person_name, old.title, old.birth_place, old.death_place, old.access_note);
END;
CREATE TRIGGER IF NOT EXISTS records_au AFTER UPDATE ON records BEGIN
  INSERT INTO records_fts(records_fts, rowid, person_name, title, birth_place, death_place, access_note)
  VALUES ('delete', old.rowid, old.person_name, old.title, old.birth_place, old.death_place, old.access_note);
  INSERT INTO records_fts(rowid, person_name, title, birth_place, death_place, access_note)
  VALUES (new.rowid, new.person_name, new.title, new.birth_place, new.death_place, new.access_note);
END;
`;

export interface RecordRow {
  source: string;
  source_id: string;
  person_name: string | null;
  role: string | null;
  birth_date: string | null;
  birth_place: string | null;
  death_date: string | null;
  death_place: string | null;
  document_type: string | null;
  holding: string | null;
  reference: string | null;
  title: string | null;
  landing_url: string;
  access_note: string | null;
}

export class SqliteStore implements RecordStore {
  readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
  }

  count(source: string): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM records WHERE source = ?").get(source) as { n: number };
    return row.n;
  }

  search(source: string, terms: string, limit: number, offset: number) {
    const match = toFtsQuery(terms);
    const where = "FROM records_fts JOIN records ON records.rowid = records_fts.rowid WHERE records.source = ? AND records_fts MATCH ?";
    const total = (this.db.prepare(`SELECT COUNT(*) AS n ${where}`).get(source, match) as { n: number }).n;
    const rows = this.db.prepare(`SELECT records.* ${where} ORDER BY rank LIMIT ? OFFSET ?`).all(source, match, limit, offset) as unknown as RecordRow[];
    return { records: rows.map(toRecord), total };
  }

  /** Insert or update by (source, source_id), all in one transaction. */
  upsert(rows: RecordRow[], updatedAt: string): void {
    const statement = this.db.prepare(
      `INSERT INTO records
         (source, source_id, person_name, role, birth_date, birth_place, death_date, death_place,
          document_type, holding, reference, title, landing_url, access_note, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(source, source_id) DO UPDATE SET
         person_name=excluded.person_name, birth_date=excluded.birth_date, birth_place=excluded.birth_place,
         death_date=excluded.death_date, death_place=excluded.death_place, title=excluded.title,
         landing_url=excluded.landing_url, access_note=excluded.access_note, updated_at=excluded.updated_at`,
    );
    this.db.exec("BEGIN");
    try {
      for (const r of rows) {
        statement.run(
          r.source, r.source_id, r.person_name, r.role, r.birth_date, r.birth_place, r.death_date, r.death_place,
          r.document_type, r.holding, r.reference, r.title, r.landing_url, r.access_note, updatedAt,
        );
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

/** Turn user terms into a safe FTS5 prefix query: quote each token, all must match. */
function toFtsQuery(terms: string): string {
  const tokens = terms.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (tokens.length === 0) return '""';
  return tokens.map((t) => `"${t}"*`).join(" ");
}

export function toRecord(row: RecordRow): ArchiveRecord {
  return {
    source: row.source,
    sourceId: row.source_id,
    personName: row.person_name ?? undefined,
    role: (row.role as ArchiveRecord["role"]) ?? undefined,
    birth: row.birth_date || row.birth_place ? { date: row.birth_date ?? undefined, place: row.birth_place ?? undefined } : undefined,
    death: row.death_date || row.death_place ? { date: row.death_date ?? undefined, place: row.death_place ?? undefined } : undefined,
    documentType: row.document_type ?? undefined,
    holdingInstitution: row.holding ?? undefined,
    reference: row.reference ?? undefined,
    title: row.title ?? undefined,
    landingUrl: row.landing_url,
    preview: row.access_note ?? undefined,
    accessNote: row.access_note ?? undefined,
  };
}
