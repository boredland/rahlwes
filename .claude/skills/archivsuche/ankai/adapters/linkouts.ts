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
    // The source `oorlogsbronnen` has the people only; over photographs and archive items its endpoint took 14 s.
    id: "oorlogsbronnen-suche",
    label: "Oorlogsbronnen",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://www.oorlogsbronnen.nl/zoeken");
      url.searchParams.set("term", q.name.trim());
      return [
        {
          source: "oorlogsbronnen-suche",
          label: "Oorlogsbronnen (Niederlande), auch Fotos und Archivstücke",
          url: url.toString(),
          note: "Die ganze Suche über 250 Archive und Museen, im Browser.",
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
    // The sources `lostart` and `proveana` read these result pages through FlareSolverr; the
    // links stay for the full page with its filters, and for when FlareSolverr is down.
    id: "lostart-suche",
    label: "Lost Art-Datenbank",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://www.lostart.de/de/suche");
      url.searchParams.set("term", q.name.trim());
      return [
        {
          source: "lostart-suche",
          label: "Lost Art-Datenbank (Such- und Fundmeldungen zu NS-Raubgut)",
          url: url.toString(),
          note: "Die ganze Suche mit Filtern, im Browser.",
        },
      ];
    },
  },
  {
    id: "proveana-suche",
    label: "Proveana",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://www.proveana.de/de/suche");
      url.searchParams.set("term", q.name.trim());
      return [
        {
          source: "proveana-suche",
          label: "Proveana (Datenbank Provenienzforschung: Personen, Sammlungen, Ereignisse)",
          url: url.toString(),
          note: "Die ganze Suche mit Filtern, im Browser.",
        },
      ];
    },
  },
  {
    // The archive search reads the UB's combined search (`ubffm`); Compact Memory alone and the
    // full search with filters are kept as links for the browser.
    id: "ubffm-suche",
    label: "UB Frankfurt, Digitale Sammlungen",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const term = encodeURIComponent(q.name.trim());
      const site = "https://sammlungen.ub.uni-frankfurt.de";
      return [
        {
          source: "ubffm-suche",
          label: "Compact Memory (jüdische Periodika 1806–1938, UB Frankfurt), Volltextsuche",
          url: `${site}/cm/search/quick?query=${term}`,
          note: "Sucht im Volltext aller Hefte; Treffer sind Hefte und Aufsätze mit Trefferzahl.",
        },
        {
          source: "ubffm-suche",
          label: "UB Frankfurt, alle Digitalen Sammlungen (Judaica, Frankfurter Drucke, Adressbücher …)",
          url: `${site}/search/quick?query=${term}`,
          note: "Die ganze Suche mit Filtern, im Browser.",
        },
      ];
    },
  },
  {
    // The source `jmberlin` reads the result page; the link is for its filters and the pictures.
    id: "jmberlin-suche",
    label: "Jüdisches Museum Berlin",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      const url = new URL("https://objekte.jmberlin.de/Suche");
      url.searchParams.set("q", q.name.trim());
      return [
        {
          source: "jmberlin-suche",
          label: "Jüdisches Museum Berlin, Sammlung online (87.500 Objekte, Fotos und Dokumente)",
          url: url.toString(),
          note: "Die ganze Suche mit Filtern und Bildern, im Browser.",
        },
      ];
    },
  },
  {
    // Its `robots.txt` bars the name search, and the form takes no name from the address.
    id: "ushmm-namen",
    label: "US Holocaust Memorial Museum (Namen)",
    build(q: PersonQuery): LinkOut[] {
      if (!q.name) return [];
      return [
        {
          source: "ushmm-namen",
          label: "US Holocaust Memorial Museum, Namensdatenbank (Überlebende und Opfer, aus Listen)",
          url: "https://www.ushmm.org/remember/resources-holocaust-survivors-victims/database-of-holocaust-survivor-and-victim-names",
          note: "Namen dort selbst eingeben; die Quelle `ushmm` durchsucht nur die Sammlungen.",
        },
      ];
    },
  },
  {
    id: "compgen-alle",
    label: "CompGen, alle Erfassungsprojekte",
    build(q: PersonQuery): LinkOut[] {
      const surname = q.name?.includes(",") ? q.name.split(",")[0]!.trim() : q.name?.trim().split(/\s+/).at(-1);
      if (!surname) return [];
      return [
        {
          source: "compgen-alle",
          label: "CompGen, alle Erfassungsprojekte (u. a. Juden- und Dissidentenregister Westfalen, Jüdisches Adressbuch Berlin)",
          url: `https://des.genealogy.net/search/allProjects?lastname=${encodeURIComponent(surname)}`,
          note: "Sucht nur den Nachnamen; die Quelle `verlustlisten` durchsucht davon die Verlustlisten des Ersten Weltkriegs.",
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
