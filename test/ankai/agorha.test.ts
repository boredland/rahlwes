import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agorhaAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/agorha";
import { AGORHA_EXPORT, AGORHA_FILE, flatten, loadAgorha, refreshAgorha, searchAgorha, type RawNotice } from "../../.claude/skills/archivsuche/ankai/lib/agorha";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented people, firms and sales in the shape of the export.
const th = (...values: string[]) => ({ thesaurus: values.map((value) => ({ prefLabels: [{ value, language: "fre" }], ref: "http://x", conceptPath: `/x/${value}` })) });
const on = (date: string, prefix?: string) => ({ earliest: { date, format: "YYYY" }, prefix: prefix ? th(prefix) : { thesaurus: { prefLabels: [{ language: "fre" }] } } });
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const RAMA = "Répertoire des acteurs du marché de l'art en France sous l'Occupation, 1940-1945, RAMA";
const notice = (n: number, noticeType: string, title: string, content: Record<string, unknown>, databases = [RAMA]): RawNotice => ({
  internal: { uuid: uuid(n), noticeType, updatedDate: "2025-01-15T10:00:00", digest: { title, databases } },
  content: { recordManagementInformation: { recordSource: { value: "Redakteurin Müster" } }, ...content },
});

const PERSON = notice(1, "PERSON", "Müster, Anna", {
  identificationInformation: {
    personType: [th("personne")],
    name: [
      { label: { value: "Müster" }, firstname: { value: "Anna" }, nationality: th("Allemagne") },
      { label: { value: "Beispiel" }, firstname: { value: "Anna" }, type: th("nom de naissance") },
    ],
    life: [{ birth: { date: { start: on("05/07/1901") }, place: th("Ulm") }, death: { date: { start: on("1950", "Après") } } }],
  },
  addressInformation: { address: [{ type: th("adresse privée"), label: { value: "<p>1 rue de l&#39;Essai</p>" }, postalCode: "75001", place: th("Paris"), date: { start: on("1937"), end: on("1940", "Vers") } }] },
  activityInformation: {
    activity: [{ type: th("marchand d'art", "galeriste"), institution: { value: "Galerie Probe" }, place: th("Francfort-sur-le-Main"), date: { start: on("1930") } }],
    biography: [{ note: "<p>Elle quitte <strong>Francfort</strong> en 1937.</p><p>Otto Klein la cite.</p>" }],
  },
  referenceInformation: { reference: [{ label: { value: "Schreiber, Eva, <i>Un livre</i>, Berlin 2001" }, comment: "<p>p. 7</p>" }] },
});
const SALE = notice(2, "EVENT", "Collections | diverses", {
  identificationInformation: {
    eventType: th("vente"),
    event: [{ label: { value: "Collections diverses" } }, { date: { start: on("03/1941"), end: on("03/1941") } }, { place: th("Nice") }],
    concernedPerson: [
      { role: th("acheteur"), person: { value: "Klein, Otto (1880 - 1950), Cologne" } },
      { role: th("vendeur"), person: { value: "Müster, Anna (05/07/1901 - ), Paris" } },
      { role: th("rôle nouveau"), person: { value: "Maison Essai" } },
    ],
    concernedArtwork: [{ category: th("peinture"), comment: "4 peintures" }],
  },
});
const FIRM = notice(3, "PERSON", "Galerie Probe", {
  identificationInformation: { personType: [th("collectivité")], name: [{ label: { value: "Galerie Probe" } }], institution: [{ date: { start: on("1904") }, website: "https://probe.invalid" }] },
  personLinkInformation: { personLink: [{ horizontalType: { ...th("lien commercial"), comment: "<p>Achat à Klein</p>" }, person: { value: "Müster, Anna" } }] },
});
const PARTS = [
  { database: 76, type: "PERSON", min: 2 },
  { database: 76, type: "EVENT", min: 1 },
];
const ENTRIES = [SALE, FIRM, PERSON].map(flatten);

let dataDir: string;
let mock: ReturnType<typeof installMockFetch> | undefined;
beforeEach(() => void (dataDir = mkdtempSync(join(tmpdir(), "agorha-"))));
afterEach(() => {
  mock?.restore();
  mock = undefined;
  rmSync(dataDir, { recursive: true, force: true });
});
const ctx = (): Ctx => ({ env: { dataDir } as AnkaiEnv, signal: noSignal });
const keep = (fetchedAt = new Date().toISOString()) => writeFileSync(join(dataDir, AGORHA_FILE), JSON.stringify({ fetchedAt, entries: ENTRIES }));
const found = (query: string) => searchAgorha(ENTRIES, query).map((h) => [h.notice.id!.at(-1), h.place]);

