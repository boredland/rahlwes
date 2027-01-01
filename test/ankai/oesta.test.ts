import { afterEach, describe, expect, it } from "vitest";
import { oestaAdapter, oestaText, parseFeed, unitRecord } from "../../.claude/skills/archivsuche/ankai/adapters/oesta";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented units in the shape of the feed.
const LEVEL = "Akt (Sammelakt, Grundzl., Konvolut, Dossier, File)";
const item = (id: number, title: string, description: string, extra = "") =>
  `<item><link>https://www.archivinformationssystem.at//detail.aspx?id=${id}</link><category>${LEVEL}</category><title>${title}</title><description>${description}</description>${extra}</item>`;
const feed = (total: number, ...items: string[]) =>
  `<?xml version="1.0"?><rss xmlns:a10="http://www.w3.org/2005/Atom" version="2.0"><channel xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"><title>Query OpenSearch</title><opensearch:totalResults>${total}</opensearch:totalResults>${items.join("")}</channel></rss>`;
const DECLARATION = item(1, "Müster, Ida, 01.02.1880", `AT-OeStA/AdR Finanzen VVSt VA 1.234 Müster Ida   Müster, Ida, 01.02.1880, 1938-1945 (${LEVEL})`);
const COURT = item(2, "Musterin contra Beispiel &amp; Söhne; Appellation", `AT-OeStA/HHStA RHR Judicialia 1-2   Musterin contra Beispiel &amp; Söhne; Appellation, 1697.01.15-1706.01.19 (${LEVEL})`, '<enclosure url="https://x/getImage.aspx" />');
const CUT = item(3, "Prüfung und Ernennung, Teil A", "AT-OeStA/HHStA AR 3   Prüfung und Ernennung, Teil A, 1885 (Akt (Samm");
const ERROR = "<item><title>Error</title><description>Error executing open search query.</description></item>";
const PAGE = `<table><tr><td class="veXDetailAttributLabel" valign="top">Titel:</td><td class="veXDetailAttributValue" valign="top">Müster, Ida, 01.02.1880</td></tr>
<tr><td class="veXDetailAttributLabel">Betreff:</td><td class="veXDetailAttributValue">Verm&#246;gensanmeldung</td></tr>
<tr><td class="veXDetailAttributLabel">Verwandte Verzeichnungseinheiten:</td><td class="veXDetailAttributValue">keine</td></tr>
<tr><td class="veXDetailAttributLabel">URL:</td><td class="veXDetailAttributValue archivePlanContext">https://x</td></tr></table>`;

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());
const answer = (body: string) => void (mock = installMockFetch([{ match: "archivinformationssystem.at", body }]));

describe("Österreichisches Staatsarchiv", () => {
  it("reads reference, date and person out of the feed", () => {
    const [ida, court, cut] = parseFeed(feed(3, DECLARATION, COURT, CUT)).units.map((u) => unitRecord(u, "Muester"));
    expect(ida).toMatchObject({ personName: "Müster, Ida", birth: { date: "01.02.1880" }, date: "1938-1945", reference: "AT-OeStA/AdR Finanzen VVSt VA 1.234 Müster Ida", documentType: "Vermögensanmeldung (Vermögensverkehrsstelle)", landingUrl: "https://www.archivinformationssystem.at/detail.aspx?ID=1" });
    expect(ida!.matchedIn).toBeUndefined();
    expect(court).toMatchObject({ title: "Musterin contra Beispiel & Söhne; Appellation", date: "15.01.1697-19.01.1706", documentType: "Akt", facts: [{ label: "Digitalisat", value: "Bild im Eintrag" }] });
    expect(court!.personName).toBeUndefined();
    expect(unitRecord({ id: "6", title: "Muster-Beispiel, Marie, Dr., 03.04.1908", level: LEVEL, reference: "AT-OeStA/AdR Finanzen BMF 2Rep AHF 1.2 Muster-Beispiel Marie", scanned: false }, "Muster")).toMatchObject({ personName: "Muster-Beispiel, Marie", birth: { date: "03.04.1908" }, documentType: "Akt des Alten Hilfsfonds" });
    expect(cut).toMatchObject({ date: "1885", matchedIn: "details" });
  });

  it("is not misled by a name inside the reference or a title longer than the description", () => {
    const same = item(4, "Müster, Karl", `AT-OeStA/KA Pers Müster, Karl 382   Müster, Karl, 1904.06-1904.07 (${LEVEL})`);
    const long = item(5, "Müster contra Beispiel wegen Schulden", "AT-OeStA/HHStA RHR 5   Müster contra Beis");
    const [karl, court] = parseFeed(feed(2, same, long)).units;
    expect(karl).toMatchObject({ reference: "AT-OeStA/KA Pers Müster, Karl 382", date: "06.1904-07.1904" });
    expect(court).toMatchObject({ reference: "AT-OeStA/HHStA RHR 5", date: undefined });
  });

  it("takes the archive's error for an error, not for a hit", async () => {
    answer(feed(1, ERROR));
    await expect(oestaAdapter.search({ name: "Müster", limit: 5 }, ctx())).rejects.toThrow(/zu viele Treffer/);
    expect(() => parseFeed("<html>Wartung</html>")).toThrow(/ohne Trefferzahl/);
    expect(() => parseFeed(feed(0))).not.toThrow();
  });

  it("does not call a count without entries empty, and no hits are no hits", async () => {
    answer(feed(7));
    await expect(oestaAdapter.search({ name: "Müster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    mock!.restore();
    answer(feed(0));
    expect(await oestaAdapter.search({ name: "Müster", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0, cursor: undefined });
  });

  it("splits a double name and continues after the last hit shown", async () => {
    answer(feed(9, DECLARATION, COURT, CUT));
    const page = await oestaAdapter.search({ name: "Meyer-Müster, Ida", limit: 2, cursor: "4" }, ctx());
    const asked = new URL(String(mock!.calls[0]!.url));
    expect([asked.searchParams.get("q"), asked.searchParams.get("si")]).toEqual(["Meyer Müster Ida", "5"]);
    expect(page.records).toHaveLength(2);
    expect(page.cursor).toBe("6");
  });

  it("reads one unit's page", async () => {
    answer(PAGE);
    expect(await readEntryPage("https://www.archivinformationssystem.at/detail.aspx?ID=1", ctx())).toMatchObject({ title: "Müster, Ida, 01.02.1880", text: "Titel: Müster, Ida, 01.02.1880\nBetreff: Vermögensanmeldung" });
    expect(() => oestaText("<html></html>")).toThrow(/kein lesbarer Eintrag/);
  });
});
