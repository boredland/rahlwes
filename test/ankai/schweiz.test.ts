import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schweizAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/schweiz";
import { buildSchweiz, parseGeneva, peopleOf, readable, SchweizStore, type SwissEntry, type TextItem } from "../../.claude/skills/archivsuche/ankai/lib/schweiz";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented people in the shape of the two lists.
const bar = (key: string, title: string): SwissEntry => ({ key, source: "bar", title, people: peopleOf(title), series: "N: Flüchtlinge", reference: `E4264#1#${key}*`, fileNumber: `N${key}`, period: "1943-1945", access: "Frei zugänglich" });
const line = (y: number, ...cells: [number, string][]): TextItem[] => cells.map(([x, text]) => ({ x, y, text }));
const PAGES = [
  [
    ...line(814, [19.8, "Archives"], [73.8, "d'Etat"]),
    ...line(768, [19.8, "Nom(s)"], [217.8, "Prénom(s)"]),
    ...line(725, [19.8, "M"]),
    ...line(700, [19.8, "MUSTER"], [60, " "], [66, "ALIAS"], [90, "BEISPIEL"], [217.8, "Anna-"], [385.8, "01.02.1900"], [463.8, "STAATENLOS"]),
    ...line(689, [217.8, "Maria"], [463.8, "(DEUTSCHLAND)"]),
  ],
  [...line(814, [25.8, "MUSTERER"], [223.8, "Anni"]), ...line(803, [19.8, "MUSTER"], [217.8, "JAN"], [463.8, "RUMANIEN"])],
];

let dataDir: string;
beforeEach(() => void (dataDir = mkdtempSync(join(tmpdir(), "schweiz-"))));
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));
const ctx = (): Ctx => ({ env: { dataDir } as AnkaiEnv, signal: noSignal });
const few = { minFiles: 1, minGeneva: 1 };

describe("Swiss refugee lists", () => {
  it("reads the people out of a file's title", () => {
    expect(peopleOf("MUSTER-BEISPIEL, GEB. KLEIN, ANNA, 01.02.1900; MUSTER, JAN, 18xx")).toEqual([{ name: "Muster-Beispiel, geb. Klein, Anna", birth: "01.02.1900" }, { name: "Muster, Jan" }]);
    expect(peopleOf("Muster, Jan, 9.9.1921; Erna, 18.8.1922 [Dossier leer]").map((p) => p.name)).toEqual(["Muster, Jan", "Muster, Erna"]);
    expect(peopleOf("Muster, Léo (26.03.1889)")).toEqual([{ name: "Muster, Léo", birth: "26.03.1889" }]);
    expect(peopleOf("Muster Georg, 1890, (D); Muster Otto, 1923, (D)")).toEqual([{ name: "Muster Georg", birth: "1890" }, { name: "Muster Otto", birth: "1923" }]);
    expect(readable("Anna von MUSTER")).toBe("Anna von MUSTER");
  });

  it("reads the Geneva list by its columns, over a page break", () => {
    const list = parseGeneva(PAGES);
    expect(list.map((e) => e.people[0])).toEqual([{ name: "Muster alias Beispiel, Anna-Maria", birth: "01.02.1900", variants: ["Musterer", "Anni"] }, { name: "Muster, Jan" }]);
    expect(list[0]).toMatchObject({ nationality: "STAATENLOS (DEUTSCHLAND)", page: 1 });
    expect(list[1]).toMatchObject({ nationality: "RUMANIEN", page: 2 });
  });

  it("finds people in both lists, the surname first, and only within one person's name", async () => {
    const files = [bar("1", "ABEND-MUSTER, IDA, 03.03.1903"), bar("2", "MUSTER, JAN, 01.01.1901; ANDERS, ERNA, 02.02.1902"), bar("3", "MUSTERMANN, UDO, 1899"), bar("2", "MUSTER, JAN, 01.01.1901")];
    expect(buildSchweiz(dataDir, [...files, ...parseGeneva(PAGES)], few)).toMatchObject({ files: 3, geneva: 2 });
    const all = await schweizAdapter.search({ name: "Muster", limit: 10 }, ctx());
    expect(all).toMatchObject({ total: 5, note: "Bundesarchiv 3, Genf 2", cursor: undefined });
    expect(all.records.map((r) => r.personName)).toEqual(["Muster alias Beispiel, Anna-Maria", "Muster, Jan", "Muster, Jan", "Abend-Muster, Ida", "Mustermann, Udo"]);
    expect((await schweizAdapter.search({ name: "Erna Muster", limit: 5 }, ctx())).total).toBe(0);
    const erna = (await schweizAdapter.search({ name: "Erna Anders", limit: 5 }, ctx())).records[0]!;
    expect(erna).toMatchObject({ sourceId: "2", personName: "Anders, Erna", birth: { date: "02.02.1902" }, date: "1943-1945", landingUrl: "https://www.recherche.bar.admin.ch/recherche/#/de/archiv/einheit/2" });
    expect(erna.facts![0]).toEqual({ label: "Mit im Dossier", value: "Muster, Jan (* 01.01.1901)" });
    const geneva = (await schweizAdapter.search({ name: "Anni Musterer", limit: 5 }, ctx())).records[0]!;
    expect(geneva.landingUrl).toMatch(/complet_2009\.pdf#page=1$/);
    expect(geneva.facts).toContainEqual({ label: "Staatsangehörigkeit", value: "Staatenlos (Deutschland)" });
    const second = await schweizAdapter.search({ name: "Muster", limit: 2, cursor: "2" }, ctx());
    expect(second.records.map((r) => r.personName)).toEqual(["Muster, Jan", "Abend-Muster, Ida"]);
    expect(second.cursor).toBe("4");
  });

  it("keeps the old copy when a list is cut short, and never calls a missing copy empty", async () => {
    const mock = installMockFetch([{ match: "http", status: 503, body: "" }]);
    await expect(schweizAdapter.search({ name: "Muster", limit: 1 }, ctx())).rejects.toThrow(/not loaded/);
    mock.restore();
    buildSchweiz(dataDir, [bar("1", "MUSTER, IDA"), ...parseGeneva(PAGES)], few);
    expect(() => buildSchweiz(dataDir, [bar("9", "ANDERS, IDA")])).toThrow(/nur 1 Dossiers/);
    const store = new SchweizStore(dataDir);
    expect(store.info()).toMatchObject({ files: 1, geneva: 2 });
    store.close();
  });
});
