import { createHash, generateKeyPairSync, type X509Certificate } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { memorialShoahAdapter, parsePersons, personText } from "../../.claude/skills/archivsuche/ankai/adapters/memorial-shoah";
import { readEntryPage } from "../../.claude/skills/archivsuche/ankai/lib/entry-page";
import { refusal } from "../../.claude/skills/archivsuche/ankai/lib/lapsed-tls";
import type { AnkaiEnv, Ctx } from "../../.claude/skills/archivsuche/ankai/types";
import { installMockFetch, noSignal } from "./helpers/mock-fetch";

// Invented persons.
const SITE = "https://ressources.memorialdelashoah.org";
const person = (id: number, name: string, ...lines: string[]) =>
  `<div class="js-block-result-notice" id="div_notice_container_p_${id}"><h5 class="sid-infos-pers"><a href="notice.php?start=0">${name}</a></h5><ul>${lines.map((l) => `<li class="sid-infos-auteur">${l}</li>`).join("")}</ul></div>`;
const list = (count: number, ...rows: string[]) => `<h1>Résultats de la recherche (${count})</h1>${rows.join("")}`;
const html = { "content-type": "text/html" };
const ctx = (): Ctx => ({ env: {} as AnkaiEnv, signal: noSignal });
const asked = (i: number) => [...new URL(mock!.calls[i]!.url).searchParams].map(([k, v]) => `${k}=${v}`);

let mock: ReturnType<typeof installMockFetch> | undefined;
afterEach(() => mock?.restore());

describe("Mémorial de la Shoah", () => {
  it("tells deported persons from others, and reads birth, maiden name and convoy", () => {
    const { total, records } = parsePersons(list(3, person(1, "PROBE, Ida", "Née MUSTER", "01/02/1890", "à FRANKFURT", "Convoi n° 99"), person(2, "Probe, Jean", "à Paris"), person(3, "PROBE, Léa", "Convoi n° X")));
    expect(total).toBe(3);
    expect(records[0]).toMatchObject({
      title: "PROBE, Ida", role: "victim", birth: { date: "01.02.1890", place: "FRANKFURT" }, landingUrl: `${SITE}/notice.php?q=id:p_1`,
      facts: [{ label: "Geburtsname", value: "MUSTER" }, { label: "Deportation aus Frankreich", value: "Konvoi 99" }],
    });
    expect(records[1]).toMatchObject({ role: "unknown", birth: { place: "Paris" }, facts: [] });
    expect(records[2]!.facts![0]!.value).toBe("ja, Konvoi nicht genannt");
    expect(parsePersons(list(0))).toEqual({ total: 0, records: [] });
    expect(() => parsePersons("<p>Maintenance</p>")).toThrow(/Trefferzahl/);
  });

  it("asks once, with both spellings, the given name and the French name of the town", async () => {
    mock = installMockFetch([{ match: "/resultat.php", body: list(9, person(1, "MÜLLER, Hans")), headers: html }]);
    const r = await memorialShoahAdapter.search({ name: "Hans Müller", place: "Frankfurt am Main", limit: 1, cursor: "4" }, ctx());
    expect(mock.calls).toHaveLength(1);
    expect(asked(0)).toEqual(["type_rech=rap", "index[]=noms_tous", "value[]=müller OR mueller", "bool[]=AND", "index[]=prenoms_tous", "value[]=Hans", "naissances_tous=Frankfurt OR Francfort", "rows=1", "start=4"]);
    expect(r).toMatchObject({ total: 9, cursor: "5" });
    await memorialShoahAdapter.search({ name: "Muster Probe, Ida", limit: 1 }, ctx());
    expect(asked(1)).toContain("value[]=Muster Probe");
  });

  it("does not take a failure for no hits", async () => {
    mock = installMockFetch([{ match: "/resultat.php", body: list(9), headers: html }]);
    await expect(memorialShoahAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/ohne Einträge/);
    mock.restore();
    mock = installMockFetch([{ match: "/resultat.php", body: "", status: 503 }]);
    await expect(memorialShoahAdapter.search({ name: "Probe", limit: 5 }, ctx())).rejects.toThrow(/503/);
  });

  it("reads one person, unclosed fields included", async () => {
    const entry = `<h1>Ida PROBE</h1><div class="col bloc-contenu-bio-infos"><dl><dd>Ida PROBE</dd><dd>Elle habite Paris.</dd></dl></div><div class="x bloc-contenu-contact">Vous avez des questions ?</div>
      <h3 class="t">Déportation</h3><dl><dt>Prénom, nom : </dt><dd>Ida PROBE</dd><dt>Ville : </dt><dd>NICE   <dt>Pays : </dt><dd>FR</dd><dt>Date de départ du convoi : </dt><dd>04/11/1942</dd><dt class="source">(Source : </dt><dd>Liste originale)</dd></dl></div><!-- #sid-content -->Fuß`;
    mock = installMockFetch([{ match: "/notice.php", body: entry, headers: html }]);
    const page = await readEntryPage(`${SITE}/notice.php?q=id:p_1`, ctx());
    expect(page).toMatchObject({ title: "Ida PROBE", text: "Ida PROBE\nElle habite Paris.\n\n## Deportation\nName: Ida PROBE\nStadt: NICE\nLand: FR\nAbfahrt des Konvois: 04.11.1942\nQuelle: Liste originale" });
    await expect(readEntryPage(`${SITE}/resultat.php?q=x`, ctx())).rejects.toThrow(/zeigt auf keinen Personeneintrag/);
    expect(() => personText("<p>leer</p>")).toThrow(/lesbare Angaben/);
  });
});

describe("a lapsed certificate", () => {
  const { publicKey } = generateKeyPairSync("ed25519");
  const key = createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("base64");
  const cert = { publicKey, validTo: "Dec 30 23:59:59 2026 GMT", checkHost: (h: string) => (h === "a.example" ? h : undefined) } as unknown as X509Certificate;
  const base = { error: "CERT_HAS_EXPIRED", host: "a.example", cert, key, now: Date.parse("2027-01-02") };

  it("passes only when the date is the one fault and the key is known", () => {
    expect(refusal(base)).toBeUndefined();
    // Renewed between the two connections.
    expect(refusal({ ...base, error: undefined })).toBeUndefined();
    expect(refusal({ ...base, key: "anderer" })).toMatch(/Schlüssel/);
    expect(refusal({ ...base, host: "b.example" })).toMatch(/anderen Namen/);
    expect(refusal({ ...base, error: "SELF_SIGNED_CERT_IN_CHAIN" })).toBe("SELF_SIGNED_CERT_IN_CHAIN");
    expect(refusal({ ...base, cert: undefined })).toMatch(/kein Zertifikat/);
    expect(refusal({ ...base, now: Date.parse("2027-05-01") })).toMatch(/90 Tagen/);
  });
});
