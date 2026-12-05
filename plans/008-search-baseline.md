# Plan 008: Search baseline: keywords, competitors and cutover risks

> **Executor instructions**: This is a measurement record, not a code plan. Nothing here
> changes the site. The actions at the end are proposals; the ones marked *operator* need
> access that no executor has. When an action is done, tick it here and update the row in
> `plans/README.md`.

## Status

- **Priority**: P2
- **Effort**: S (capture done); M for the actions
- **Category**: seo
- **Captured at**: commit `32483e7`, 2026-12-05
- **Raw data**: `plans/008-data/` (SERP lists, on-page audit, brand queries, Lighthouse summary)

## Why this matters

`rahlwes.eu` still serves Squarespace, and that site already ranks. The new site cannot
be judged against competitors until it is live, so this fixes two things before the
cutover: the **list of searches that matter** with today's positions, and a **systematic
picture of who else holds those results**. After the cutover, Google Search Console
replaces this capture; the list below is what to watch in it.

## Method and limits

- 35 queries, top 10 each (348 results), captured once on 2026-12-05 through the agent's
  web-search tool. **That is not Google**: order and coverage differ, so read positions as
  indicative.
- 35 competitor pages fetched and parsed (the page that ranked, not the home page); 31 usable. Four could not be read: three render their text with JavaScript only
  (`gen-gmbh.de`, `gendi.my.canva.site`, `kristianejaneke.de`) and one sits behind a bot check (`zeitkontext.de`); they are marked in the tables.
- Lighthouse (mobile, one run each, from one machine) on 8 competitor pages and 2 of ours. Staging is
  `noindex` by design, so its SEO score reads 69 because of `is-crawlable`; without that audit it is 100.
- Domain classes (institution, portal, commercial competitor) were assigned by hand from the
  domains seen. **Not measured**: Google positions, search volume, backlinks or domain
  authority, click-through, local pack and Maps.

## Keyword list

Tiers: **T1 defend** (the old site ranks today), **T2 attack** (commercial intent, no
regional commercial competitor in the top 10), **T3 niche or hard** (several commercial
competitors, generic intent), **T4 do not compete** (institutions hold the results).

### Tracking list (12 terms)