describe("AGORHA", () => {
  it("flattens an entry: no HTML, no editors, dates and uncertain dates in German", () => {
    const person = flatten(PERSON);
    expect(person).toMatchObject({
      names: "Anna Müster | Anna Beispiel (nom de naissance)",
      birth: "05.07.1901, Ulm",
      death: "nach 1950",
      addresses: "1 rue de l'Essai, 75001 Paris (privat, 1937 bis um 1940)",
      activity: "1930, marchand d'art, galeriste, Galerie Probe, Francfort-sur-le-Main",
      biography: "Elle quitte Francfort en 1937. Otto Klein la cite.",
      references: "Schreiber, Eva, Un livre, Berlin 2001: p. 7",
    });
    expect(JSON.stringify(person)).not.toMatch(/Redakteurin|http:\/\/x/);
    expect(flatten(SALE)).toMatchObject({ title: "Collections / diverses", dates: "03.1941", place: "Nice" });
    expect(flatten(FIRM)).toMatchObject({ links: "lien commercial: Müster, Anna: Achat à Klein", online: "https://probe.invalid" });
  });

  it("puts an entry's own name first, then the people in it, and does not join names across a list", () => {
    expect(found("Anna Müster")).toEqual([["1", "Name"], ["2", "Beteiligte"], ["3", "Geschäfts- und andere Beziehungen"]]);
    expect(found("Muester")).toEqual(found("Müster"));
    expect(found("Anna Beispiel")).toEqual([["1", "Name"]]);
    expect(found("Köln")).toEqual([["2", "Beteiligte"]]);
    expect(found("Frankfurt")).toEqual([["1", "Lebensweg, Geschichte"]]);
    expect(found("Eva Schreiber")).toEqual([["1", "Archivalien, Literatur, Links"]]);
    // "Cologne | vendeur: Müster" are neighbours only on paper.
    expect(found("Cologne Müster")).toEqual([["2", undefined]]);
    expect(found("RAMA")).toEqual([]);
    expect(found("Xqzvwrtpl")).toEqual([]);
  });

  it("tells person, sale and firm apart, with roles in German, and pages", async () => {
    keep();
    const first = await agorhaAdapter.search({ name: "Müster", limit: 2 }, ctx());
    expect(first).toMatchObject({ total: 3, cursor: "2" });
    const [person, sale] = first.records;
    expect(person).toMatchObject({ personName: "Müster, Anna", birth: { date: "05.07.1901", place: "Ulm" }, death: { date: "nach 1950" }, landingUrl: `https://agorha.inha.fr/ark:/54721/${uuid(1)}`, documentType: "Person, Kunstmarkt im besetzten Frankreich 1940-1945" });
    expect(sale).toMatchObject({ matchedIn: "details", date: "03.1941", personName: undefined });
    expect(sale!.facts).toContainEqual({ label: "Beteiligte", value: "Käufer: Klein, Otto (1880 - 1950), Cologne; Verkäufer: Müster, Anna (05/07/1901 - ), Paris; rôle nouveau: Maison Essai" });
    expect(sale!.facts!.some((f) => f.label.startsWith("Fundstelle"))).toBe(false);
    const { records: [firm], cursor } = await agorhaAdapter.search({ name: "Müster", limit: 2, cursor: "2" }, ctx());
    expect(cursor).toBeUndefined();
    expect(firm).toMatchObject({ date: undefined, documentType: "Firma oder Einrichtung, Kunstmarkt im besetzten Frankreich 1940-1945" });
    expect(firm!.facts).toContainEqual({ label: "Bestehen", value: "1904" });
    expect((await agorhaAdapter.search({ name: "Cologne Müster", limit: 2 }, ctx())).note).toMatch(/in 1 davon .* verstreut/);
  });

  it("follows the token, and never replaces an old copy with a short answer", async () => {
    mock = installMockFetch([
      { match: "token=weiter", body: { notices: [FIRM] } },
      { match: "noticeType=PERSON", body: { notices: [PERSON], token: "weiter" } },
      { match: "noticeType=EVENT", body: { notices: [SALE] } },
    ]);
    const copy = await refreshAgorha(dataDir, noSignal, PARTS);
    expect(copy.entries.map((e) => e.title)).toEqual(["Müster, Anna", "Galerie Probe", "Collections / diverses"]);
    expect(mock.calls[1]!.url).toBe(`${AGORHA_EXPORT}?noticeType=PERSON&database=76&token=weiter`);

    rmSync(join(dataDir, AGORHA_FILE));
    await expect(agorhaAdapter.search({ name: "Müster", limit: 2 }, ctx())).rejects.toMatchObject({ state: "unreachable" });
    keep("2020-01-01T00:00:00Z");
    const before = readFileSync(join(dataDir, AGORHA_FILE), "utf8");
    const old = await agorhaAdapter.search({ name: "Müster", limit: 2 }, ctx());
    expect(old.total).toBe(3);
    expect(old.note).toMatch(/Tage alt, Erneuern gescheitert: AGORHA: nur 2 Einträge/);
    expect(readFileSync(join(dataDir, AGORHA_FILE), "utf8")).toBe(before);
    expect(loadAgorha(join(dataDir, "none"))).toBeUndefined();
  });

  it("reads a whole entry from the copy", async () => {
    keep();
    const page = await readEntryPage(`https://agorha.inha.fr/ark:/54721/${uuid(2)}`, ctx());
    expect(page).toMatchObject({ title: "Collections / diverses", route: "lokale Kopie" });
    expect(page.text).toContain("- Verkäufer: Müster, Anna");
    expect(page.text).toContain("CC BY 4.0");
    await expect(readEntryPage(`https://agorha.inha.fr/ark:/54721/${uuid(9)}`, ctx())).rejects.toThrow(/zwei geladenen Datenbanken/);
    await expect(readEntryPage("https://agorha.inha.fr/detail/197", ctx())).rejects.toThrow(/keinen Eintrag/);
  });
});
