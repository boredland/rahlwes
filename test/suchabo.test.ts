import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/**
 * The `suchabo` skill end to end, without the network: the archive search module is
 * replaced by a fake that answers from a JSON file, and the store lives in a temp dir.
 */
const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/suchabo/search-watch.mjs", import.meta.url));
const fake = new URL("./fixtures/suchabo-fake-archivsuche.mjs", import.meta.url).href;

let dir: string;
let store: string;
let answersFile: string;
let log: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "suchabo-"));
  store = join(dir, "abos", "suchabos.json");
  answersFile = join(dir, "antworten.json");
  log = join(dir, "protokoll.txt");
  writeFileSync(log, "");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const quellen = [
  { id: "ehri", label: "EHRI Portal", kind: "records" },
  { id: "arolsen", label: "Arolsen Archives", kind: "records" },
];

const hit = (source: string, id: string, name: string) => ({
  source,
  sourceId: id,
  personName: name,
  holdingInstitution: `${source} Bestand`,
  reference: `Sig ${id}`,
  landingUrl: `https://example.org/${source}/${id}`,
});

function answers(seiten: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  writeFileSync(answersFile, JSON.stringify({ quellen, seiten, ...extra }));
}

const page = (perSource: Record<string, unknown>, results: unknown[], cursor?: string) => ({
  query: { name: "Fleisch", limit: 100, cursor },
  perSource,
  results,
  linkouts: [],
});

async function watch(...args: string[]): Promise<{ out: string; code: number }> {
  try {
    const { stdout } = await run(process.execPath, [script, ...args, "--datei", store], {
      env: { ...process.env, SUCHABO_SUCHMODUL: fake, FAKE_ANTWORTEN: answersFile, FAKE_PROTOKOLL: log },
    });
    return { out: stdout, code: 0 };
  } catch (error) {
    const e = error as { stdout: string; stderr: string; code: number };
    return { out: e.stdout + e.stderr, code: e.code };
  }
}

const calls = () =>
  readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { sources?: string; cursor?: string });

const ok = (total: number) => ({ ok: true, state: total ? "ok" : "no-hits", total, returned: total });

