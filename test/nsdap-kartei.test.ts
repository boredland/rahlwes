import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import * as k from "../.claude/skills/nsdap-kartei/lib.mjs";

/**
 * The `nsdap-kartei` skill without the network. The fixtures are NARA's own OCR text of
 * real pages (catalog.archives.gov/proxy/extractedText), so the parsers are tested against
 * the errors NARA actually makes, not against tidy invented cards.
 */
const fixture = (name: string): string[] =>
  JSON.parse(readFileSync(new URL(`./fixtures/nsdap-kartei/${name}.json`, import.meta.url), "utf8"));
const run = promisify(execFile);
const script = fileURLToPath(new URL("../.claude/skills/nsdap-kartei/kartei.mjs", import.meta.url));

describe("names", () => {
  it("folds umlauts the way the cards are filed", () => {
    expect(k.fold("Müller")).toBe("muller");
    expect(k.fold("Krautkrämer")).toBe("krautkramer");
    expect(k.variants("Mueller")).toContain("muller");
  });

  it("repairs the Fraktur I that NARA reads as F, L or J", () => {
    expect(k.nameKey("Fsebarth")).toBe("isebarth");
    expect(k.nameKey("Lsebarth")).toBe("isebarth");
    expect(k.nameKey("Jsecke")).toBe("isecke");
    expect(k.nameKey("Frebs")).toBe("frebs");
    expect(k.nameKey("Fleischer")).toBe("fleischer");
  });

  it("codes German homophones alike", () => {
    expect(k.koelner("Meyer")).toBe(k.koelner("Maier"));
    expect(k.koelner("Hermann")).toBe(k.koelner("Herrmann"));
    expect(k.koelner("Herrchen")).not.toBe(k.koelner("Herrmann"));
  });

  it("matches NARA's misreadings but not names that only sound alike after a vowel", () => {
    expect(k.similarity("Zwanzig", "Zwanzig")).toBe(1);
    expect(k.similarity("Zwanzig", "Ywanzig")).toBeGreaterThanOrEqual(0.7);
    expect(k.similarity("Zwanzig", "Zwansig")).toBeGreaterThanOrEqual(0.7);
    expect(k.similarity("Herrchen", "Origon")).toBe(0);
    expect(k.similarity("Krebs", "Kraus")).toBe(0);
  });

  it("splits a query into surname and first name", () => {
    expect(k.parseQuery("Herrchen, Gustav")).toEqual({ nachname: "Herrchen", vorname: "Gustav" });
    expect(k.parseQuery("Karl Zwanzig")).toEqual({ nachname: "Zwanzig", vorname: "Karl" });
    expect(k.parseQuery("Erwin von Aaken")).toEqual({ nachname: "von Aaken", vorname: "Erwin" });
    expect(k.parseQuery("Isebarth")).toEqual({ nachname: "Isebarth" });
  });
});

describe("pages and cards", () => {
  const [page20] = fixture("mfok-z0097-s20");

  it("classifies leader, back and front pages", () => {
    expect(k.classifyPage("")).toBe("blank");
    expect(k.classifyPage("Mikrofilm - Center\nMIK\nWolf-Dietrich Klein\nDIN 1675")).toBe("agency");
    expect(
      k.classifyPage("30. April 1941\nMonatsmeldg. Gau:\nMitgliedskarte ausgestellt am:\nLt. RL./\nvom\nWohnung:\nLaufschr. Nr.\nGau:"),
    ).toBe("back");
    expect(k.classifyPage(page20)).toBe("front");
  });

  it("keeps two people on one frame apart", () => {
    // MFOK Z0097 p. 20: two different Karl Zwanzig, born 15.8.95 and 12.3.99.
    const cards = k.splitCards(page20);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain("8071922");
    expect(cards[0]).not.toContain("7494367");
    expect(cards[1]).toContain("7494367");
    const hits = k.scorePage(page20, { nachname: "Zwanzig", vorname: "Karl" });
    expect(hits.map((h: { karte: number }) => h.karte)).toEqual([1, 2]);
  });

  it("reads fields and marks the guesses", () => {
    const [first, second] = k.splitCards(page20).map(k.readFields);
    expect(first.mitgliedsnummer).toEqual({ wert: "8071922", sicher: false });
    expect(first.geburtsdatum?.wert).toBe("15.8.95");
    expect(first.ortsgruppe?.wert).toBe("Wuppertal");
    expect(second.mitgliedsnummer).toEqual({ wert: "7494367", sicher: true });
    expect(second.geburtsdatum?.wert).toBe("12.3.99");
    expect(k.show(first.mitgliedsnummer)).toBe("[?] 8071922");
    expect(k.show(second.mitgliedsnummer)).toBe("7494367");
    expect(k.show(undefined)).toBe("–");
  });
});

