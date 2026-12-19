import { afterEach, describe, expect, it } from "vitest";
import * as lib from "../../.claude/skills/nsdap-kartei/lib.mjs";
import { karteiResult, type KarteiHelpers } from "../../.claude/skills/archivsuche/ankai/adapters/nsdap-kartei";
import { runSearch } from "../../.claude/skills/archivsuche/ankai/lib/search";
import { SourceUnavailable } from "../../.claude/skills/archivsuche/ankai/lib/unavailable";
import { providerCatalog } from "../../.claude/skills/archivsuche/ankai/providers";
import type { AnkaiEnv } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, type MockFetch } from "./helpers/mock-fetch";

let mock: MockFetch | undefined;
afterEach(() => mock?.restore());

const helpers = lib as unknown as KarteiHelpers;
const roll = { naId: "123", serie: "MFKL", nummer: "H0165" };
const card = "Herrchen\nGustav\nFrankfurt\n5576476\n18.3.07";

describe("NSDAP-Kartei in the archive search", () => {
  it("is in the catalogue, marked as on request only", () => {
    expect(providerCatalog.find((p) => p.id === "nsdap-kartei")).toMatchObject({ kind: "records", onRequestOnly: true });
  });

  it("never runs in a search over all sources", async () => {
    // Every request fails offline; what matters is which sources were asked at all.
    mock = installMockFetch([]);
    const env = { store: { count: () => 0, search: () => ({ records: [], total: 0 }) } } as unknown as AnkaiEnv;
    const all = await runSearch({ name: "Herrchen", timeoutMs: 2000 }, env);
    expect(Object.keys(all.perSource)).not.toContain("nsdap-kartei");
    expect(Object.keys(all.perSource).length).toBeGreaterThan(5);
  });

  it("maps cards whose first name fits and counts the others in the note", () => {
    const res = karteiResult(
      [
        {
          serie: "MFKL",
          complete: true,
          matches: [
            { gelesen: "Herrchen Gustav", score: 1, vorname: 1, roll, seite: 36, karte: 1, karten: 2, text: card },
            { gelesen: "Herrchen Knol", score: 0.8, vorname: 0.2, roll, seite: 37, text: "Herrchen Knol" },
          ],
        },
        { serie: "MFOK", error: "NARA nicht erreichbar" },
      ],
      10,
      helpers,
    );
    expect(res.records).toHaveLength(1);
    expect(res.records[0]).toMatchObject({
      source: "nsdap-kartei",
      sourceId: "123:36:1",
      personName: "Herrchen Gustav",
      reference: "A3340-MFKL-H0165, Seite 36, Karte 1 von 2",
      landingUrl: helpers.catalogLink("123", 36),
    });
    expect(res.note).toContain("NICHT gelesen");
    expect(res.note).toContain("1 Karten mit ähnlichem Nachnamen");
  });

  it("is unreachable when neither file could be read, never 'no hits'", () => {
    expect(() =>
      karteiResult([{ serie: "MFKL", error: "x" }, { serie: "MFOK", error: "y" }], 10, helpers),
    ).toThrow(SourceUnavailable);
  });
});
