import { afterEach, describe, expect, it } from "vitest";
import { ushmmAdapter, ushmmRecord } from "../../.claude/skills/archivsuche/ankai/adapters/ushmm";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented entries with the fields of the catalogue.
const PAPERS = { id: "irn1", title_display: "Erna M&uuml;ster papers", record_type: ["Document"], display_date: ["1938-1939"], accession_number_display: ["2099.1"], language_facet: ["German", "English"], subject_topic_facet: ["Diaries.", "Müster, Erna."], fnd_type: ["Archival Finding Aid"], acq_credit: ["Gift of Erna Müster"] };
const TALK = { id: "irn2", title_display: "Oral history interview with Ida Musterheim", record_type: ["Oral History"], rg_number_display: ["RG-99.1"], accession_number_display: ["2099.2"], ttxplain_type: ["TTXPLAIN", "TTXPLAIN"] };
const json = { "content-type": "application/json" };
const page = (total: number, ...docs: unknown[]) => JSON.stringify({ response: { docs, pages: { total_count: total } } });

const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());
const answer = (match: string, body: string) => void (mock = installMockFetch([{ match, body, headers: json }]));

describe("US Holocaust Memorial Museum", () => {
  it("names kind, date, reference and the subjects that fit the name first", () => {
    const papers = ushmmRecord(PAPERS, "Muester");
    expect(papers).toMatchObject({ title: "Erna Müster papers", documentType: "Dokumente", date: "1938-1939", reference: "2099.1", landingUrl: "https://collections.ushmm.org/search/catalog/irn1" });
    expect(papers.matchedIn).toBeUndefined();
    expect(papers.personName).toBeUndefined();
    expect(papers.facts).toEqual([
      { label: "Schlagworte", value: "Müster, Erna; Diaries" },
      { label: "Sprache", value: "German; English" },
      { label: "Findmittel", value: "PDF im Eintrag" },
      { label: "Nachweis", value: "Gift of Erna Müster" },
    ]);
  });

  it("marks a hit by word stem or in the text as such", () => {
    expect(ushmmRecord(TALK, "Muster")).toMatchObject({ matchedIn: "details", documentType: "Interview", reference: "RG-99.1", facts: [{ label: "Abschrift", value: "ja, `seite` liest sie mit" }] });
  });

  it("pages by number and begins within a page when the limit has changed", async () => {
    answer("catalog.json", page(25, PAPERS, TALK, PAPERS, TALK));
    const res = await ushmmAdapter.search({ name: "Müster, Erna", limit: 4, cursor: "10" }, ctx());
    const asked = new URL(String(mock!.calls[0]!.url)).searchParams;
    expect([asked.get("q"), asked.get("page"), asked.get("per_page")]).toEqual(["Müster Erna", "3", "4"]);
    expect(res.records.map((r) => r.sourceId)).toEqual(["irn1", "irn2"]);
    expect(res).toMatchObject({ total: 25, cursor: "12" });
  });

  it("tells no hits from an answer it cannot read", async () => {
    answer("catalog.json", page(0));
    expect(await ushmmAdapter.search({ name: "Xqz", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0, cursor: undefined });
    mock!.restore();
    answer("catalog.json", page(7));
    await expect(ushmmAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    mock!.restore();
    answer("catalog.json", "{}");
    await expect(ushmmAdapter.search({ name: "Muster", limit: 5 }, ctx())).rejects.toThrow(/ohne Trefferliste/);
  });

  it("reads the story and the transcript, the written one before the machine's, and repeats nothing", async () => {
    answer("/search/catalog/irn2.json", JSON.stringify({ response: { document: { ...TALK, interviewee: ["Ida Musterheim"], interview_summary: "Born in <i>Frankfurt</i>.", conditions_access: ["Open"], rights_condition_access: ["Open"], fnd_content_web: ["My aunt Erna Müster had a shop."], ttxplain_content_web: ["my ant erna"] } } }));
    const entry = await readEntryPage("https://collections.ushmm.org/search/catalog/irn2", ctx(), "Erna Müster");
    expect(entry.text).toBe("Befragt: Ida Musterheim\nZusammenfassung: Born in Frankfurt .\nZugang: Open\nZugangsnummer: 2099.2\nAbschrift oder Findmittel:\nMy aunt Erna Müster had a shop.");
    expect(entry.passages).toHaveLength(1);
    await expect(readEntryPage("https://collections.ushmm.org/search/?q=x", ctx())).rejects.toThrow(/keinen Eintrag/);
  });
});
