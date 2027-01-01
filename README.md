# rahlwes.eu

Website of Ann-Kathrin Rahlwes, historian in Frankfurt am Main. Astro on
Cloudflare Workers, content in Git, edited through Keystatic, translated with
DeepL.

Editing instructions for non-developers live in [REDAKTION.md](./REDAKTION.md);
the day-to-day URLs are under [Admin surfaces](#admin-surfaces). If you are an agent
working on this repo, read [AGENTS.md](./AGENTS.md) first — it collects the traps that
this codebase has already sprung.

## Stack

| Concern | Choice |
| --- | --- |
| Framework | Astro 7, static output; content pages ship only small inline scripts (menu, dark mode, forms) and no framework runtime |
| Hosting | Cloudflare Workers with static assets (`wrangler deploy`) |
| CMS | Keystatic at `/keystatic`, GitHub storage in production |
| Content | MDX + JSON under `src/content/<collection>/<locale>/` |
| i18n | Astro i18n routing, `de` unprefixed, `/en/` and `/fr/` prefixed |
| Translation | DeepL via our DeepLX worker (`scripts/translate.mjs`) |
| Base theme | [accessible-astro-starter](https://github.com/incluud/accessible-astro-starter), WCAG 2.2 AA |

## Commands

```sh
npm install
npm run dev        # localhost:4321, editor at /keystatic
npm run build      # production build into dist/
npm run preview    # run the built worker locally via wrangler
npm run deploy     # build + wrangler deploy
npm run check      # astro check (types incl. .astro files); CI also runs tests and the build on every push
npm run translate  # DE -> EN/FR for the whole content tree
npm run rephrase -- draft.md   # DeepL Write polish for German prose
```

`npm run translate` and `npm run rephrase` read `DEEPLX_URL` and `DEEPLX_TOKEN`
from `.env` (not committed).

## Admin surfaces

Everything behind `/admin/*` and `/api/admin/*` is gated by `src/middleware.ts`,
which checks the Keystatic GitHub cookie for push access to this repository. There is
no separate password: whoever can edit the site can also send a newsletter. Locally
the same URLs work against `http://localhost:4321`.

| Page | Production URL | What it does |
| --- | --- | --- |
| Editor | [/keystatic](https://next.rahlwes.eu/keystatic) | Keystatic CMS — pages, projects, journal, newsletters |
| Subscribers | [/admin/subscribers/](https://next.rahlwes.eu/admin/subscribers/) | List, import, delete, reactivate bounced addresses |
| Dispatch | [/admin/newsletter/](https://next.rahlwes.eu/admin/newsletter/) | Send a newsletter marked *Bereit zum Versand* |
| Mail preview | [/admin/preview?locale=de&slug=…](https://next.rahlwes.eu/admin/preview?locale=de&slug=example) | Renders one newsletter body as bare HTML |
| Admin-Übersicht | [/admin/](https://next.rahlwes.eu/admin/) | Links to all admin interfaces |

The endpoints behind those pages, for when something needs poking by hand:

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/admin/subscribers` | `POST` | Bulk import (`{ emails, locale }`) |
| `/api/admin/subscribers` | `DELETE` | Remove one subscriber (`{ id }`) |
| `/api/admin/subscribers` | `PATCH` | Clear a bounce flag (`{ id }`) |
| `/api/admin/bounces` | `POST` | Run the suppression-list reconciliation now |
| `/api/admin/newsletter/dispatch` | `POST` | Queue a campaign (`{ slug, locale }`) |

Public newsletter routes, for reference: `/newsletter/` (signup),
`/newsletter/abmelden/` (unsubscribe), `/api/newsletter/subscribe`,
`/api/newsletter/verify`, `/api/newsletter/unsubscribe`. Each exists per locale under
`/en/` and `/fr/` as well.

**No link in a mail acts on GET.** The confirmation link and the unsubscribe link each
open a page with one button that POSTs. Corporate mail
scanners fetch every link in a message: a GET that confirmed would let anyone subscribe a
stranger past the double opt-in, and a GET that unsubscribed would drop readers whose
employer merely scanned the mail.

The archive search and the Ausschreibungen are not admin pages any more: both run
locally as skills (`.claude/skills/archivsuche/`, `.claude/skills/ausschreibungen/`),
see [Archive search](#archive-search) and [Ausschreibungen](#ausschreibungen). So does the
search in the NSDAP membership cards ([NSDAP membership cards](#nsdap-membership-cards)).
Merging PDFs and transcribing scans are local skills too
([PDF tools and transcription](#pdf-tools-and-transcription)). Borrowing from the Internet
Archive's lending library (`.claude/skills/ia-leihen/`) runs locally too, on Jonas' account, with
credentials in `~/.config/rahlbot/internet-archive.env`.

Unauthenticated requests redirect to the GitHub login (pages) or answer `401` (APIs).
The API routes sit behind Astro's CSRF check, so a manual `curl` needs
`-H 'origin: https://next.rahlwes.eu'` — the sole exception is the RFC 8058 one-click
unsubscribe, which mail clients post cross-origin.

## Content model

German is the source of truth. Each collection is a directory per locale, and
the entry id is `<locale>/<slug>`:

```
src/content/
  home/<locale>/index.json     # homepage singleton
  pages/<locale>/*.mdx         # Über mich, Impressum, Datenschutz
  projects/<locale>/*.mdx      # Ausstellung / Digital / Material
  journal/<locale>/*.mdx       # blog posts
  newsletters/<locale>/*.mdx   # newsletter issues, never routed publicly
```

Routing mirrors that: `src/pages/*` serves German, `src/pages/[locale]/*` serves
the translated locales via `getStaticPaths`. A locale missing a home entry falls
back to German rather than 404-ing.

### Journal feed

`/journal/rss.xml` and `/en/journal/rss.xml` are RSS 2.0 for the published
(non-draft) journal entries of that language: title, link, date and the excerpt
(or the SEO description when the excerpt is empty), no full text and no images.
Every page links its language's feed with `<link rel="alternate">`. The routes
are rendered by the Worker (`prerender = false`) because Workers Assets would
serve a static `.xml` as `application/xml`.

The Squarespace addresses keep working: `/journal?format=rss` and
`/journal-en?format=rss` are answered in place by `serveLegacyFeed` in
`src/worker.ts`. Both paths are in `assets.run_worker_first` in `wrangler.jsonc`,
or Workers Assets would redirect them before the Worker sees the query; any other
request for them is handed back to Assets. The seven articles that were in the old
feeds keep their Squarespace guids (`LEGACY_GUIDS` in `src/journal-feed.ts`), so
existing subscribers do not see them again as new.

## The game (easter egg)

`/raiders-of-the-lost-arcinsys/` and `/en/…` are a small point-and-click game with two jump
levels that teaches how archival research works. It is reached from the left figure in the
footer picture and from the 404 page, is `noindex` and is not in the sitemap.

| Piece | Where |
| --- | --- |
| All wording, one file per language (not in Keystatic) | `src/game/text/` |
| Puzzle rules, search outcomes, reading room bag | `src/game/state.ts` |
| Level maps, as characters | `src/game/levels.ts` |
| Movement; everything that happens in a level | `src/game/physics.ts`, `src/game/sim.ts` |
| Canvas drawing; scenes; drawings | `src/game/platformer.ts`, `main.ts`, `art.ts` |
| Tunes, written as notes; synthesiser, effects and mute | `src/game/music.ts`, `sound.ts` |
| Tests, which play both levels to the end | `test/game.test.ts`, `test/game/` |

No engine and no dependency; the script loads on these two pages only. Progress is in the
address (`#szene-4`), so nothing is stored on the visitor's device. There are no audio files: the
browser computes music and effects (Web Audio) after the first click. Mute lives in the history entry,
so it survives a reload but not a new visit.

The Kurrent line and alphabet (`src/game/kurrent.json`) are outlines from the font "Wiegel
Kurrent" by Peter Wiegel. The font file names CC BY 3.0 DE; the licence text in its download
is a share-alike version. Both allow commercial use with credit, which the ending gives. Treat
the outlines as CC BY-SA and keep the credit.

## Newsletter

Self-hosted, no third-party mailing platform. Editorial instructions are in
[REDAKTION.md](./REDAKTION.md); this is the plumbing.

| Piece | Where |
| --- | --- |
| Subscribers, campaigns, per-send state | D1 `NEWSLETTER_DB` (`migrations/`) |
| One queue message per recipient | Queue `NEWSLETTER_QUEUE` |
| Delivery | `NEWSLETTER_EMAIL` binding, sender `newsletter@marketing.rahlwes.eu` |
| Signup throttle | Rate limiter `NEWSLETTER_LIMIT` (3/60s per IP) |
| Internal render call | Service binding `SELF` |
| Bounce reconciliation | Cron `17 4 * * *` + Email Sending suppression API |

Apply schema changes with
`npx wrangler d1 migrations apply rahlwes-newsletter --remote`.

**Queue consumer.** The Cloudflare adapter only exports `fetch`, so
`src/newsletter/integration.ts` repoints the SSR build input at
`src/worker.ts`, which re-exports the adapter's `fetch` next to a `queue`
handler. Both land in one Worker; `wrangler deploy` reports it as producer *and*
consumer.

Two things in that worker are deliberate and easy to break:

- The RFC 8058 one-click unsubscribe is answered in `src/worker.ts` **before**
  Astro's CSRF check, which would otherwise reject the cross-origin POST mail
  clients send. The exemption covers exactly `/api/newsletter/unsubscribe`, and only
  with a valid token in the query string.
- Dispatch renders MDX by calling `/admin/preview` through the `SELF` binding.
  Fetching the public hostname from inside the Worker loops back through the edge
  and fails with a 522.

**Idempotency.** `campaign_sends` holds one row per (campaign, subscriber). The
consumer claims a row before sending, so a queue retry cannot mail anyone twice.
Permanent Email Sending errors are recorded and not retried; transient ones throw
and are redelivered.

**Languages.** Two locales are stored per subscriber, because they answer different
questions:

| Column | Meaning |
| --- | --- |
| `locale` | One of `de`/`en`/`fr`; the language every mail to this person uses |
| `browser_locale` | Raw `Accept-Language` tag (`fr-CH`, `pt-BR`), defaulting to `de` |

`src/i18n/accept-language.ts` ranks the header by q-value. `matchLocale` returns the
best language the site publishes, falling back to the page the reader signed up on
when it publishes none of them — a `pt-BR` browser on the German page is mailed in
German but stored as `pt-BR`, which is how a demand for a fourth translation becomes
visible. Imported addresses have no browser, so both columns take the locale chosen
for the import.

Transactional mail follows `locale`, not the page: the newsletter confirmation and the
contact-form confirmation are sent in the reader's own language, while the on-page
reply stays in the language of the page they are looking at. The contact notification
to Ann-Kathrin reports both when they differ, so she knows which language to answer in.

**Where the contact form lives.** There is no standalone contact page — the original
Squarespace site had none either. `ContactCta` closes every page that sells her work,
driven by a `contactCta` flag that defaults to on for pages, projects and journal
entries; the legal pages set it to `false`. The index layouts render the band
directly. `/kontakt` 301s to `/#kontakt` so older links still land on a form.

**Contact-form opt-in.** Every contact form carries a second, unticked checkbox
that starts a newsletter subscription. It runs the same double opt-in as the signup
form — `src/newsletter/enroll.ts` is shared by both — so the address only joins the
list once its confirmation link is followed, and a contact form cannot be used to
subscribe somebody else. An address that has already confirmed is left untouched:
no duplicate row, no second confirmation, and its unsubscribe token survives so the
links in mail it already received keep working.

The box is deliberately separate from the contact consent and never pre-ticked;
bundling the two would not be valid consent. Enrolment failures are logged and
swallowed, because a newsletter problem must not tell someone their message was
lost when it was already delivered.

**Contact-form verification.** The endpoint checks a Cloudflare Turnstile token and
**refuses every submission while `TURNSTILE_SECRET_KEY` is unset**: it answers 503 with
the "write to letstalk@rahlwes.eu" message instead of waving mail through, because the
confirmation it sends would otherwise relay a stranger's text to any address. Local
development uses Cloudflare's always-pass test pair, documented in `.env.example`. The
sitekey is inlined at build time, so deploy with `npm run deploy` from a machine whose
`.env` has it.

**Sending domains.** Two `send_email` bindings, one per domain, each restricted
to the addresses it may use:

| Binding | Sender | Used by |
| --- | --- | --- |
| `EMAIL` | `kontakt@send.rahlwes.eu` | contact form |
| `NEWSLETTER_EMAIL` | `newsletter@marketing.rahlwes.eu` | newsletter confirmation + dispatch |

Receivers score reputation per sending domain. Bulk newsletter mail attracts spam
complaints that transactional mail does not, so it sends from its own subdomain;
a bad campaign cannot then sink the contact-form replies. `allowed_sender_addresses`
makes the split a runtime constraint rather than a convention about which constant a
call site imports.

Onboard a new sending domain with `wrangler email sending enable <domain>`; SPF,
DKIM, DMARC and the bounce MX records are provisioned automatically. Verify with
`wrangler email sending dns get <domain>`.

**Bounces.** The `EMAIL` binding resolves once a message is *accepted*; a hard
bounce lands hours later and Cloudflare adds the address to the account-wide
suppression list. There is no webhook, so `src/newsletter/suppressions.ts` polls
that list daily via the `scheduled` handler and sets `subscribers.bounced_at`.
Dispatch selects `verified = 1 AND bounced_at IS NULL`, so a dead address drops out
of the next send.

The synchronous case is handled too: `E_RECIPIENT_SUPPRESSED` and
`E_RECIPIENT_NOT_ALLOWED` during a send flag the subscriber immediately rather than
waiting for the next poll.

Bounced rows are kept, not deleted, so the admin list can explain why someone
stopped receiving mail. *Reaktivieren* clears the flag, but Cloudflare's own
suppression is authoritative — if the address is still suppressed there, the next
reconciliation re-flags it.

Requires `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (scoped to *Account >
Email Sending > Read*) as Worker secrets; see `.env.example`. Without them sending
still works and only bounce detection is inactive.

**Admin auth.** `src/middleware.ts` guards `/admin/*` and `/api/admin/*` by
checking the Keystatic GitHub token for push access to the content repo — no
second password. Anyone who can edit the site can send a newsletter. The URLs are
listed under [Admin surfaces](#admin-surfaces).

## Archive search

The archive search runs locally, in the `archivsuche` skill
(`.claude/skills/archivsuche/`), on the machine of whoever asks: the bot or a terminal. It
searches the archives that matter for research in the name of victims of National
Socialism — EHRI, Arolsen, Kalliope, the Shoah-Memorial Frankfurt, the Jüdisches Museum
collection, Arcinsys (Hessen; Niedersachsen with Bremen; Schleswig-Holstein with Mecklenburg-Vorpommern), APERTUS (Rheinland-Pfalz), the Landesarchiv Saarland's denazification files, the Bundesarchiv's finding aids on the Nazi era, LAGIS (Hessen), Epidat (Jewish gravestones), the Frankfurter Personenlexikon, Oorlogsbronnen and Open Archives (Netherlands), the German casualty lists of 1914-1919 (CompGen), refugees in Switzerland, the Österreichisches Staatsarchiv, the US Holocaust Memorial Museum, holocaust.cz (Theresienstadt), Yad Vashem and the Bundesarchiv Gedenkbuch — and collections (see
*Collections* below), with deep links to Matricula, the Frankfurt museum libraries'
catalogue and NARA.

It was Ankai, a standalone Worker, then an API inside this site's Worker
(`/api/admin/ankai/*`) until 2026-12-19. It moved out because it was hard to debug there
and the Worker's 15 s limit cut off every search that went through the fetch-proxy. The
site's Worker has no archive code, no `ANKAI_DB`, no `ANKAI_CACHE` and no proxy settings
any more; the D1 database `ankai` and the KV namespace still exist at Cloudflare, unbound.

| Piece | Where |
| --- | --- |
| Command line | `.claude/skills/archivsuche/search.mjs` |
| Module (used by `suchabo`) | `.claude/skills/archivsuche/archivsuche.mjs` |
| Adapters, one per source | `.claude/skills/archivsuche/ankai/adapters/` |
| Fan-out, ranking, parsers, transport | `.claude/skills/archivsuche/ankai/lib/` |
| Provider catalog — the one place a source is registered | `.claude/skills/archivsuche/ankai/providers.ts` |
| Local FlareSolverr | `.claude/skills/archivsuche/docker-compose.yml` |
| Saved searches | the `suchabo` skill, `.claude/skills/suchabo/` |

The code is TypeScript run by Node directly (type stripping, Node 23.6 or later; imports
carry `.ts`, and no syntax that cannot simply be erased, such as parameter properties).
No build step, no new dependency: `node:sqlite` holds the Gedenkbuch copy.

**How the web-flow sources are reached.** Arcinsys, Yad Vashem and Arolsen are stateful
web flows. `lib/transport.ts` keeps their cookies across calls and redirects, and gets past
a block in three steps: direct; then FlareSolverr (`FLARESOLVERR_URL`, default
`http://localhost:8191/v1`), which solves a challenge on the start page and hands back
clearance cookies and its user agent; then the fetch-proxy in plain mode
(`FETCH_PROXY_URL`, token from `FETCH_PROXY_TOKEN` or, when unset,
`gh variable get FETCH_PROXY_TOKEN -R boredland/intensive-dance`, held in memory only).
On 2026-12-19 all three answered directly from this machine. Through FlareSolverr alone
(forced with `ARCHIVSUCHE_WEG=flaresolverr`) all three worked too, in 3 to 9 s. Through the
proxy only Yad Vashem did: the proxy follows redirects itself and does not return
Set-Cookie, so Arcinsys lost its `executionId` and Arolsen its session, which read as
"no hits". Those two never use the proxy. Its `render=1` mode answered 504 after 90 s even
for example.org, and nothing depends on it.

Arcinsys is queried through the JSON behind its own result table
(`search_doSearch.action`), so it pages and reports its real total; the Worker version
parsed the first ten rendered rows. Hessen (`arcinsys`), Niedersachsen (`arcinsys-ni`) and
Schleswig-Holstein (`arcinsys-sh`) run the same software on separate servers, so one factory in
`adapters/arcinsys.ts` makes all three. The result tree counts the hits per archive; the source line prints
that, and `--archiv ISG` posts the archive's node instead of the root, so only its hits come back. That is how the
Institut für Stadtgeschichte Frankfurt is searched: its holdings are in Arcinsys Hessen, with no interface of its own.

APERTUS (`apertus`) is read through the two POSTs of its own result page: `queryfacet.php` for the
counts per archive and kind, `queryOneExt.php` for the rows. It has no common ranking, so the
adapter takes the groups in turn. It answers in ISO-8859-1 and joins words with OR unless told
`AND`.

LAGIS (`lagis`) is read through the JSON interface its new site calls
(`www.lagis-hessen.de/de/api/gsearch/sn/<module>`), which has no bot check although the pages do. Four
modules about people are searched, at most two requests at a time: with more, the server drops
connections. The global search (`sn/lagis`) exists but ranks field names first for any surname that
is also a trade. The Frankfurter Personenlexikon (`personenlexikon`) has a surname search only; each
hit's article is read for life dates and GND.

Epidat (`epidat`) is a local copy (`lib/epidat.ts`, `epidat.sqlite` in the data folder, 90 MB). The site
is behind Anubis, but the Steinheim-Institut publishes every entry as TEI under CC BY 4.0 on
`gitlab.rlp.net/epidat/data`: one archive of 25 MB, loaded on the first search, after 30 days, or by
`search.mjs epidat-aktualisieren`. A new copy replaces the old one only when it is complete. It is fetched
with `node:https`, because GitLab answers Node's `fetch` with 406 (`Sec-Fetch-Mode: cors`). 1,033 of
48,041 files were broken in the export itself on 2027-01-01 and are counted, not hidden.

The Bundesarchiv (`bundesarchiv`) is a local copy too (`lib/bundesarchiv.ts`, `bundesarchiv.sqlite`, 540 MB): 54 of the
finding aids it publishes as EAD-XML under CC0 on `open-data.bundesarchiv.de/ddb-bestand`, chosen in `HOLDINGS`. Its own
search, invenio, shows nothing without an account, and the DDB has only part of the files. Loading 800 MB takes about a minute
and happens only by `search.mjs bundesarchiv-aktualisieren`; a broken connection is retried, and the old copy stays
until the new one is complete. The live test checks that each listed file still exists.

Oorlogsbronnen (`oorlogsbronnen`) is read through the SPARQL endpoint its `llms.txt` offers to programs
(`sparql.ldmax.nl/wo2net`, CC BY-NC-SA 4.0); the site itself has a bot check and is only linked. A search sends three queries:
count and page at the same time, then the details of that page. Only letters and digits of the name get into a query.

The Österreichisches Staatsarchiv (`oesta`) is the OpenSearch feed its site describes (`/OpenSearch/?q=&si=&format=rss`, 25 hits from any start
number). Too many hits come back as one hit titled "Error" with a total of 1, which the adapter turns into an error. `parametersuche.aspx` finds 0 for
names the feed finds, so do not link to it.

Refugees in Switzerland (`schweiz`) are a local copy of two lists (`lib/schweiz.ts`, `schweiz.sqlite`, 57 MB), loaded on the first search,
after 90 days, or by `search.mjs schweiz-aktualisieren`. The Federal Archives' files come from the LINDAS SPARQL endpoint by following
the archive plan (`isOrWasIncludedIn+`), which takes seconds; filtering titles by name there takes half a minute. Only files begun by 1950
are kept, later ones are about people who may be alive. Geneva's register is a PDF, read by the position of its columns.

The US Holocaust Memorial Museum (`ushmm`) is its Blacklight catalogue as JSON (`/search/catalog.json?q=`, one entry at `/search/catalog/<id>.json`).
The entry carries the whole text of transcripts and finding aids, which `seite` searches for the name. It treats ü, ue and u alike. Paging is by page number.

ANNO (`anno`) is the undocumented JSON interface of the Austrian National Library's search page (`/anno-suche/rest/search/complex`, ten issues an answer, `from=` counts
from 1; `snippet` gives the lines of one issue). A phrase with `~2` finds both orders of a name, and the server folds ü/ue and ß/ss. With no hits the field
`documents` is missing. `--jahre` or `--ort` without `--sources` asks `zeitungen`, `hebis` and `anno`.

The casualty lists (`verlustlisten`) are CompGen's data entry system (`des.genealogy.net/eingabe-verlustlisten/search`, HTML, 50 a page). Every form field
has to be in the address, empty ones too, or the bare form comes back without an error. Whole words are compared, "Müller" and "Mueller" apart and
"Friedrich" without "Friedr.", so each form is one request, twelve at most, and their lists are paged through one after the other. The whole data set is also CC0 on Zenodo
(10.5281/zenodo.18330751) should the site ever fail.

The Mémorial de la Shoah (`memorial-shoah`) is its site's person search (`/resultat.php?type_rech=rap`, HTML, `rows` and `start` free), barred by `robots.txt` and allowed by
the owner at one result page per search. `OR` between words works, but quotes together with it find nothing. The list links by position; `notice.php?q=id:p_…` is the
lasting address. Its expired certificate goes through `lib/lapsed-tls.ts`.

The directories (`adressbuecher`) are CompGen's other database (`adressbuecher.genealogy.net/search`, HTML, 50 a page, `page=` from 0), barred by `robots.txt` and
allowed by the owner at one result page per search. So the other spelling of an umlaut is only named in the note, and the given name is cut to a wildcard (`Herm*`)
instead of asking twice. The site has no filter by year; `--jahre` filters only when its one page holds every hit. `seite` adds book and page.

The Gazette (`gazette`) is its open feed (`/all-notices/notice/data.json?text=`, Open Government Licence, personal data excepted). `robots.txt`
asks for ten seconds between requests, so the adapter queues them, one per spelling, four at most; it also repeats a 503 once. Joined with `OR` the
feed drops the marked line and returns the top of the page. Umlauts find nothing there. `seite` reads the text layer of the page's PDF.

Open Archives (`openarchieven`) is its official interface (`api.openarchieven.nl/1.1`, four requests a second). `-`, `&`, `*`, `~` and `>` in a name are
commands there, so only letters and digits are sent. The place of birth is compared as a whole, so "Frankfurt" is asked in three spellings. Its
German labels are machine-made; the adapter translates the Dutch ones. With no hits the field `docs` is missing.

holocaust.cz (`holocaust-cz`) is its German search form by GET (`searchSurname`, `searchFirstname`; `?q=` filters nothing and shows
chance victims). A page without "Gefunden: N" is therefore an error, never an empty result. Accents are ignored there but "Mueller" is
another name than "Müller", so both are asked, one after the other.

The Deutsches Zeitungsportal (`zeitungen`, `adapters/zeitungen.ts`) uses the same interface's `newspaper-issues` index. A hit
is a page on which the words stand close together (`"Franz Oppenheimer"~3`); two words that merely share a page mean nothing. `--jahre` and
`--ort` filter by publication date and town. Sorting by date is not possible there. Requests sometimes hang, so each gets three
attempts. It carries `savedSearch: false`: a saved search asks it only when it names it, because the ranking shifts as
newspapers are added.

The Hessian libraries' newspapers (`hebis`, `hwk1.hebis.de`, Visual Library) are searched at the address of the site's search form
(`/search?operation=searchRetrieve&query=<CQL>`). The quick search looks the same but covers the years 1914 to 1918 only. Quoted words match
exactly; unquoted ones are stemmed, and "Oppenheimer" then brings every "Oppenheim". `dc.date>=` and `within` return wrong counts, so the years
are listed one by one. The result page links hit pages only for the first wording of an OR; for the others the link goes to the
search inside the issue.

Three sources read chosen houses through the search interface of the Deutsche Digitale Bibliothek
(`adapters/ddb.ts`, version 2, open without a key, metadata CC0): `dhm`, `ddb-archive` and `ddb-museen`. The
lists of houses are in that file, by the DDB's own provider names; a house whose name changes there drops out
silently, so the live test checks each one. Never boost with `*:*` in the query: it scores 64 million
entries and times out.

The Saarland's denazification files (`saarland`) are one XML finding aid, imported by hand with
`search.mjs saarland-import` (`lib/saarland.ts`), because the server gives it to browsers only. It names
thousands of people and stays in the data folder, out of git.

The Jüdisches Museum Berlin (`jmberlin`) is read like Proveana, one result page per search. Its proof of
work takes longer, so `fetchPage` sits it out in a FlareSolverr session. `LANG: en-US` in the compose file
matters: without it the browser sends `Accept-Language: C.UTF-8`, and the museum's server answers 500; in
German FlareSolverr no longer recognises Cloudflare's check page. The National Library of Israel has closed its
search page to programs since 2027-01-01; it is asked through its API instead.

**The Gedenkbuch, live and kept.** The Bundesarchiv Gedenkbuch is a stateful JSF app with
no API; its one machine-readable output is the CSV export of a result list.
`adapters/gedenkbuch.ts` does what a visitor does: the name search, then the export (three
requests, 2 to 6 s), reading the form's field names from the page because JSF renumbers
them. Every row it gets is upserted into the local copy, `~/.orca/bots/rahlbot/archivsuche/
archivsuche.sqlite` (`ARCHIVSUCHE_DATEN` or `--daten` to change). When the Gedenkbuch does
not answer, the copy is searched instead and the source line says "über lokale Kopie".

Until 2026-12-19 only the copy was searched, filled by hand from browser exports, and it
had never been filled. A complete copy was tried and dropped: `apps.bundesarchiv.de`
disallows all crawling in its `robots.txt`; an empty search returns nothing; restricting
the name search to surnames is ignored by the server; and the export is built row by row
(`S*`, 44,430 rows: 8.5 minutes; one birth year, 3,920 rows: no answer in 10 minutes), so
26 letters or 95 birth years would cost the Bundesarchiv hours of work. Above 2,000 hits
the adapter does not export and asks for a first name instead (`Cohn`: 2,652).
`search.mjs gedenkbuch-laden <term> … | --liste <file>` preloads chosen names, ten seconds
apart; `gedenkbuch-import <csv>` still reads a browser export.

Re-loading is safe: rows upsert on `(source, source_id)`, and `source_id` is the entry id
from the export's link column (`…/gedenkbuch/de866687`). The export is semicolon-separated
and latin1-encoded; the loader sniffs the delimiter and falls back to windows-1252, without
which every umlaut in a victim's name turns into a replacement character. A deportation is
kept as a note, not as the place of death, which is how the copy showed it until
2026-12-19. Its plain-http redirect after each form post answers 404; `lib/transport.ts`
keeps such redirects on https.

**Checked source by source (2026-12-19)**, with "Paul Ehrlich", "Sally Fleisch", "Käthe
Löwenthal", "Frank" and a name that does not exist, each over two pages:

- Jüdisches Museum: the search shows twelve results a page and a count ("121 Resultate");
  the adapter read only the first page and called its card count the total, and on a search
  without result it returned the page's featured objects as twelve hits. It now pages, takes
  the site's count, answers no hits on "0 Resultate", and includes biographies and stories.
- Kalliope: searched creator and title only, which missed letters to and about the person
  (248 instead of 334 for Paul Ehrlich). It now sends all words to every field, as Kalliope's
  own search does.
- Arolsen: `GetPersonList` answers 1,000 rows a page, and only the first was read, so for a
  common name the matches after the first thousand soundalikes were lost. It now reads up
  to five pages and says so when there are more. Each call took 40 to 60 s that day, so the
  source gets at least 300 s whatever `--timeout` says (`minTimeoutMs`).
- Matricula's link set `ort`, which the form ignores; it is `place`. NARA's link searched
  `<name> NSDAP` with a filter the catalog ignores; it now searches `"Surname, Given"`, how
  its name files are titled.
- EHRI, Arcinsys, Shoah-Memorial and Yad Vashem: totals, paging (no duplicates across
  pages), umlauts and links correct. Shoah-Memorial searches biography texts, so a hit can be
  someone whose text mentions the name.

**Per-source state.** Every source in `perSource` carries a `state`: `ok` and `no-hits` are
answers; `not-configured` (a setting is missing), `unreachable` (error, timeout, block, a
page we no longer parse, or too many hits to fetch) and `empty` (a local copy with no rows,
such as the Historisches Museum's object list; the Gedenkbuch is asked live) mean the
source said nothing. Adapters signal the last three by throwing `SourceUnavailable`
(`ankai/lib/unavailable.ts`), never by returning an empty list: until 2026-12-19 a missing
token, Arolsen's outage and the never-loaded Gedenkbuch all came back as "0 hits",
indistinguishable from a person with no records. A web-flow source that got through only
via FlareSolverr or the proxy says so (`route`). Each source has 60 s (`--timeout`), Arolsen
at least 300.

**Saved searches.** `.claude/skills/suchabo/search-watch.mjs` imports `archivsuche.mjs`,
stores searches in `~/.orca/bots/rahlbot/suchabos/suchabos.json` and, run weekly, reports
hits it has not seen per search and source (key: source plus id, else source plus link). A
source that did not answer keeps its previous state, so its new hits surface on the next
run that reaches it instead of being swallowed. Tested offline in `test/suchabo.test.ts`
with a fake module.

**Sensitive data.** These records concern persecuted and named individuals. Only
finding-aid metadata that the upstreams publish openly is stored; everything else is
deep-linked. The `role` field is a provenance hint from the holding collection (a
Spruchkammer file → `perpetrator`), never a verdict about a person.

**Collections.** Since 2026-12-19 the same fan-out also searches collections (objects,
books, photographs), each an ordinary adapter: `hmf` (the Historisches Museum Frankfurt's
published object PDF, 14,708 short titles with Wayback links, downloaded once into the data
folder and searched with German spelling folding; its online collection is offline),
`cjh` (Center for Jewish History, New York: the whole Primo catalogue of the Leo Baeck Institute, YIVO and three partners, the name as a phrase both ways round), `digibaeck` (its digitized Leo Baeck part, only on request since `cjh` contains it), `nli` (National
Library of Israel with the Central Archives for the History of the Jewish People, `api.nli.org.il/openlibrary/search`, needs a free `NLI_API_KEY` from the environment or
`~/.config/rahlbot/nli.env`, 1,000 requests quota; the total is in the header `totalarticles`, a failure comes as plain text with status 200; `seite` reads the MARC record), `imj` (Israel Museum, Jerusalem), `staedel` (the Städel's Digital Collection through the JSON
search its own page calls, `/api/search?q=&lang=de&p=`, pages of 120; each work page is read for
acquisition and provenance chain), `mak` (the Museum Angewandte Kunst's "Sammlung digital": its
HTML search form, pages of 50, and each object page for participants, inventory number and the
"Zugang" field, which the full text also covers), `kassel` (Hessen Kassel Heritage's object database, its HTML keyword
search, pages of 24; later pages exist only in the session of the search, so paging repeats it), `hanau` (the Museen Hanau's
site search, since they have no object database; pages of 20), `ubffm` (the UB Frankfurt's Digitale Sammlungen,
Compact Memory included: one full-text search over all collections through FlareSolverr, since a
bot check sits in front and `robots.txt` bars `?query=`; owner's decision 2027-01-01; each hit links
up to five pages with a hit), `proveana` and `lostart` (the German Lost Art Foundation's
two databases; no API, an Anubis proof-of-work wall in front, so the result page is read through
FlareSolverr, one request per search and no entry pages; `robots.txt` bars `/search`, not
`/de/suche`; the full searches are also link-outs), `rose-valland` (the French ministry's 2,210 works recovered after 1945, MNR: one weekly CSV under Licence Ouverte 2.0,
kept as `rose-valland.json`, 11 MB, and renewed after 30 days or by `search.mjs rose-valland-aktualisieren`; the site's own search is
built in the browser, so the copy is searched, names in running text and footnotes included, with the place of the match shown), `agorha` (two databases of the
Institut national d'histoire de l'art, CC BY 4.0: the art trade in occupied France, RAMA, and collectors of Asian art; 3,210 entries
through the documented export, flattened to text and kept as `agorha.json`, 15 MB, for 60 days or until `search.mjs agorha-aktualisieren`;
the export's page token runs out within minutes and then gives a short answer without an error, so each part has a minimum count;
the name search is shared with `rose-valland`, `lib/french-search.ts`), `dodis` (Diplomatic Documents of Switzerland, open API, CC BY 4.0: its
search joins words with OR and splits compounds, "Goldschmidt" finds gold, so persons and organisations are kept only with the name in
their title, and documents, asked as a phrase, only when the name is found in title, summary, name list or the opened text of the first 24), `ajr` (AJR Journal, London, since 1946: the
site's own full-text search, about 10 s, any string of letters, issue and page only; the PDFs of up to three hits are read for the passage,
more only through `seite`; not in saved searches), `museum-digital` (the global
instance's JSON API, which holds every regional one, Hessen included; each hit's object page is
read in German for dating, events and picture), `europeana` (Search API, needs a free
`EUROPEANA_KEY` from the environment or `~/.config/rahlbot/europeana.env`; without it the source is
`not-configured`), `internetarchive` (catalogue fields, `--mediatyp`) and `ia-volltext` (OCR full
text). Added 2026-12-31, `mak`, `kassel`, `hanau`, `ubffm`, `rose-valland`, `agorha`, `dodis`, `ajr` and `cjh` 2027-01-01. `search.mjs seite <url>` reads one entry
of Arcinsys, APERTUS, LAGIS, Epidat, the Personenlexikon, Proveana, Lost Art, Rose Valland, AGORHA, Dodis, the AJR Journal, the Center for Jewish History, CompGen's directories, the Mémorial de la Shoah, the National Library of Israel, the Jüdisches Museum Berlin, Hessen Kassel Heritage, the Museen Hanau or the UB on request (`ankai/lib/entry-page.ts`); for a UB page with a hit
that is its OCR text from `/download/fulltext/plain/<id>`, which has no bot check. The Israel Museum sits behind
a browser check that only FlareSolverr's own browser passes (`lib/fetch-page.ts`), 10 to 20 s
a search. NLI is searched in Latin letters OR Hebrew (`--hebraeisch`, else guessed by
`lib/hebrew.ts` and labelled as a guess); Hebrew titles are printed as originals for the
calling agent to translate. `search.mjs wayback <url>` lists Wayback snapshots of an address.

**Tests.** Two layers, split so ordinary runs stay deterministic while upstream changes
still get caught.

`npm test` runs the offline tests in `test/ankai/` — adapters and the transport against a
mocked `fetch` with canned upstream shapes, plus the parsers, the fan-out and relevance ranking. No network, so a regression in
our mapping code fails immediately.

`npm run test:drift` hits the real archives and asserts the structural contracts the
adapters depend on. Several are reverse-engineered and carry no promise of stability:
Arolsen's `ITS-WS.asmx` session protocol, Arcinsys detail markup, Kalliope's CQL indexes,
GND MARC 100/400. A failure names the source that changed shape — the difference between a
diagnosable break and a search that silently returns nothing.

Throttling is not drift. Arolsen and Arcinsys both rate-limit hard, so those tests skip on
a timeout or non-200 and only fail on a genuine shape change. The Yad Vashem and Arcinsys
search contracts run directly and skip when the runner's datacenter IP is blocked; on this
machine all nine passed on 2026-12-19.

The `Archivquellen prüfen` workflow runs it daily at 06:00 UTC, so upstream breakage
surfaces as a failed scheduled run rather than as an empty result page weeks later.

## NSDAP membership cards

The `nsdap-kartei` skill (`.claude/skills/nsdap-kartei/`) finds a person in NARA's
digitised NSDAP master file (series 12044361: Ortsgruppenkartei `MFOK`, 2,275 rolls, and
Zentralkartei `MFKL`, 3,168 rolls, about 3,000 frames each). It runs locally, needs no
credentials, and changes nothing on the site.

- **Data.** NARA's own per-page OCR text (`catalog.archives.gov/proxy/extractedText/<naId>`,
  random access with `page`/`limit`) and the TIFFs under `/medialz/…`. There is no full-text
  search over the rolls through that proxy. The roll list (`rollen.tsv`) comes from
  `proxy/records/search?ancestorNaId=12044361&abbreviated=true`. NARA hangs over IPv6 here,
  so the script forces IPv4.
- **Narrowing.** Each series is alphabetical across all its rolls (the letter in a roll name
  is not the initial). Bisection runs over roll starts and then over 40-page blocks. A
  block's key is the majority prefix of the name words on its cards, voted on word tails
  because NARA misreads initials (Fraktur I as F/L/J, Krebs as Hrebs), and extended by the
  first name because long surnames are sorted by first name. MFOK files spelling variants
  together (Hermann/Herrmann). When a first pass finds no surname, a second pass treats that
  Kölner-phonetic group as "before".
- **Cards.** A frame often holds two cards of different people; `splitCards` keeps them
  apart, and fields are only ever read from one card. Fields from NARA's text are guesses
  marked `[?]`. `bild` fetches the TIFF, crops it to the card with sharp and saves a JPEG
  for the bot to read itself.
- **In the archive search.** The search itself is `suche.mjs` (`createKartei`), used by the
  CLI and by the archive search's `nsdap-kartei` adapter. That source is `onRequestOnly`: it
  joins a search only when `--sources` names it or `--kartei` is given, never a search over
  all sources and never a saved search that does not list it, because of its run time, the
  number of NARA requests and the sensitivity of a membership card.
- **Origin.** The approach comes from the private nzs project. Its transcription API (D1) is
  offline, and its Gemma/Mistral OCR needs keys this skill does not use.
- **Tests.** `test/nsdap-kartei.test.ts` runs offline against real NARA OCR text in
  `test/fixtures/nsdap-kartei/`. Tested live in Dec 2026: 9 of 12 name/series probes found
  the card. Very common surnames (Müller) are the weak spot; see the skill's *Grenzen*.

## Ausschreibungen

Calls worth her time (Förderaufrufe, Preise, Residenzen, paid commissions, Stellen) are
collected by the `ausschreibungen` skill (`.claude/skills/ausschreibungen/`) into
`~/.orca/bots/rahlbot/ausschreibungen/cfps.json`, and listed, filtered and marked as seen
there. `sammeln.mjs` is the former `scripts/scrape-cfps.mjs`; `test-filter.mjs` checks the
filters against real announcements (`node .claude/skills/ausschreibungen/test-filter.mjs`).

Until 2026-12-19 a GitHub Action ran it nightly, committed `src/data/cfps.json`, showed it
on `/admin/cfps/` and mailed a digest to the `cfp_subscribers` table (0 recipients). The
workflow, the admin page, `/api/admin/cfps/*`, `/api/cfps/notify` and
`/api/cfps/unsubscribe` are gone. The table and migration `0005_cfp_subscribers.sql` stay
in `rahlwes-newsletter`, untouched; nothing reads them. The file's 34 entries were copied
to the local file before the removal.

Every run records one state per source (`letzterLauf.zustaende`): `ok` (something matched),
`keine-passenden` (entries read, none hers), `leer` (the source offered not a single entry,
which means its markup changed), `nicht-eingerichtet` and `fehler`. `quellen` and `liste`
print them with the counts, so a source that was not read never looks like "nothing new".
`sammeln --quelle a,b --trocken` reads single sources without saving.

Checked source by source on 2026-12-19 against each site:

- H-Net had failed every run since the move ("fetch failed"): it answers the first request
  with a cookie and a redirect to itself, and fetch follows redirects without cookies. Its
  listing now goes through a cookie jar with a pause before the redirect (followed at once
  it answered 429), and its teasers (kind, subject fields, text) are read from the listing
  instead of one detail request each. The second page is often refused with 429 and then
  left out.
- Kulturstiftung des Bundes had read 0 entries every night: its patterns said `[sS]` and
  `s*` where `[\s\S]` and `\s*` were meant. It now reads each scheme with its deadline,
  including recurring ones ("immer am 31. Januar und 31. Juli").
- Museumsbund had the same `s*` typo in its deadline pattern and did not request `date`.
- EVZ was read by the AI proxy, which stored the listing page as every call's link, gave
  "Würde & Teilhabe" the deadline of the call next to it (15.02. instead of 01.02.2027),
  and returned nothing once the proxy answered 401. The TYPO3 list carries link, deadline
  and teaser, and is read directly.
- Secession: the current year's page is a bare "Secession" page once the call is over, not a
  404, so both years are read and checked by title.
- `CFP_PATTERN` ended in `\b` after word stems, so "Stipendium", "Fellowships" and
  "Residenzen" never matched; `TOPIC_PATTERN` matched "art" inside "Stuttgart" and "start";
  feeds kept newsletters that mention "Förderprogramme"; Royal Historical Society links
  carried `utm_*` and came back as new. All fixed; a deadline in prose ("bis zum
  15. Dezember 2026 bewerben") is now read too.
- Added: Hessischer Museumsverband (`museumsverband-hessen.de/feed/`), for her region.
  Looked at and left out: the Deutsches Zentrum Kulturgutverluste feed (last item February
  2026), Kulturamt Frankfurt and Hessische Kulturstiftung (no answer from here), Bundesstiftung
  Aufarbeitung (403), Kulturfonds Frankfurt RheinMain (a JavaScript page with no content
  for a scraper).
- Stadt Köln (Kulturförderung) now lists only one matching page; Köln is not her region,
  and the source stays as it was.

## PDF tools and transcription

Two local skills for documents she receives; neither touches the site.

- **`pdf-zusammenfuehren`** (`.claude/skills/pdf-zusammenfuehren/pdf.mjs`): merge PDFs and
  scans (JPG/PNG embedded unchanged, TIFF via `mutool convert`) in the order given, with page
  ranges, one bookmark per source file and a title; split, rotate, remove pages. pdf-lib does
  the work; `qpdf` tells a password-protected PDF (refused) from one with only permission
  locks or a damaged xref (opened, and the output says so). Never writes over an existing
  file without `--ueberschreiben`.
- **`handschrift-ocr`** (`.claude/skills/handschrift-ocr/ocr.mjs`): a searchable PDF plus
  `.txt`/`.md` from scans, including Kurrent and other handwriting. The agent reads the page
  images itself and writes `seite_NNNN.txt`; the script splits pages (`mutool draw`, long
  edge at most 2000 px), measures ink to flag blank pages (contact sheet to confirm), runs
  Tesseract as a draft and for line boxes, keeps progress in `plan.json` so a long document
  can be done in batches and resumed, flags pages with many `[?]`, and builds the PDF: the
  original pages untouched, an invisible text layer (render mode 3, PT Sans from
  `brand/fonts/` embedded in full, so umlauts, ß and ſ search and copy correctly) placed
  per line. It then reads the text back out of the PDF and warns if it differs. Work folders
  live in `~/.orca/bots/rahlbot/handschrift-ocr/`, never in the repo: the documents are private.
- **Tools.** `mutool`, `tesseract` (with `deu`, `frk`), `qpdf` come from mise:
  `mise use -g conda:poppler conda:tesseract conda:qpdf conda:ghostscript conda:mupdf conda:ocrmypdf`.
  The only npm addition is `@pdf-lib/fontkit` (devDependency) for the Unicode font.
- **Tests.** `test/pdf-zusammenfuehren.test.ts` and `test/handschrift-ocr.test.ts` build
  their sample documents in code (no real scans in the repo). The parts that need
  `mutool`, `qpdf` or `tesseract` skip where those are missing, as on CI; the text layer
  and its Unicode round trip are tested everywhere.

## Analytics

Cloudflare Web Analytics, enabled for `next.rahlwes.eu`. The beacon is rendered by
`DefaultLayout.astro` from `PUBLIC_CF_BEACON_TOKEN`; without that variable nothing is
emitted, so local builds and forks stay unmeasured.

It is written out explicitly rather than left to the zone's automatic injection, which
rewrites buffered HTML and is unreliable for the streamed SSR responses this site sends.

**Deploy with `npm run deploy`, not a bare `wrangler deploy`.** The token is inlined at
build time, so deploying without rebuilding ships whatever `dist/` happens to hold — which
is how the beacon silently vanished from production once already. `npm run deploy` builds
first, and the build reads `.env`.

**A push to `main` also deploys, and that build has no `.env`.** Cloudflare's git-connected
"Workers Builds" (visible as a second check on every commit) builds and deploys each push by
itself, from build variables stored on that build, not from `.env`. `PUBLIC_TURNSTILE_SITEKEY`,
`PUBLIC_CF_BEACON_TOKEN` and `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG` are set there, so a push is
enough. Without them the page ships without the Turnstile widget (the contact form then
refuses every visitor) and without the beacon; `npm run verify:origin` check 12 fails when
they are missing. To change one, see AGENTS.md: it takes the `cf` CLI, Wrangler's token has no
access to the Builds API.

**Why not a self-hosted tracker.** Counterscale and similar tools count *unique* visitors
by writing a `Last-Modified` value into the browser cache and reading it back through
`If-Modified-Since`. EDPB Guidelines 2/2023 name caching mechanisms in paragraph 42 as
access to terminal equipment, so that needs opt-in consent under § 25 TDDDG — a banner,
on every page. Cloudflare's beacon sets no cookie, writes no `localStorage` and does not
fingerprint (verified in a browser: zero cookies, empty storage), so it needs no banner.
The trade is real: no unique-visitor counts. On a portfolio a banner would suppress more
signal than the extra metric returns.

`datenschutz.mdx` describes exactly this and nothing else. It previously declared Google
Analytics with cookies, user profiles and stored IPs, inherited from the Squarespace
import and untrue since the migration.

## Design tokens

Brand colours are carried over from the previous Squarespace theme and live in
two places that must stay in sync: `theme.config.ts` (injected as CSS variables
by `DefaultLayout.astro`) and the fallbacks in
`src/assets/scss/base/_root.scss`.

- ink `#6f534f`, accent `#6673b6`, neutral `#c4bab4`, outline `#b6664f`
- PT Sans (400/700) via Astro's font API — the typeface of the old site

## Deployment

The custom domain `next.rahlwes.eu` is declared in `wrangler.jsonc`. The zone
already lives in the Cloudflare account, so `npm run deploy` provisions the
route and certificate on first run.

The switch from `next.rahlwes.eu` to `rahlwes.eu` is a checked procedure: see
[docs/CUTOVER.md](./docs/CUTOVER.md), and `npm run verify:origin -- <origin> <staging|production>`
proves it against a running origin.