describe("block keys", () => {
  it("finds the surname when the card puts the first name first", () => {
    // MFKL: "Name: Leo Trebs", "Name Karl Krebs", "Lorenz Krebs | Name:" …
    expect(k.blockKey(fixture("mfkl-l0060-krebs"))).toBe("krebs|leo");
  });

  it("reads through the misread Fraktur I at the start of a roll", () => {
    expect(k.blockKey(fixture("mfkl-k0011-anfang"))).toMatch(/^isebarth/);
  });

  it("keeps the Hermann/Herrmann group at Hermann", () => {
    expect(k.blockKey(fixture("mfok-h0095-hermann"))).toMatch(/^hermann/);
  });

  it("does not take a first name that runs through the whole block for the surname", () => {
    expect(k.blockKey(fixture("mfok-h0097-herrmann-guenter"))).toBe("herrmann|gunter");
  });

  it("gives up on blocks without cards", () => {
    expect(k.blockKey(["", "Mikrofilm-Center", "0002"])).toBeNull();
  });
});

describe("narrowing", () => {
  it("compares keys with surname, prefix and first name", () => {
    expect(k.compareKey("herrchen", "herr")).toBe(-1);
    expect(k.compareKey("herrchen", "herr*")).toBe(0);
    expect(k.compareKey("herrchen", "herrmann")).toBe(1);
    expect(k.compareKey("muller|anna", "muller|emil")).toBe(1);
    expect(k.compareKey("muller|anna", "muller|al*")).toBe(-1);
    expect(k.compareKey("muller", "muller|emil")).toBe(0);
    expect(k.queryKey({ nachname: "Müller", vorname: "Anna" })).toBe("muller|anna");
  });

  it("passes over a variant group in the second pass", () => {
    const group = k.koelner("herrmann");
    expect(k.compareKey("herrchen", "herrmann|heinz", { group })).toBe(-1);
    expect(k.compareKey("herrchen", "herre", { group })).toBe(1);
    expect(k.compareKey("herrmann", "herrmann", { group })).toBe(0);
  });

  it("finds the roll and the block by bisection, stepping over unreadable keys", async () => {
    const starts = ["aab", "baak", null, "krautkramer", "muller|anton", "muller|karl", "zwanzig"];
    const keyAt = async (i: number) => starts[i];
    expect(await k.findRoll(starts.length, keyAt, "krebs")).toBe(3);
    expect(await k.findRoll(starts.length, keyAt, "muller|emil")).toBe(4);
    expect(await k.findRoll(starts.length, keyAt, "zz")).toBe(6);
    expect(await k.findRoll(starts.length, keyAt, "a")).toBe(0);

    const blocks = ["kraus", "kraus*", null, "krebs|anna", "krebs|leo", "krebs|otto", "kremer"];
    expect(await k.findBlock(blocks.length, async (i: number) => blocks[i], "krebs|leo")).toBe(4);
    expect(await k.findBlock(blocks.length, async (i: number) => blocks[i], "krebs")).toBe(3);
  });

  it("orders rolls as filmed and builds NARA links", () => {
    const rolls = ["B0001", "A0101", "A0002", "O0078A", "O0078"].map((nummer) => ({ serie: "MFKL", nummer }));
    expect(rolls.sort(k.rollOrder).map((r: { nummer: string }) => r.nummer)).toEqual(["A0002", "A0101", "B0001", "O0078", "O0078A"]);
    expect(k.parseRollTitle("A3340-MFOK: Number Z0097")).toEqual({ serie: "MFOK", nummer: "Z0097" });
    expect(k.imageUrl({ serie: "MFOK", nummer: "Z0097" }, 20)).toBe(
      "https://catalog.archives.gov/medialz/dc-metro/rg-242/12044361/A3340-MFOK/A3340-MFOK-Z0097/A3340-MFOK-Z0097-00020.tif",
    );
    expect(k.catalogLink("604353063", 20)).toBe("https://catalog.archives.gov/id/604353063?objectPage=20");
  });
});

describe("command line", () => {
  it("prints its usage", async () => {
    const { stdout } = await run("node", [script, "--help"]);
    expect(stdout).toContain("kartei.mjs suche");
  });

  it("ships a complete roll list", () => {
    const lines = readFileSync(new URL("../.claude/skills/nsdap-kartei/rollen.tsv", import.meta.url), "utf8").trim().split("\n");
    expect(lines[0]).toBe("naId\tserie\tnummer");
    const series = lines.slice(1).map((l) => l.split("\t")[1]);
    expect(series.filter((s) => s === "MFOK").length).toBeGreaterThan(2000);
    expect(series.filter((s) => s === "MFKL").length).toBeGreaterThan(3000);
  });
});