| ID | Query | Tier | Target page | Old site today | Why it is on the list |
|---|---|---|---|---|---|
| b1 | ann-kathrin rahlwes | T1 | `/` | #1 | Brand. Hold #1; the b-f-k.de, LinkedIn and Jüdisches Museum profiles fill #3–#7. |
| f6 | familiengeschichte nationalsozialismus verfolgung frankfurt recherche | T1 | `/familienforschung/` | #1 | Old journal post is #1; no commercial competitor in the top 10. |
| f5 | verfolgte jüdische vorfahren frankfurt recherchieren | T1 | `/familienforschung/` | #6 | Old journal post is #6 behind four institutions. |
| g2 | wie finde ich informationen über verfolgte jüdische vorfahren aus frankfurt | T1 | `/familienforschung/` | #2 | The one AI-style question where we are present (#2). |
| m2 | ausstellungskonzeption historikerin freiberuflich | T1 | `/fuer-museen/` | #2 | Old /museen is #2 and /ausstellung-forschung #9; seven freelance historians compete. |
| m3 | unterrichtsmaterial entwickeln nationalsozialismus historikerin | T1 | `/projekte/unterrichtsmaterial/` | #1 | Old /unterrichtsmaterial is #1. |
| m1 | geschichtsvermittlung museum historikerin | T1 | `/fuer-museen/` | #10 | Old /museen is #10. |
| a2 | archivrecherche beauftragen | T2 | `/archivrecherche/` | – | Commissioning intent, absent today. Four services, none names Frankfurt or Hessen. |
| a7 | archivrecherche kosten honorar | T2 | `/archivrecherche/` | – | Cost intent. Competitors lead with a pricing page; ours is the Honorar section and the FAQ "Was kostet eine Archivrecherche?". |
| a6 | historiker auftragsforschung frankfurt | T2 | `/` | – | Only our LinkedIn profile (#7) appears. The old home title carried "Auftragsforschung Frankfurt / Hessen"; the new one does not. |
| x2 | archivrecherche frankfurt hessen historiker auftrag | T2 | `/archivrecherche/` | – | The regional arena: Drummer & Arns (#1) and Kultur-Büro AHB (#2) are the two direct local competitors. |
| f2 | ahnenforschung frankfurt beauftragen | T3 | `/familienforschung/` | – | Generic genealogy, five commercial competitors. Entry point for the niche, not a win to expect. |

### All 35 queries

"Commercial" counts distinct commercial competitor domains in the top 10.

| ID | Query | Tier | Target page | Old site today | Commercial | Top 3 |
|---|---|---|---|---|---:|---|
| a1 | archivrecherche frankfurt | T4 | `/archivrecherche/` | – | 0 | stadtgeschichte-ffm.de, stadtgeschichte-ffm.de, stadtgeschichte-ffm.de |
| a2 | archivrecherche beauftragen | T2 | `/archivrecherche/` | – | 4 | bundesarchiv.de, archivrecherche-dresden.de, archivrecherche-dresden.de |
| a3 | archivrecherche hessen | T4 | `/archivrecherche/` | – | 0 | landesarchiv.hessen.de, arcinsys.hessen.de, arcinsys.hessen.de |
| a4 | recherche hauptstaatsarchiv wiesbaden beauftragen | T4 | `/archivrecherche/` | – | 0 | landesarchiv.hessen.de, landesarchiv.hessen.de, landesarchiv.hessen.de |
| a5 | historikerin frankfurt | T3 | `/` | – | 0 | uni-frankfurt.de, fr.de, frankfurter-personenlexikon.de |
| a6 | historiker auftragsforschung frankfurt | T2 | `/` | – | 0 | de.wikipedia.org, zeitgeschichte-online.de, zeitgeschichte-online.de |
| a7 | archivrecherche kosten honorar | T2 | `/archivrecherche/` | – | 4 | archivrecherche-dresden.de, archivrecherche-dresden.de, deutscherrecherchedienst.net |
| a8 | institut für stadtgeschichte frankfurt recherche beauftragen | T4 | `/archivrecherche/` | – | 0 | stadtgeschichte-ffm.de, stadtgeschichte-ffm.de, stadtgeschichte-ffm.de |
| f1 | familienforschung frankfurt | T4 | `/familienforschung/` | – | 0 | stadtgeschichte-ffm.de, frankfurt.de, juedischesmuseum.de |
| f2 | ahnenforschung frankfurt beauftragen | T3 | `/familienforschung/` | – | 5 | entziffer-mich.de, berufsgenealogie.net, unserevorfahren.de |
| f3 | ahnenforschung hessen auftrag | T3 | `/familienforschung/` | – | 7 | genealogus.de, gendi.my.canva.site, entziffer-mich.de |
| f4 | berufsgenealogin frankfurt | T3 | `/familienforschung/` | – | 4 | entziffer-mich.de, gen-gmbh.de, tracing-heinrich.de |
| f5 | verfolgte jüdische vorfahren frankfurt recherchieren | T1 | `/familienforschung/` | #6 | 0 | juedischesmuseum.de, frankfurt1933-1945.de, shoah-memorial-frankfurt.de |
| f6 | familiengeschichte nationalsozialismus verfolgung frankfurt recherche | T1 | `/familienforschung/` | #1 | 0 | rahlwes.eu, frankfurt1933-1945.de, stadtgeschichte-ffm.de |
| f7 | familienbesitz ns raub recherche frankfurt | T4 | `/familienforschung/` | – | 0 | historisches-museum-frankfurt.de, ub.uni-frankfurt.de, fritz-bauer-institut.de |
| m1 | geschichtsvermittlung museum historikerin | T1 | `/fuer-museen/` | #10 | 4 | katjaroeckner.de, b-future.org, tour-de-kultur.de |
| m2 | ausstellungskonzeption historikerin freiberuflich | T1 | `/fuer-museen/` | #2 | 7 | daniela-kuehnel.de, rahlwes.eu, juliawerner.net |
| m3 | unterrichtsmaterial entwickeln nationalsozialismus historikerin | T1 | `/projekte/unterrichtsmaterial/` | #1 | 0 | rahlwes.eu, bpb.de, linkedin.com |
| m4 | digitale kulturvermittlung museum konzeption | T3 | `/projekte/digitale-kulturvermittlung/` | – | 0 | museum4punkt0.de, museumsberatung-bayern.de, digitalekultur.mfg.de |
| m5 | provenienzforschung beauftragen hessen | T4 | `-` | – | 0 | museumsverband-hessen.de, provenienzforschung.hessen.de, provenienzforschung.hessen.de |
| b1 | ann-kathrin rahlwes | T1 | `/` | #1 | 0 | rahlwes.eu, rahlwes.eu, linkedin.com |
| b2 | rahlwes historikerin frankfurt | T1 | `/` | #1 | 0 | rahlwes.eu, rahlwes.eu, b-f-k.de |
| e1 | genealogy research frankfurt germany professional researcher | T3 | `/en/familienforschung/` | – | 5 | entziffer-mich.de, tracing-heinrich.de, gendi.my.canva.site |
| e2 | archive research frankfurt hesse historian | T4 | `/en/archivrecherche/` | – | 0 | isgfrankfurt.de, stadtgeschichte-ffm.de, arcinsys.hessen.de |
| e3 | jewish family research frankfurt archives | T4 | `/en/familienforschung/` | – | 0 | old.lbi.org, isgfrankfurt.de, juedischesmuseum.de |
| r1 | recherche archives francfort historienne | T1 | `/fr/archivrecherche/` | #4 | 0 | isgfrankfurt.de, stadtgeschichte-ffm.de, isgfrankfurt.de |
| r2 | recherche généalogique francfort famille juive | T1 | `/fr/familienforschung/` | #8 | 0 | genealoj.org, jewishgen.org, juedischesmuseum.de |
| g1 | wer kann mir bei der recherche in frankfurter archiven helfen | T4 | `/archivrecherche/` | – | 0 | isgfrankfurt.de, isgfrankfurt.de, frankfurt.de |
| g2 | wie finde ich informationen über verfolgte jüdische vorfahren aus frankfurt | T1 | `/familienforschung/` | #2 | 0 | frankfurt1933-1945.de, rahlwes.eu, shoah-memorial-frankfurt.de |
| g3 | was kostet eine archivrecherche | T2 | `/archivrecherche/` | – | 5 | recherche-bundesarchiv.de, historische-dienstleistungen.de, archivrecherche-dresden.de |
| g4 | welche archive in hessen gibt es für familienforschung | T4 | `/familienforschung/` | – | 0 | landesarchiv.hessen.de, landesarchiv.hessen.de, landesarchiv.hessen.de |
| x1 | archivrecherche frankfurt hessen | T4 | `/archivrecherche/` | – | 0 | isgfrankfurt.de, stadtgeschichte-ffm.de, stadtgeschichte-ffm.de |
| x2 | archivrecherche frankfurt hessen historiker auftrag | T2 | `/archivrecherche/` | – | 2 | drummerundarns.de, a-h-b.de, frankfurter-personenlexikon.de |
| x3 | fedor besseler archivrecherche | T4 | `-` | – | 1 | fedor-besseler.net, linkedin.com, frankfurter-personenlexikon.de |
| x4 | fedor besseler historiker | T4 | `-` | – | 1 | fedor-besseler.net, frankfurter-personenlexikon.de, linkedin.com |

The old site is in the top 10 for 10 of 35 queries.

## Who holds the results

Share of top-10 slots per query group.

| Group | Queries | Institutions and archives | Portals and directories | Commercial competitors | rahlwes.eu |
|---|---:|---:|---:|---:|---:|
| Archivrecherche | 8 | 71% | 13% | 16% | 0% |
| Familienforschung | 7 | 59% | 13% | 26% | 3% |
| Museen und Vermittlung | 5 | 57% | 12% | 22% | 8% |
| Marke | 2 | 30% | 35% | 0% | 35% |
| Englisch | 3 | 63% | 17% | 20% | 0% |
| Französisch | 2 | 75% | 15% | 0% | 10% |
| KI-Fragen | 4 | 83% | 3% | 13% | 3% |
| Kontrolle | 4 | 53% | 33% | 15% | 0% |

## Direct competitors

### Archive research for hire (the nine pages that ranked for "beauftragen" and "Kosten")

| Site | Page | Words | Title/desc chars | Structured data | Price words | Frankfurt/Hessen | Platform | Lighthouse mobile perf |
|---|---|---:|---|---|---:|---|---|---:|
| archivrecherche-dresden.de | `/preise/` | 266 | 12/136 | – | 5 | 0/0 | Chimpify | 66 |
| archiv-recherchen.de | `/` | 1057 | 127/0 | – | 0 | 0/0 | WordPress | – |
| archivrecherche-herden.de | `/` | 289 | 61/130 | Organization, Person | 0 | 0/0 | WordPress | – |
| recherche-bundesarchiv.de | `/preise/` | 158 | 44/0 | Organization | 3 | 0/0 | WordPress | – |
| historische-dienstleistungen.de | `/dienstleistungen/archivrecherche/` | 475 | 52/0 | – | 3 | 0/0 | WordPress | 63 |
| palaeograph.de | `/archivrecherche/` | 303 | 35/0 | – | 3 | 0/0 | WordPress | – |
| memento-berlin.de | `/preise/` | 96 | 24/0 | – | 6 | 0/0 | Webnode | – |
| archivrecherchehaas.neuerplan.org | `/en/costs/` | 314 | 45/0 | – | 1 | 0/0 | WordPress | – |
| deutscherrecherchedienst.net | `/index.php` | 81 | 53/0 | – | 8 | 0/0 | TYPO3 4.7 CMS | – |

### Family and ancestry research

| Site | Page | Words | Title/desc chars | Structured data | Price words | Frankfurt/Hessen | Platform | Lighthouse mobile perf |
|---|---|---:|---|---|---:|---|---|---:|
| entziffer-mich.de | `/familienforschung/` | 672 | 58/135 | Organization, Person, FAQPage | 10 | 2/0 | WordPress | 63 |
| tracing-heinrich.de | `/` | 639 | 64/129 | LocalBusiness | 0 | 1/1 | MyWebsite NOW | – |
| gen-gmbh.de | `/team-und-standorte/teammitglied/monica-martinelli-dorsch/` *(JS only)* | – | 0/0 | – | 0 | 0/0 | ? | – |
| unserevorfahren.de | `/ahnenforschung-beauftragen/` | 2000 | 50/163 | Organization, FAQPage | 15 | 0/0 | WordPress | 98 |
| genealogus.de | `/` | 173 | 101/0 | – | 1 | 0/3 | WordPress | 81 |
| ahnenforschung-hessen.de | `/` | 552 | 24/0 | – | 0 | 2/5 | Microsoft FrontPage Express | – |
| progenia-ahnenforschung.de | `/ablauf.html` | 647 | 59/153 | HowTo | 9 | 0/0 | ? | – |
| go-for-genealogy.de | `/service-und-preise` | 393 | 31/113 | – | 13 | 0/0 | Canva | – |
| genealogieprofi.de | `/angebot/` | 696 | 35/38 | – | 0 | 0/0 | IONOS MyWebsite | – |
| aaden-detektive-frankfurt.de | `/en/Heir-Search-Frankfurt-am-Main/` | 1012 | 56/109 | – | 0 | 34/0 | Site.pro Website builder | – |
| gendi.my.canva.site | `/en` *(JS only)* | – | 35/87 | – | 0 | 0/0 | Canva | – |
| germanresearchers.com | `/` | 1469 | 46/153 | Organization, FAQPage | 0 | 1/0 | Astro | – |
| ibf-kassel.de | `/pdf/Auftrag%202026.pdf` | 5614 | 0/0 | – | 0 | 0/0 | ? | – |

### Freelance historians for museums

| Site | Page | Words | Title/desc chars | Structured data | Price words | Frankfurt/Hessen | Platform | Lighthouse mobile perf |
|---|---|---:|---|---|---:|---|---|---:|
| daniela-kuehnel.de | `/` | 606 | 56/0 | – | 0 | 0/0 | WordPress | – |
| katjaroeckner.de | `/` | 531 | 78/0 | – | 0 | 0/0 | ? | – |
| juliawerner.net | `/` | 434 | 44/0 | – | 0 | 0/0 | Jimdo Creator | – |
| annikawellmann.de | `/` | 369 | 63/139 | Organization | 0 | 0/0 | WordPress | – |
| zeitkontext.de | `/zeitkontext_vita.html` *(bot check)* | – | 35/0 | – | 0 | 0/0 | ? | – |
| historias.de | `/meinprofil2.htm` | 140 | 11/246 | – | 0 | 0/0 | ? | – |
| katharinazeiher.de | `/about/` | 414 | 31/0 | – | 0 | 0/0 | WordPress | – |
| tour-de-kultur.de | `/2019/09/15/dr-anja-kircher-kannemann-ueber-mich/` | 1493 | 71/138 | Person, Article | 0 | 0/0 | WordPress | – |
| kristianejaneke.de | `/about` *(JS only)* | – | 49/154 | – | 0 | 0/0 | ? | – |
| b-future.org | `/speaker/dr-simone-mergen` | 374 | 17/153 | – | 0 | 1/0 | Craft CMS | – |

### Frankfurt and Hessen historians

| Site | Page | Words | Title/desc chars | Structured data | Price words | Frankfurt/Hessen | Platform | Lighthouse mobile perf |
|---|---|---:|---|---|---:|---|---|---:|
| fedor-besseler.net | `/` | 578 | 58/24 | – | 0 | 25/0 | ? | 80 |
| drummerundarns.de | `/projekte/recherchen/index.html` | 128 | 49/0 | Organization | 0 | 8/0 | WordPress | 99 |
| a-h-b.de | `/de/projekte/archivrecherche` | 545 | 33/0 | – | 0 | 0/6 | TYPO3 CMS | 76 |

### Ours, for comparison

| Site | Page | Words | Title/desc chars | Structured data | Price words | Frankfurt/Hessen | Platform | Lighthouse mobile perf |
|---|---|---:|---|---|---:|---|---|---:|
| next.rahlwes.eu | `/archivrecherche/` | 852 | 37/151 | ProfessionalService, Person, FAQPage, Service, Offer | 11 | 13/7 | Astro | 100 |
| next.rahlwes.eu | `/familienforschung/` | 906 | 56/146 | ProfessionalService, Person, FAQPage, Service, Offer | 6 | 18/1 | Astro | 100 |
| next.rahlwes.eu | `/fuer-museen/` | 558 | 32/135 | ProfessionalService, Person, Service, Offer | 8 | 1/0 | Astro | – |
| rahlwes.eu (live) | `/` | 477 | 73/152 | LocalBusiness, Organization | 0 | 1/0 | Squarespace | – |
| rahlwes.eu (live) | `/museen` | 441 | 81/162 | LocalBusiness, Organization | 8 | 0/0 | Squarespace | – |
| rahlwes.eu (live) | `/journal/familienerforschen` | 2107 | 69/243 | LocalBusiness, Organization, Article | 0 | 40/1 | Squarespace | – |

Across the 31 readable competitor pages: median 475 words (ours 558 to 906), 3 with FAQ markup,
10 with any structured data, 16 without a meta description, 3 naming a city in the title or
H1. Lighthouse mobile performance of the competitors: 63–99 (ours 100).

## Brand footprint

How many independent domains appear in the top 10 for a quoted brand query, besides the
brand's own site and social profiles. The query wording differs per brand, so treat the
counts as a rough signal.

| Brand | Own site / results | Independent domains | Which |
|---|---:|---:|---|
| Fedor Besseler | 2/10 | 5 | `frankfurter-personenlexikon.de`, `juedischesmuseum.de`, `shop.jungle.world`, `juedische-allgemeine.de`, `altenzentrum.jg-ffm.de` |
| Drummer & Arns | 9/10 | 1 | `frankfurter-personenlexikon.de` |
| Kultur-Büro AHB | 9/10 | 1 | `b-f-k.de` |
| Andreas Firle (Genealogus) | 8/10 | 2 | `doi.org`, `fiverr.com` |
| Entziffer mich | 8/10 | 2 | `nla.niedersachsen.de`, `landesarchiv-bw.de` |
| Unsere Vorfahren | 10/10 | 0 | – |
| Ann-Kathrin Rahlwes | 6/10 | 2 | `b-f-k.de`, `juedischesmuseum.de` |

## Findings

1. **The old site ranks today.** It is in the top 10 for 10 of 35 queries: #1 for four, #2 for two. Those
   positions rest on a few old URLs: `/journal/familienerforschen` (f5, f6, g2, r1, r2), `/museen` (m1, m2),
   `/unterrichtsmaterial` (m3), plus the home page for the brand queries.
2. **Archive research is an institutional result.** Institutions hold 71% of the slots for the
   archive queries and all ten slots for "archivrecherche frankfurt" (a1) and "archivrecherche hessen" (a3). Commercial services appear only for "beauftragen" and "Kosten"
   (a2, a7, g3). None of the 9 audited service pages mentions Frankfurt or Hessen anywhere in its text.
3. **The persecuted-families niche has no commercial competitor in the top 10** (f5, f6, g2). Institutions and memorial sites
   hold those results, and the old journal post sits among them.
4. **Generic ancestry research is crowded** (f2, f3, f4, e1: four to seven commercial competitors). The strongest pages
   are `unserevorfahren.de` (about 2,000 words, FAQ markup, 15 H2) and `entziffer-mich.de` (FAQ markup). `/familienforschung/` is a niche page and should not expect to beat them on generic terms.
5. **Freelance historians have thin sites.** The 8 readable pages have a median of 434 words and 0 FAQ markup.
6. **Fedor Besseler** shows up only for his own name in this capture (x3, x4), never for generic Frankfurt or Hessen
   queries. His independent footprint (five domains) is larger than ours (two). I cannot confirm how he ranks on Google.
7. **AI-style questions follow the institutions** (g1, g4: 83% of slots). We appear once (g2, #2), through the journal post.
8. **Technically we are ahead on speed, not on substance.** Lighthouse mobile performance is 100 against 63 to 99, but only 3 of 31 competitor pages carry FAQ markup, so the structured-data edge is small and cheap to copy. It does not outweigh the authority gap in finding 6.

## Risks found during the capture

- **R1. Slashless URLs answer 307, not 301.** Seven paths tested (`/archivrecherche`, `/ueber-mich`,
  `/projekte/wir-sind-jetzt`, `/journal/orteerforschen`, `/en/journal`, `/fr/archivrecherche`,
  `/projekte`) all return 307 to the trailing-slash URL. Only the legacy list in `src/redirects.ts` returns 301.
  The ranking journal post `/journal/familienerforschen` takes that 307. [INFERENCE] The static asset layer produces it; not traced to code.
- **R2. Titles lost the place and the service word.** Old home: "Ann-Kathrin Rahlwes | Historikerin | Auftragsforschung Frankfurt / Hessen" (73 chars).
  New home: "Let’s talk about history! | Ann-Kathrin Rahlwes, Historikerin" (61). Old `/museen`: "… | Frankfurt / Hessen"; new `/fuer-museen/`: no place. The queries b2 (brand + place) and a6 (Auftragsforschung) lean on those words.
- **R3. A Cloudflare dashboard rule sends German browsers from `/` to `/de`** (302, not in the repo). `rahlwes.eu` is proxied by the same Cloudflare zone and answers 200
  with `Accept-Language: de`, so the rule does not apply to it today. The worker now serves `/de` in place (commit `32483e7`); after the rule is deleted it should redirect `/de` and `/de/*` to the unprefixed path.
  Re-check after the cutover: `curl -sI -H 'accept-language: de' https://rahlwes.eu/` must return 200.
  Deployed version `7f4188cd` (commit `dedb446`) answered `/de` with a 301 to `/` until `8a52703d` replaced it. A browser that visited `/de` in that window can hold that 301 indefinitely and loops
  while the dashboard rule exists. [INFERENCE] No browser was checked; the fix for such a browser is a private window, cleared site data for `next.rahlwes.eu`, or deleting the dashboard rule.
- **R4. The old ranking URLs resolve on staging.** `/museen`, `/unterrichtsmaterial`, `/uebermich`, `/ausstellung-forschung`, `/journal` (301 or 307, final 200) and `/journal/familienerforschen` (307, 200).

## Proposed actions

1. *Operator*: delete the dashboard redirect rule from R3 (dashboard, rahlwes.eu, Rules; also check Page Rules and Bulk Redirects). Then ship the `/de` redirect as a **302** first and move to 301 only once it has run clean; a 301 is cached by browsers and cannot be taken back.
2. *Operator*: add `rahlwes.eu` to Google Search Console and Bing Webmaster Tools **before** the cutover and save the last 16 months of the old site's Performance report; that is the true baseline.
3. Make slashless URLs answer 301 (R1) before the cutover.
4. Decide on titles (R2). Proposal: home "Historikerin in Frankfurt | Ann-Kathrin Rahlwes", museums "Geschichtsvermittlung für Museen in Frankfurt & Hessen".
5. Check that the journal post links to `/archivrecherche/` and `/familienforschung/` (not verified), so the ranking URL passes its weight to the service pages.
6. Off-site candidates, taken from who appears in the result lists, not from a measured effect: the Frankfurter Personenlexikon, the JewishGen and IGGP researcher listings, and more mentions from Jewish Museum Frankfurt. Besseler's five independent domains are of that kind.
