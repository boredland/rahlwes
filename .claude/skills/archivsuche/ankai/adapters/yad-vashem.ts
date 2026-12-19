import { WebSession } from "../lib/transport.ts";
import { SourceUnavailable } from "../lib/unavailable.ts";
import { excerpt } from "../lib/text.ts";
import type { AdapterResult, ArchiveAdapter, ArchiveRecord, Ctx, PersonQuery } from "../types.ts";

const ORIGIN = "https://collections.yadvashem.org";
const API = `${ORIGIN}/api/Search`;
const SITE = "https://collections.yadvashem.org";

/**
 * Yad Vashem — Central Database of Shoah Victims' Names. The definitive victim-names
 * authority (Pages of Testimony, deportation lists, etc.).
 *
 * Its search is a stateful two-call flow: the first call registers the query in a session
 * pinned by the load balancer's AWSALB cookies, the second reads it back. It blocks
 * datacenter IPs, which is why the Worker needed the fetch-proxy; from this machine both
 * calls work directly, with the cookies of the first replayed on the second (2026-12-19).
 *   1. BuidSpesificResultsQuery?tabName=victim — registers the name query in the session.
 *   2. GetDataResultsQuery?...&cardType=namesCard&tabName=victim — reads it back.
 * The tab must match: the site registers one query per tab (victim, submitter, other) and
 * reads each with its own name. Reading `tabName=other` after building `victim`, as this
 * adapter did until 2026-12-19, returns the same 7 default cards for every name.
 * The site has separate first- and last-name fields, and a full name in the last-name
 * field finds nothing ("Anne Frank": 0, first "Anne" + last "Frank": 118), so the last
 * word goes to the surname and the rest to the given name.
 */
export const yadVashemAdapter: ArchiveAdapter = {
  id: "yadvashem",
  label: "Yad Vashem — Shoah Names",
  role: "records",

  async search(q: PersonQuery, ctx: Ctx): Promise<AdapterResult> {
    if (!q.name) return { records: [] };

    const { first, last } = splitName(q.name);
    const build = [
      { fieldsNames: ["first_name_search_en"], valueToSearch: first, searchType: "yvSynonym", useLang: false, queryOperator: 1 },
      { fieldsNames: ["last_name_search_en", "maiden_name_search_en"], valueToSearch: last, searchType: "yvSynonym", useLang: false, queryOperator: 1 },
      { fieldsNames: ["place_birth_search_en", "place_war_search_en", "place_death_search_en", "place_permanent_search_en"], valueToSearch: "", searchType: "yvSynonym", useLang: false, queryOperator: 1 },
    ];
    const readBody = {
      queryOperator: 0,
      filters: { logicOperator: 0, filters: [{ fieldName: "data_bank", filterType: 0, filterOperator: 0, values: ["names"] }] },
      currentTab: { id: "tab_type", value: "names" },
    };
    const offset = q.cursor ? Number(q.cursor) : 0;
    const page = Math.floor(offset / q.limit) + 1;

    const web = new WebSession(ctx, "Yad Vashem");
    const headers = { "content-type": "application/json", accept: "application/json", origin: ORIGIN, referer: `${ORIGIN}/en/names` };
    const built = await web.fetch(`${API}/BuidSpesificResultsQuery?tabName=victim`, {
      method: "POST",
      body: JSON.stringify(build),
      headers,
    });
    if (built.status !== 200) throw new SourceUnavailable("unreachable", `Yad Vashem BuidSpesificResultsQuery: HTTP ${built.status}`);
    const read = await web.fetch(
      `${API}/GetDataResultsQuery?valueToSearch=null&pageNumber=${page}&pageSize=${q.limit}&lang=en&cardType=namesCard&tabName=victim`,
      { method: "POST", body: JSON.stringify(readBody), headers },
    );
    if (read.status !== 200) throw new SourceUnavailable("unreachable", `Yad Vashem GetDataResultsQuery: HTTP ${read.status}`);
    let result: YadVashemResults | null = null;
    try {
      result = JSON.parse(read.text) as YadVashemResults;
    } catch {
      // handled below
    }

    if (!result || !Array.isArray(result.cards)) {
      throw new SourceUnavailable("unreachable", "Yad Vashem answered without a card list (protocol changed?)");
    }
    const cards = result.cards;
    const records = cards.map((c) => toRecord(c));
    const total = result.count;
    const cursor = total !== undefined && offset + records.length < total ? String(offset + q.limit) : undefined;
    return { records, total, cursor, route: web.route };
  },
};

/** "Anne Frank" → first "Anne", last "Frank"; a single word is taken as the surname. */
export function splitName(name: string): { first: string; last: string } {
  const words = name.trim().split(/\s+/);
  const last = words.pop() ?? "";
  return { first: words.join(" "), last };
}

interface YadVashemCard {
  id: string | number;
  url?: string;
  title?: string;
  firstName?: string;
  lastName?: string;
  fate?: string;
  birthYear?: string;
  placesTags?: string[];
  relatedList?: { value?: string }[];
}
interface YadVashemResults {
  count?: number;
  cards?: YadVashemCard[];
}

function toRecord(c: YadVashemCard): ArchiveRecord {
  const places = (c.placesTags ?? []).map((p) => p.trim()).filter(Boolean);
  const sourceType = c.relatedList?.[0]?.value;
  const preview = [c.fate ? `Fate: ${c.fate}` : null, places.length ? places.join(", ") : null, sourceType]
    .filter(Boolean)
    .join(" · ");
  return {
    source: "yadvashem",
    sourceId: String(c.id),
    personName: c.title ?? ([c.firstName, c.lastName].filter(Boolean).join(" ") || undefined),
    role: "victim",
    birth: c.birthYear ? { date: c.birthYear, place: places[0] } : undefined,
    documentType: sourceType ?? "Shoah victim record",
    holdingInstitution: "Yad Vashem",
    landingUrl: c.url ? `${SITE}${c.url}` : `${SITE}/en/names/${c.id}`,
    preview: preview ? excerpt(preview) : undefined,
  };
}
