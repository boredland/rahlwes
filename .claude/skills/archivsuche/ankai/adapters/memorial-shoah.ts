import { frenchTown } from "../lib/french-search.ts";
import { queryWords, wordings } from "../lib/fts.ts";
import { fetchLapsed } from "../lib/lapsed-tls.ts";
import { decodeEntities } from "../lib/xml.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

export const MEMORIAL_SITE = "https://ressources.memorialdelashoah.org";
/**
 * The certificate of this server ran out on 2026-12-30. It was checked on 2027-01-01 against its authority for a day before that, and the
 * valid new one of www.memorialdelashoah.org has the same key. Once the server is renewed this is not used any more.
 */
const KEY = "hWpwaXAfWsLGNSe19vEcl8u6Od/vIAnCKFkNvRUgFmM=";

const clean = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")).replace(/\s+/g, " ").trim();
const germanDate = (date: string) => date.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$1.$2.$3");

export function parsePersons(html: string): { total: number; records: ArchiveRecord[] } {
  const count = /Résultats de la recherche \(([\d\s]+)\)/.exec(html)?.[1];
  if (!count) throw new Error("Mémorial de la Shoah: Ergebnisseite ohne Trefferzahl (Aufbau geändert?)");
  const records = html.split('id="div_notice_container_').slice(1).flatMap((block): ArchiveRecord[] => {
    const id = /^p_\d+/.exec(block)?.[0];
    const name = clean(/<h5\b[^>]*>([\s\S]*?)<\/h5>/.exec(block)?.[1] ?? "");
    if (!id || !name) return [];
    const lines = [...block.matchAll(/<li class="sid-infos-auteur">([\s\S]*?)<\/li>/g)].map((m) => clean(m[1]!)).filter(Boolean);
    const line = (start: RegExp) => lines.find((l) => start.test(l))?.replace(start, "").trim();
    const born = lines.find((l) => /^\d\d\/\d\d\/\d{4}$|^\d{4}$/.test(l));
    const place = line(/^à /);
    const convoy = line(/^Convoi n°/);
    const maiden = line(/^Née? /);
    const facts: [string, string | undefined][] = [["Geburtsname", maiden], ["Deportation aus Frankreich", convoy && (/^\d/.test(convoy) ? `Konvoi ${convoy}` : "ja, Konvoi nicht genannt")]];
    return [{
      source: "memorial-shoah",
      sourceId: id,
      title: name,
      personName: name,
      role: convoy ? "victim" : "unknown",
      birth: born || place ? { date: born && germanDate(born), place } : undefined,
      documentType: "Personeneintrag",
      holdingInstitution: "Mémorial de la Shoah, Paris",
      landingUrl: `${MEMORIAL_SITE}/notice.php?q=id:${id}`,
      facts: facts.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    }];
  });
  return { total: Number(count.replace(/\s/g, "")), records };
}

const LABELS: Record<string, string> = {
  "Prénom, nom": "Name", "Noms rejetés": "Andere Namen", "Date de naissance": "Geburtsdatum", "Année de naissance": "Geburtsjahr", "Lieu de naissance": "Geburtsort",
  "Date de décès": "Todesdatum", "Année de décès": "Todesjahr", "Lieu de décès": "Todesort", Nationalité: "Nationalität", Profession: "Beruf", Adresse: "Adresse", Ville: "Stadt",
  "Département": "Département", Pays: "Land", "Numéro de convoi": "Konvoi", "Date de départ du convoi": "Abfahrt des Konvois", "Lieu de départ du convoi": "Abfahrtsort",
  "Camp de destination": "Ziel", "Emplacement sur le mur": "Platz auf der Mauer der Namen", "Lieu d'internement": "Internierungsort", "(Source": "Quelle",
  "Inscription sur le Mur des Noms": "Mauer der Namen", "Déportation": "Deportation", Internement: "Internierung", "Mention dans des photographies": "Auf Fotografien genannt",
};
const german = (label: string) => LABELS[label] ?? label;

/** Marks the start of a field without a label. */
const FIELD = "\u0001";

