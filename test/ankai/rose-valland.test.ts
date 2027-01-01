import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { restitution, roseVallandAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/rose-valland";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { loadRoseValland, MNR_CSV, parseCsv, parseNotices, refreshRoseValland, ROSE_VALLAND_FILE, searchNotices } from "../../.claude/skills/archivsuche/ankai/lib/rose-valland";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented works and people in the shape of the ministry's list.
const HEAD = "reference_notice;numero_inventaire;titre;auteur_executant_collecteur;siecle;description;historique;resume;notes;bibliographie;restitution;categorie_mnr;statut_juridique;commune;lieu_conservation;avertissement";
const CSV = `\uFEFF${HEAD}\r
MNR90001;MNR 9001;Vue d'un moulin;MUSTERMALER Jan;18e siècle;;"Le tableau est acheté à Anna Müster, de Francfort-sur-le-Main ; il est saisi.
Il est vendu ""sous la contrainte"" (1).";;(1) Archives.;;Restitué le 1er février 2011;Oeuvre assurément spoliée. ;restitué;;;Attention Müster
OAR90002;OAR 9002;Coffret;Anonyme;;Petit coffret offert par Beispiel.;Acquis à Cologne.;;(1) Selon B. Muester, catalogue.;;;"Oeuvre dont l'historique est incomplet entre 1933 et 1945, en l'état des recherches actuelles.";;Paris;musée du Louvre ; département test;x
REC90003;REC 9003;Portrait de Müster;Anonyme;;;;Court résumé.;;;;Classe nouvelle.;volé;;;x\r
REC90004;REC 9004;Fleurs;Anonyme;;;Acquis par Anna Klein. Le reste de la longue histoire du dessin passe ensuite chez Otto Müsterling.;;;;;;;;;x
`.replace("musée du Louvre ; département test", '"musée du Louvre ; département test"');

let dataDir: string;
let mock: ReturnType<typeof installMockFetch> | undefined;
beforeEach(() => void (dataDir = mkdtempSync(join(tmpdir(), "rose-"))));
afterEach(() => {
  mock?.restore();
  rmSync(dataDir, { recursive: true, force: true });
});
const ctx = (): Ctx => ({ env: { dataDir } as AnkaiEnv, signal: noSignal });
const keep = (fetchedAt = new Date().toISOString()) => writeFileSync(join(dataDir, ROSE_VALLAND_FILE), JSON.stringify({ fetchedAt, entries: parseNotices(CSV) }));
const ids = (query: string) => searchNotices(parseNotices(CSV), query).map((h) => h.notice.reference_notice);

describe("Rose Valland (MNR)", () => {
  it("reads quoted cells with line breaks and semicolons, and refuses another or a torn file", () => {
    const notices = parseNotices(CSV);
    expect(notices).toHaveLength(4);
    expect(notices[0]!.historique).toBe('Le tableau est acheté à Anna Müster, de Francfort-sur-le-Main ; il est saisi.\nIl est vendu "sous la contrainte" (1).');
    expect(notices[0]!.avertissement).toBeUndefined();
    expect(() => parseNotices("a;b\n1;2\n")).toThrow(/Spalten fehlen/);
    expect(() => parseCsv('a;"b\nc')).toThrow(/abgebrochen/);
  });

  it("puts a title before the history, that before footnotes, whole names before beginnings", () => {
    expect(ids("Müster")).toEqual(["REC90003", "MNR90001", "OAR90002", "REC90004"]);
    expect(ids("Muester")).toEqual(ids("Müster"));
    expect(ids("Beispiel")).toEqual(["OAR90002"]);
    expect(ids("Xqzvwrtpl")).toEqual([]);
    expect(ids("Attention")).toEqual([]);
  });

  it("finds German town names in the French text and tells scattered words", () => {
    expect(ids("Frankfurt")).toEqual(["MNR90001"]);
    expect(ids("Köln")).toEqual(["OAR90002"]);
    const [near] = searchNotices(parseNotices(CSV), "Müster Anna");
    expect(near).toMatchObject({ notice: { reference_notice: "MNR90001" }, place: "Provenienz" });
    expect(near!.passage).toContain("acheté à Anna Müster, de Francfort");
    const scattered = searchNotices(parseNotices(CSV), "Anna Müsterling");
    expect(scattered.map((h) => [h.notice.reference_notice, h.place])).toEqual([["REC90004", undefined]]);
  });

  it("gives class, restitution and place in German, and pages", async () => {
    keep();
    const first = await roseVallandAdapter.search({ name: "Müster", limit: 2 }, ctx());
    expect(first).toMatchObject({ total: 4, cursor: "2", note: undefined });
    const [portrait, mill] = first.records;
    expect(portrait!.matchedIn).toBeUndefined();
    expect(portrait!.facts).toContainEqual({ label: "Verbleib", value: "gestohlen" });
    expect(portrait!.facts).toContainEqual({ label: "Einstufung", value: "Classe nouvelle." });
    expect(mill).toMatchObject({ matchedIn: "details", reference: "MNR 9001", date: "18e siècle", landingUrl: "https://pop.culture.gouv.fr/notice/rose-valland/MNR90001" });
    expect(mill!.facts).toContainEqual({ label: "Einstufung", value: "sicher geraubt" });
    expect(mill!.facts).toContainEqual({ label: "Rückgabe", value: "zurückgegeben am 01.02.2011" });
    const rest = await roseVallandAdapter.search({ name: "Müster", limit: 2, cursor: "2" }, ctx());
    expect(rest.cursor).toBeUndefined();
    expect(rest.records[0]).toMatchObject({ sourceId: "OAR90002", holdingInstitution: "Paris, musée du Louvre; département test" });
    expect((await roseVallandAdapter.search({ name: "Anna Müsterling", limit: 2 }, ctx())).note).toMatch(/in 1 davon .* verstreut/);
  });

  it("translates the dates of a return and leaves unknown wording alone", () => {
    expect(restitution("Restitué en juillet 1999")).toBe("zurückgegeben 1999");
    expect(restitution("Restitué avant 1954")).toBe("zurückgegeben vor 1954");
    expect(restitution("Restitué le 3 octobre2018")).toBe("zurückgegeben am 03.10.2018");
    expect(restitution("En cours")).toBe("En cours");
  });

  it("loads the list on the first search, keeps an old copy when the source fails or is cut short", async () => {
    mock = installMockFetch([{ match: MNR_CSV, body: CSV }]);
    await expect(roseVallandAdapter.search({ name: "Müster", limit: 2 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
    expect((await refreshRoseValland(dataDir, noSignal, 4)).entries).toHaveLength(4);
    keep("2020-01-01T00:00:00Z");
    const before = readFileSync(join(dataDir, ROSE_VALLAND_FILE), "utf8");
    const old = await roseVallandAdapter.search({ name: "Müster", limit: 2 }, ctx());
    expect(old.total).toBe(4);
    expect(old.note).toMatch(/Tage alt, Erneuern gescheitert: MNR-Liste: nur 4/);
    expect(readFileSync(join(dataDir, ROSE_VALLAND_FILE), "utf8")).toBe(before);
    expect(loadRoseValland(join(dataDir, "none"))).toBeUndefined();
  });

  it("reads a whole entry from the copy", async () => {
    keep();
    const page = await readEntryPage("https://pop.culture.gouv.fr/notice/rose-valland/MNR90001", ctx());
    expect(page).toMatchObject({ title: "Vue d'un moulin", route: "lokale Kopie" });
    expect(page.text).toContain("Fußnoten: (1) Archives.");
    expect(page.text).toContain("Licence Ouverte 2.0");
    await expect(readEntryPage("https://pop.culture.gouv.fr/notice/rose-valland/MNR99999", ctx())).rejects.toThrow(/Jeu de Paume/);
    await expect(readEntryPage("https://pop.culture.gouv.fr/notice/joconde/1", ctx())).rejects.toThrow(/keinen Eintrag/);
  });
});
