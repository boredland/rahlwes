import { afterEach, describe, expect, it } from "vitest";
import { cjhAdapter, cjhQuery } from "../../.claude/skills/archivsuche/ankai/adapters/cjh";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented records.
const collection = {
  pnx: {
    control: { recordid: ["CJH_ALEPH000000001"] },
    display: {
      type: ["archival materials"], title: ["Familie Probe Sammlung"], creator: ["Probe (Family)"], creationdate: ["1900-1950"],
      lds01: ["LBI"], lds03: ["AR 1"], description: ["Briefe. Genannt werden: Beispiel, Otto; Müller, Anna; Muster, Ida."],
      subject: ["Probe, Karl -- 1881-1960", "Frankfurt am Main (Germany)"], lds02: ["Karl Probe wurde 1881 geboren."], lds10: ["Nur mit Anmeldung."],
    },
    links: { linktofa: ["$$Uhttp://digital.example/fa?pid=1$$DFinding aid"], linktorsrc: ["$$Uhttp://archive.example/stream/x$$DDigital form"] },
  },
};
const book = { pnx: { control: { recordid: ["CJH_ALEPH000000002"] }, display: { type: ["book"], title: ["Anna Mueller : ein Leben"], lds01: ["YIVO"] } } };
const answer = (docs: unknown[], total: number) =>
  JSON.stringify({ info: { total }, docs, facets: [{ name: "library", values: [{ value: "YIVO", count: 1 }, { value: "LBI", count: 4 }] }, { name: "rtype", values: [{ value: "mxs", count: 4 }, { value: "bks", count: 1 }] }] });
const token = { match: "guestJwt", body: '"tok"' };
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("Center for Jewish History", () => {
  it("asks for the name as a phrase, both ways round and in each spelling", () => {
    expect(cjhQuery("Müller, Anna").split(";").sort()).toEqual(
      ['any,contains,"anna mueller",OR', 'any,contains,"anna müller",OR', 'any,contains,"mueller anna",AND', 'any,contains,"müller anna",OR'].sort(),
    );
    expect(cjhQuery("Anna Müller").split(";")).toHaveLength(4);
    expect(cjhQuery("Probe")).toBe('any,contains,"probe",AND');
  });

  it("tells a name in the title from one in the description, with the counts and the next page", async () => {
    mock = installMockFetch([token, { match: "/v1/pnxs?", body: answer([collection, book], 5) }]);
    const r = await cjhAdapter.search({ name: "Müller, Anna", limit: 2, archive: "lbi" }, ctx());
    expect(mock.calls).toHaveLength(2);
    expect(new URL(mock.calls[1]!.url).searchParams.get("qInclude")).toBe("facet_library,exact,LBI");
    expect(r).toMatchObject({ total: 5, cursor: "2", note: "Archivbestände 4, Bücher 1; nur Leo Baeck Institute" });
    expect(r.records[0]).toMatchObject({ documentType: "Archivbestand", reference: "AR 1", matchedIn: "details" });
    expect(Object.fromEntries(r.records[0]!.facts!.map((f) => [f.label, f.value]))).toMatchObject({
      "Fundstelle (Beschreibung)": expect.stringContaining("Müller, Anna"),
      Digitalisat: "http://archive.example/stream/x",
      Findbuch: "http://digital.example/fa?pid=1",
    });
    expect(r.records[1]!.matchedIn).toBeUndefined();
    expect(r.records[1]!.holdingInstitution).toContain("YIVO Institute");
  });

  it("names the persons of a record and lists the houses", async () => {
    mock = installMockFetch([token, { match: "/v1/pnxs?", body: answer([collection], 1) }]);
    const r = await cjhAdapter.search({ name: "Karl Probe", limit: 5, archive: "ISG" }, ctx());
    expect(new URL(mock.calls[1]!.url).searchParams.has("qInclude")).toBe(false);
    expect(r.note).toBe("Archivbestände 4, Bücher 1; LBI 4, YIVO 1");
    expect(r.cursor).toBeUndefined();
    await cjhAdapter.search({ name: "Karl Probe", limit: 5, cursor: "5" }, ctx());
    expect(mock.calls.filter((c) => c.url.includes("/pnxs?")).map((c) => new URL(c.url).searchParams.get("offset"))).toEqual(["0", "5"]);
    expect(r.records[0]!.facts![0]).toEqual({ label: "Genannt als", value: "Probe, Karl, 1881-1960" });
  });

  it("explains no hits for a full name, and does not take a failure for none", async () => {
    mock = installMockFetch([token, { match: "/v1/pnxs?", body: JSON.stringify({ info: { total: 0 }, docs: [] }) }]);
    expect(await cjhAdapter.search({ name: "Karl Probe", limit: 5 }, ctx())).toMatchObject({ records: [], total: 0, note: expect.stringContaining("Wortfolge") });
    mock.restore();
    mock = installMockFetch([token, { match: "/v1/pnxs?", body: "{}" }]);
    await expect(cjhAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/Trefferzahl/);
    mock.restore();
    mock = installMockFetch([{ match: "guestJwt", body: "", status: 503 }]);
    await expect(cjhAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/503/);
  });

  it("reads one entry with its notes, from either address", async () => {
    mock = installMockFetch([token, { match: "/pnxs/L/CJH_ALEPH000000001", body: JSON.stringify(collection) }]);
    for (const url of ["https://links.cjh.org/primo/lbi/CJH_ALEPH000000001", "https://search.cjh.org/primo-explore/fulldisplay?docid=CJH_ALEPH000000001&vid=CJH"]) {
      const page = await readEntryPage(url, ctx());
      expect(page.title).toBe("Familie Probe Sammlung");
      expect(page.text).toContain("Zur Person oder Familie: Karl Probe wurde 1881 geboren.");
      expect(page.text).toContain("Zugang und Nutzung: Nur mit Anmeldung.");
      expect(page.text).toContain("Findbuch: http://digital.example/fa?pid=1");
    }
    await expect(readEntryPage("https://search.cjh.org/primo-explore/search", ctx())).rejects.toThrow(/zeigt auf keinen Eintrag/);
  });
});