/** One person with everything the entry says; the site's markup leaves many `dd` open, so the text is cut at the labels. */
export function personText(html: string): { title?: string; text: string } {
  const from = html.indexOf("bloc-contenu-bio-infos");
  if (from < 0) throw new Error("Mémorial de la Shoah: Eintrag ohne lesbare Angaben (gibt es ihn noch, oder Aufbau geändert?)");
  const to = html.indexOf("<!-- #sid-content", from);
  const body = html
    .slice(html.indexOf(">", from) + 1, to < 0 ? undefined : to)
    .replace(/<(script|style|nav)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<div class="[^"]*bloc-contenu-contact"[\s\S]*?<\/div>/g, "")
    .replace(/<a\b[^>]*>\s*(?:Permalien|Lire plus)\s*<\/a>/g, "")
    .replace(/<a\b[^>]*href="(\/notice\.php\?q=id:\w+)"[^>]*>([\s\S]*?)<\/a>/g, (_, path: string, label: string) => `${label} (${MEMORIAL_SITE}${path})`)
    .replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g, (_, label: string) => `\n\n## ${german(clean(label))}\n`)
    .replace(/<dt\b[^>]*>([\s\S]*?)<\/dt>/g, (_, label: string) => `\n${german(clean(label).replace(/\s*:$/, ""))}: `)
    .replace(/(\nQuelle: [\s\S]*?)\)(?=\s*<\/dd>)/g, "$1")
    .replace(/(\nAdresse: (?:\s|<[^>]+>)*), /g, "$1")
    .replace(/<\/dd>\s*<dd/g, `</dd>\n${FIELD}<dd`)
    .replace(/<h5\b/g, "\n<h5");
  // Line breaks of the source inside a value are not breaks of the entry.
  const marked = body.split("\n").map(clean);
  const lines: string[] = [];
  for (const line of marked) {
    if (!line || line === FIELD) continue;
    if (line.startsWith(FIELD)) {
      lines.push(line.slice(1).trim());
      continue;
    }
    if (/^## /.test(line)) lines.push("", line);
    else if (/^[^:]{2,40}: /.test(`${line} `) || !lines.length || lines.at(-1)!.startsWith("## ") || lines.at(-1)!.endsWith(".")) lines.push(line);
    else lines[lines.length - 1] += ` ${line}`;
  }
  return {
    title: clean(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "") || undefined,
    text: lines.join("\n").replace(/\b(\d\d)\/(\d\d)\/(\d{4})\b/g, "$1.$2.$3").trim(),
  };
}

export async function memorialText(url: URL, signal: AbortSignal): Promise<{ title?: string; text: string }> {
  const q = url.searchParams.get("q") ?? "";
  if (url.pathname !== "/notice.php" || !/^(?:id:p_\d+|identifiant_origine:\(FRMEMSH\w+\))$/.test(q)) {
    throw new Error("Mémorial de la Shoah: die Adresse zeigt auf keinen Personeneintrag (…/notice.php?q=id:p_217014).");
  }
  return personText((await fetchLapsed(`${MEMORIAL_SITE}/notice.php?${new URLSearchParams({ q })}`, KEY, signal)).text);
}

/**
 * The persons in the database of the Mémorial de la Shoah, Paris: the Jews deported from France, those who died in French camps, and
 * others named in its holdings. `robots.txt` bars it; the owner allowed one result page per search on 2027-01-01.
 */
export const memorialShoahAdapter: ArchiveAdapter = {
  id: "memorial-shoah",
  label: "Mémorial de la Shoah, Paris (Deportierte aus Frankreich)",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    const name = (q.name ?? "").trim();
    const comma = name.indexOf(",");
    const words = queryWords(comma < 0 ? name : name.slice(0, comma));
    const given = comma < 0 ? words.splice(0, words.length - 1) : queryWords(name.slice(comma + 1));
    if (!words.length) return { records: [] };
    // Several words must all stand in the surname; joined with OR they would not.
    const surname = words.length === 1 ? wordings(words[0]!).join(" OR ") : words.join(" ");
    const town = queryWords(q.place ?? "")[0];
    const offset = Number(q.cursor) || 0;
    const params = new URLSearchParams([["type_rech", "rap"], ["index[]", "noms_tous"], ["value[]", surname]]);
    if (given.length) for (const [k, v] of [["bool[]", "AND"], ["index[]", "prenoms_tous"], ["value[]", given[0]!]] as const) params.append(k, v);
    if (town) params.append("naissances_tous", [...new Set([town, frenchTown(town) ?? town])].join(" OR "));
    params.append("rows", String(q.limit));
    params.append("start", String(offset));
    const { text, lapsed } = await fetchLapsed(`${MEMORIAL_SITE}/resultat.php?${params}`, KEY, ctx.signal);
    const { total, records } = parsePersons(text);
    if (total > offset && !records.length) throw new Error("Mémorial de la Shoah: Trefferzahl ohne Einträge (Aufbau geändert?)");
    const next = offset + records.length;
    return {
      records,
      total,
      cursor: records.length && next < total ? String(next) : undefined,
      note: [
        given.length ? `Vorname „${given[0]}“; die Listen nennen auch französische Formen (Jean für Hans)` : "",
        q.years ? "--jahre wirkt hier nicht" : "",
        lapsed ? "Zertifikat der Website abgelaufen, am bekannten Schlüssel erkannt" : "",
      ].filter(Boolean).join("; ") || undefined,
    };
  },
};
