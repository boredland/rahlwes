import type { LinkOutBuilder } from "../lib/gateway.ts";
import type { LinkOut, PersonQuery } from "../types.ts";

/**
 * Tier-3 sources have no usable/permitted API. Instead of scraping, we hand the researcher
 * a deep link into each source's own search, pre-filled from the query. Respectful and
 * lawful: the user completes the search on the source's site.
 */
export const linkOutBuilders: LinkOutBuilder[] = [
  {
    id: "matricula",
    label: "Matricula",
    build(q: PersonQuery): LinkOut[] {
      if (!q.keywords && !q.name) return [];
      const url = new URL("https://data.matricula-online.eu/en/suchen/");
      // Matricula searches parish records by place; use keywords as the place hint if given.
      // The form field is `place`; `ort` (until 2026-12-19) was ignored and the form stayed empty.
      if (q.keywords) url.searchParams.set("place", q.keywords);
      return [
        {
          source: "matricula",
          label: "Matricula — church registers (baptism/marriage/death)",
          url: url.toString(),
          note: "Genealogical grounding via parish records.",
        },
      ];
    },
  },
  {
    // The libraries of the Jüdisches Museum and the Historisches Museum Frankfurt (and other
    // Frankfurt museums) share this catalogue; both museums link it as their library search.
    id: "museumsbibliotheken-ffm",
    label: "Katalog der Frankfurter Museumsbibliotheken",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://swb.bsz-bw.de/DB=2.365/CMD");
      url.searchParams.set("ACT", "SRCHA");
      url.searchParams.set("IKT", "1016");
      url.searchParams.set("TRM", q.name);
      return [
        {
          source: "museumsbibliotheken-ffm",
          label: "Katalog der Frankfurter Museumsbibliotheken (u. a. Jüdisches und Historisches Museum)",
          url: url.toString(),
          note: "Bibliotheksbestand (Bücher, Zeitschriften), nicht die Sammlungsobjekte.",
        },
      ];
    },
  },
  {
    // Both databases of the German Lost Art Foundation refuse programs (a proof-of-work bot
    // wall, and `robots.txt` disallows the search), so they are links for a person's browser.
    // `/de/suche?term=` is the form both sites submit (read from archived copies, 2026-12-31).
    id: "lostart",
    label: "Lost Art-Datenbank",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://www.lostart.de/de/suche");
      url.searchParams.set("term", q.name.trim());
      return [
        {
          source: "lostart",
          label: "Lost Art-Datenbank (Such- und Fundmeldungen zu NS-Raubgut)",
          url: url.toString(),
          note: "Im Browser öffnen: die Seite lässt keine Programme zu.",
        },
      ];
    },
  },
  {
    id: "proveana",
    label: "Proveana",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://www.proveana.de/de/suche");
      url.searchParams.set("term", q.name.trim());
      return [
        {
          source: "proveana",
          label: "Proveana (Datenbank Provenienzforschung: Personen, Sammlungen, Ereignisse)",
          url: url.toString(),
          note: "Im Browser öffnen: die Seite lässt keine Programme zu.",
        },
      ];
    },
  },
  {
    id: "nara-nsdap",
    label: "NARA (NSDAP)",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      // NARA titles its name files "SURNAME, GIVEN"; quoted in that order the search finds
      // them ("Seinsche, Julius": 3 results, all his). The link until 2026-12-19 searched
      // `<name> NSDAP` with a materials filter the catalog ignores: 281 unrelated results
      // for "Sally Fleisch", with or without the filter.
      const words = q.name.trim().split(/\s+/);
      const term = words.length > 1 ? `"${words.at(-1)}, ${words.slice(0, -1).join(" ")}"` : q.name.trim();
      const url = new URL("https://catalog.archives.gov/search");
      url.searchParams.set("q", term);
      return [
        {
          source: "nara-nsdap",
          label: "NARA — name files (CIA, US Army, war crimes trials)",
          url: url.toString(),
          note: "The NSDAP membership cards (BDC, microfilm A3340) are not indexed by name there; this finds the name files.",
        },
      ];
    },
  },
];
