import { afterEach, describe, expect, it, vi } from "vitest";
import { oorlogsbronnenAdapter } from "../../.claude/skills/archivsuche/ankai/adapters/oorlogsbronnen";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { noSignal } from "./helpers/mock-fetch";

const ctx: Ctx = { env: {} as AnkaiEnv, signal: noSignal };
const ARK = "https://n2t.net/ark:/59857/p";
const table = (rows: Record<string, string>[]) => ({ head: {}, results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, value]) => [k, { type: "literal", value }]))) } });

/** Answers each of the three kinds of query; `totals` in the order the counts are asked. */
function endpoint(totals: (string | undefined)[], people: Record<string, string>[], rows: Record<string, string>[] = []) {
  const queries: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const query = (init.body as URLSearchParams).get("query")!;
    queries.push(query);
    if (query.includes("COUNT(")) {
      const total = totals.shift();
      return Response.json(table(total ? [{ total }] : [{}]));
    }
    return Response.json(table(query.includes("VALUES ?p") ? rows : people));
  });
  return queries;
}
afterEach(() => vi.unstubAllGlobals());

describe("Oorlogsbronnen", () => {
  it("puts one person together from several sources", async () => {
    const p = `${ARK}aaaa-1`;
    const row = (k: string, v: string, u?: string) => ({ p, k, v, ...(u ? { u } : {}) });
    endpoint(["3"], [{ p, name: "Jan Muster", rank: "0" }], [
      row("birthDate", "1900-01-02"), row("birthPlace", "Frankfurt am Main"), row("deathPlace", "onbekend"),
      row("address", "amsterdam"), row("address", "Amsterdam"), row("spouse", "Erna Muster-Beispiel"), row("topic", "Kamp Westerbork"),
      row("about", "<p>Jan &amp; Erna</p><p>Bron: Archief</p>"), row("source", "Kaarten", "https://example.org/1"), row("source", "Lijst"),
      { p: `${ARK}other`, k: "spouse", v: "Someone else" },
    ]);
    const res = await oorlogsbronnenAdapter.search({ name: "Jan Muster", limit: 1 }, ctx);
    expect(res).toMatchObject({ total: 3, cursor: "name:1", note: undefined });
    expect(res.records[0]).toMatchObject({
      sourceId: "aaaa-1", personName: "Jan Muster", role: "unknown", birth: { date: "1900-01-02", place: "Frankfurt am Main" }, death: undefined,
      preview: "Jan & Erna Bron: Archief", landingUrl: "https://www.oorlogsbronnen.nl/tijdlijn/aaaa-1",
      facts: [{ label: "Adresse", value: "amsterdam" }, { label: "Ehe", value: "Erna Muster-Beispiel" }, { label: "Themen", value: "Kamp Westerbork" }, { label: "Quellen", value: "Kaarten: https://example.org/1 | Lijst" }],
    });
  });

  it("asks for every spelling and lets nothing else into the query", async () => {
    const queries = endpoint(["0"], []);
    await oorlogsbronnenAdapter.search({ name: 'Müller") }', limit: 5, cursor: "name:10" }, ctx);
    expect(queries[0]).toMatch(/\(müller\|muller\|mueller\)/);
    expect(queries[1]).toContain("LIMIT 5 OFFSET 10");
    expect(queries.join("")).not.toMatch(/müller"/i);
    const short = endpoint(["0"], []);
    await oorlogsbronnenAdapter.search({ name: "May", limit: 5 }, ctx);
    expect(short[0]).toContain('(may)($|[^\\\\p{L}])"');
  });

  it("looks for the place only when no name has all words, and says so", async () => {
    const queries = endpoint(["0", "2"], [{ p: `${ARK}b`, name: "Erna Muster", rank: "2" }]);
    const res = await oorlogsbronnenAdapter.search({ name: "Muster Frankfurt", limit: 1 }, ctx);
    expect(res).toMatchObject({ total: 2, cursor: "ort:1", note: expect.stringContaining("Geburtsort") });
    expect(queries[2]).toContain("schema:birthPlace");
    const next = endpoint(["2"], [{ p: `${ARK}c`, name: "Ida Muster", rank: "2" }]);
    expect((await oorlogsbronnenAdapter.search({ name: "Muster Frankfurt", limit: 1, cursor: "ort:1" }, ctx)).cursor).toBeUndefined();
    expect(next[0]).toContain("schema:birthPlace");
  });

  it("tells no hits from an answer it cannot read", async () => {
    expect(endpoint(["0"], [])).toEqual([]);
    expect(await oorlogsbronnenAdapter.search({ name: "Xqzvwrtpl", limit: 5 }, ctx)).toMatchObject({ total: 0, records: [], cursor: undefined });
    endpoint([undefined], []);
    await expect(oorlogsbronnenAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/ohne Trefferzahl/);
    vi.stubGlobal("fetch", async () => new Response("busy", { status: 503 }));
    await expect(oorlogsbronnenAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/HTTP 503/);
    vi.stubGlobal("fetch", async () => Response.json({ exception: "timeout" }));
    await expect(oorlogsbronnenAdapter.search({ name: "Muster", limit: 5 }, ctx)).rejects.toThrow(/ohne Trefferliste/);
  });
});