describe("suchabo", () => {
  it("saves, lists and removes a search, and rejects an unknown source", async () => {
    answers({});
    expect((await watch("speichern", "--name", "Fleisch", "--begriff", "Sally Fleisch", "--quellen", "ehri,ddb")).out).toMatch(
      /Unbekannte Quelle\(n\): ddb/,
    );

    const saved = await watch("speichern", "--name", "Fleisch", "--begriff", "Sally Fleisch", "--quellen", "ehri", "--geburt", "1901");
    expect(saved.code).toBe(0);
    const data = JSON.parse(readFileSync(store, "utf8"));
    expect(data.suchen[0]).toMatchObject({ name: "Fleisch", begriff: "Sally Fleisch", quellen: ["ehri"], geburtsjahr: 1901 });
    expect(data.suchen[0].angelegt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect((await watch("liste")).out).toMatch(/\*\*Fleisch\*\*: „Sally Fleisch“ \(Quellen: ehri · \* 1901 · angelegt .*noch nie geprüft/);
    expect((await watch("entfernen", "--name", "fleisch")).out).toMatch(/Entfernt/);
    expect((await watch("liste")).out).toMatch(/Keine gespeicherten Suchen/);
  });

  it("sets a baseline first, then reports only hits it has not seen", async () => {
    answers({}); // catalog only
    await watch("speichern", "--name", "Fleisch", "--begriff", "Sally Fleisch");

    answers({ start: page({ ehri: ok(2), arolsen: ok(0) }, [hit("ehri", "1", "Sally Fleisch"), hit("ehri", "2", "Sara Fleisch")]) });
    const first = await watch("pruefen");
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/EHRI Portal: Ausgangsstand gesetzt, 2 Treffer vorhanden \(nicht als neu gezählt\)/);
    expect(first.out).not.toMatch(/Neue Treffer/);

    answers({
      start: page({ ehri: ok(3), arolsen: ok(0) }, [
        hit("ehri", "2", "Sara Fleisch"),
        hit("ehri", "3", "Siegfried Fleisch"),
        hit("ehri", "1", "Sally Fleisch"),
      ]),
    });
    const second = await watch("pruefen");
    expect(second.out).toMatch(/EHRI Portal: 1 neu \(3 Treffer\)/);
    expect(second.out).toMatch(/Arolsen Archives: nichts Neues \(0 Treffer\)/);
    expect(second.out).toContain(
      "- [Siegfried Fleisch](https://example.org/ehri/3) — EHRI Portal · Bestand: ehri Bestand · Signatur: Sig 3",
    );
    expect(second.out).not.toContain("Sally Fleisch](");
  });

  it("keeps the old state of a failed source and reports its hits once it answers again", async () => {
    answers({});
    await watch("speichern", "--name", "Fleisch", "--begriff", "Fleisch");
    answers({ start: page({ ehri: ok(1), arolsen: ok(1) }, [hit("ehri", "1", "A"), hit("arolsen", "10", "B")]) });
    await watch("pruefen");

    // Arolsen down: this must not count as "nothing new", nor move its state.
    answers({
      start: page(
        { ehri: ok(1), arolsen: { ok: false, state: "unreachable", error: "Arolsen BuildQueryGlobalForAngular: HTTP 503" } },
        [hit("ehri", "1", "A")],
      ),
    });
    const down = await watch("pruefen");
    expect(down.code).toBe(3);
    expect(down.out).toMatch(/Arolsen Archives war nicht erreichbar \(Arolsen BuildQueryGlobalForAngular: HTTP 503\)\. Nicht verglichen/);
    expect(down.out).not.toMatch(/Arolsen Archives: nichts Neues/);
    expect(down.out).toMatch(/Das ist kein „nichts Neues“/);

    answers({ start: page({ ehri: ok(1), arolsen: ok(2) }, [hit("ehri", "1", "A"), hit("arolsen", "10", "B"), hit("arolsen", "11", "C")]) });
    const back = await watch("pruefen");
    expect(back.out).toMatch(/Arolsen Archives: 1 neu \(2 Treffer\)/);
    expect(back.out).toContain("[C](https://example.org/arolsen/11)");
  });

  it("does not baseline a source that was never set up", async () => {
    answers({});
    await watch("speichern", "--name", "Fleisch", "--begriff", "Fleisch");
    answers({ start: page({ ehri: ok(0), arolsen: { ok: false, state: "not-configured", error: "FETCH_PROXY_TOKEN not set" } }, []) });
    const out = (await watch("pruefen")).out;
    expect(out).toMatch(/Arolsen Archives war nicht eingerichtet/);
    const data = JSON.parse(readFileSync(store, "utf8"));
    expect(Object.keys(data.suchen[0].stand)).toEqual(["ehri"]);
  });

  it("follows the cursor only for sources with more pages, up to the page limit", async () => {
    const more = Buffer.from(JSON.stringify({ ehri: "2" })).toString("base64");
    answers({});
    await watch("speichern", "--name", "Fleisch", "--begriff", "Fleisch");
    answers({
      start: page({ ehri: ok(3), arolsen: ok(1) }, [hit("ehri", "1", "A"), hit("arolsen", "10", "B")], more),
      [more]: page({ ehri: ok(3) }, [hit("ehri", "2", "C"), hit("ehri", "3", "D")]),
    });
    const out = (await watch("pruefen")).out;
    expect(out).toMatch(/EHRI Portal: Ausgangsstand gesetzt, 3 Treffer/);
    const [, second] = calls();
    expect(second).toMatchObject({ cursor: more, sources: "ehri", limit: 100 });

    writeFileSync(log, "");
    const capped = (await watch("pruefen", "--seiten", "1")).out;
    expect(calls()).toHaveLength(1);
    expect(capped).toMatch(/Nach 1 Seite\(n\) abgebrochen/);
  });

  it("leaves the store untouched when the search itself fails", async () => {
    answers({});
    await watch("speichern", "--name", "Fleisch", "--begriff", "Fleisch");
    const before = readFileSync(store, "utf8");
    answers({}, { fehler: "401: Das Token von `gh` hat kein Push-Recht" });
    const res = await watch("pruefen");
    expect(res.code).toBe(3);
    expect(res.out).toMatch(/Die Suche konnte nicht laufen: 401/);
    expect(readFileSync(store, "utf8")).toBe(before);
  });

  it("does not report old objects as new when a source starts searching more data about them", async () => {
    const at = (basis: string | undefined, n: number) => ({ ...ok(n), basis });
    answers({ start: page({ ehri: at(undefined, 1) }, [hit("ehri", "1", "Titel")]) });
    await watch("speichern", "--name", "F", "--begriff", "Fleisch", "--quellen", "ehri");
    await watch("pruefen");

    answers({ start: page({ ehri: at("details:4000", 2) }, [hit("ehri", "1", "Titel"), hit("ehri", "2", "Nur im Detail")]) });
    const wider = await watch("pruefen");
    expect(wider.out).toMatch(/mehr Angaben zu den Objekten; 1 dadurch gefundene Treffer übernommen/);
    expect(wider.out).not.toMatch(/Neue Treffer/);

    answers({
      start: page({ ehri: at("details:4000", 3) }, [hit("ehri", "1", "Titel"), hit("ehri", "2", "Nur im Detail"), hit("ehri", "3", "Neu")]),
    });
    const later = await watch("pruefen");
    expect(later.out).toMatch(/Neue Treffer \(1\)/);
    expect(later.out).toMatch(/\[Neu\]/);
  });
});
