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
| Ausschreibungen | [/admin/cfps/](https://next.rahlwes.eu/admin/cfps/) | Collected calls (Stipendien, Preise, Residenzen, Aufträge) + digest recipients |
| Admin-Übersicht | [/admin/](https://next.rahlwes.eu/admin/) | Links to all admin interfaces |

The endpoints behind those pages, for when something needs poking by hand:

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/admin/subscribers` | `POST` | Bulk import (`{ emails, locale }`) |
| `/api/admin/subscribers` | `DELETE` | Remove one subscriber (`{ id }`) |
| `/api/admin/subscribers` | `PATCH` | Clear a bounce flag (`{ id }`) |
| `/api/admin/bounces` | `POST` | Run the suppression-list reconciliation now |
| `/api/admin/newsletter/dispatch` | `POST` | Queue a campaign (`{ slug, locale }`) |
| `/api/admin/cfps/subscribe` | `POST` | Add a digest recipient (`{ email }`) |
| `/api/admin/cfps/subscribe` | `DELETE` | Remove a digest recipient (`{ email }`) |

Public newsletter routes, for reference: `/newsletter/` (signup),
`/newsletter/abmelden/` (unsubscribe), `/api/newsletter/subscribe`,
`/api/newsletter/verify`, `/api/newsletter/unsubscribe`. Each exists per locale under
`/en/` and `/fr/` as well.

**No link in a mail acts on GET.** The confirmation link, the unsubscribe link and the
digest's unsubscribe link each open a page with one button that POSTs. Corporate mail
scanners fetch every link in a message: a GET that confirmed would let anyone subscribe a
stranger past the double opt-in, and a GET that unsubscribed would drop readers whose
employer merely scanned the mail.

Two Ausschreibungen routes sit outside `/api/admin` on purpose, and carry their own
credential instead: `/api/cfps/notify` (`POST`) is called by the scrape workflow with
the `CFP_WEBHOOK_SECRET` bearer token, because a GitHub Action has no Keystatic
cookie to present, and `/api/cfps/unsubscribe?token=…` is followed by a digest
recipient who was never an admin.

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
  clients send. The exemption covers exactly `/api/newsletter/unsubscribe` and
  `/api/cfps/unsubscribe`, and only with a valid token in the query string.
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

The archive search (`/api/admin/ankai/search`) searches the German and European archive
systems that matter for research in the name of victims of National Socialism: one query
fans out across EHRI, Arolsen, Kalliope, the Shoah-Memorial Frankfurt, the Jüdisches Museum collection,
Arcinsys, Yad Vashem and an ingested copy of the Bundesarchiv Gedenkbuch, with deep links to
Matricula and NARA. The Deutsche Digitale Bibliothek was dropped on 2026-12-19.

This was Ankai, a standalone HonoX worker on `search.rahlwes.eu`. It moved here in full
and that worker and its repository were deleted on 2026-08-30; this is now the only copy.
It ported cleanly because no adapter depended on Hono — only its auth middleware, its
OpenAPI document and the Zod schemas backing that document did, and none of those survived
the move. Dropped with it: the Scalar `/docs` page and its own `/login`, which the
Keystatic guard replaces.

| Piece | Where |
| --- | --- |
| Adapters, one per source | `src/ankai/adapters/` |
| Fan-out, relevance ranking, parsers | `src/ankai/lib/` |
| Provider catalog — the one place a source is registered | `src/ankai/providers.ts` |
| Endpoints | `src/pages/api/admin/ankai/` |
| Client | the `archivsuche` skill, `.claude/skills/archivsuche/` (there is no search page) |
| Saved searches | the `suchabo` skill, `.claude/skills/suchabo/` (weekly check for new hits) |

Adding a source is still a one-file change: implement an `ArchiveAdapter` and list it in
`providers.ts`. The fan-out and the sources endpoint both read from that catalog, so the
skill's source choice cannot drift from what the server queries.

The search page (`/admin/search/`) was removed on 2026-12-18 in favour of that skill: an
agent asks the same endpoints with the owner's `gh auth token` as the Keystatic cookie.

**Loading the Gedenkbuch.** The Bundesarchiv Gedenkbuch is the one source held locally
rather than queried live: it is a stateful JSF app with no machine-readable URL, and its
only supported export is the CSV of a result set.

1. Search at [apps.bundesarchiv.de/gedenkbuch](https://apps.bundesarchiv.de/gedenkbuch/) —
   a broad surname works, the result list is what gets exported.
2. Click **„Als CSV exportieren"** / *export as csv*.
3. `POST` the file:

   ```sh
   curl -X POST https://next.rahlwes.eu/api/admin/ankai/ingest/gedenkbuch \
     -H "cookie: keystatic-gh-access-token=$(gh auth token)" \
     -H 'origin: https://next.rahlwes.eu' \
     -H 'content-type: text/csv' \
     --data-binary @Gedenkbuch_Ergebnisliste_*.csv
   ```

Re-ingesting is safe: rows upsert on `(source, source_id)`, and `source_id` is the entry id
from the export's link column (`…/gedenkbuch/en866687`). The same person arriving in two
different exports therefore updates one row; a row without a link falls back to name plus
birth date.

The export is semicolon-separated and latin1-encoded, which the loader handles — it sniffs
the delimiter from the header and falls back to windows-1252 when the bytes do not decode
as UTF-8. Both matter: parsed as comma-separated the file yields one cell per row and
ingest silently stores nothing, and read as UTF-8 every umlaut in a victim's name or
birthplace turns into a replacement character.

**Access.** Everything sits under `/admin`, so the Keystatic guard is the only gate —
push access to the content repo rather than the shared password Ankai used. That includes
`POST /api/admin/ankai/ingest/gedenkbuch`, which rewrites the corpus from a CSV export.

**Bindings.** `ANKAI_DB` and `ANKAI_CACHE` point at the D1 database and KV namespace the
standalone worker used, so nothing had to be migrated. They are prefixed because a bare
`DB` or `CACHE` would read as this site's own.

**Optional upstream secret.** `FETCH_PROXY_TOKEN` (with `FETCH_PROXY_URL`, a plain var in
`wrangler.jsonc`) enables Arcinsys and Yad Vashem. Without it those two report
`not-configured` and every other source still answers.

**Per-source state.** Every source in `perSource` carries a `state`: `ok` and `no-hits` are
answers; `not-configured` (a secret is missing), `unreachable` (error, timeout, or a page we
no longer parse) and `empty` (the local Gedenkbuch copy has no rows) mean the source said
nothing. Adapters signal the last three by throwing `SourceUnavailable`
(`src/ankai/lib/unavailable.ts`), never by returning an empty list: until 2026-12-19 a
missing token, Arolsen's outage and the never-loaded Gedenkbuch all came back as
"0 hits", indistinguishable from a person with no records.

**Saved searches.** `.claude/skills/suchabo/search-watch.mjs` stores searches in
`~/.orca/bots/rahlbot/suchabos/suchabos.json` and, run weekly, reports hits it has not seen
per search and source (key: source plus id, else source plus link). A source that did not
answer keeps its previous state, so its new hits surface on the next run that reaches it
instead of being swallowed. Tested offline in `test/suchabo.test.ts` with a fake search
script.

**Sensitive data.** These records concern persecuted and named individuals. Only
finding-aid metadata that the upstreams publish openly is stored; everything else is
deep-linked. The `role` field is a provenance hint from the holding collection (a
Spruchkammer file → `perpetrator`), never a verdict about a person.

**Tests.** Two layers, split so ordinary runs stay deterministic while upstream changes
still get caught.

`npm test` runs the offline tests in `test/ankai/` — adapters against a mocked `fetch` with canned upstream
shapes, plus the parsers, the fan-out and relevance ranking. No network, so a regression in
our mapping code fails immediately.

`npm run test:drift` hits the real archives and asserts the structural contracts the
adapters depend on. Several are reverse-engineered and carry no promise of stability:
Arolsen's `ITS-WS.asmx` session protocol, Arcinsys detail markup, Kalliope's CQL indexes,
GND MARC 100/400. A failure names the source that changed shape — the difference between a
diagnosable break and a search that silently returns nothing.

Throttling is not drift. Arolsen and Arcinsys both rate-limit hard, so those tests skip on
a timeout or non-200 and only fail on a genuine shape change. Yad Vashem needs the
fetch-proxy and skips itself without `FETCH_PROXY_TOKEN`. On 2026-12-19 this repository had
neither the `FETCH_PROXY_TOKEN` secret nor the `FETCH_PROXY_URL` variable the workflow reads,
so that test has never run in CI.

The `Archivquellen prüfen` workflow runs it daily at 06:00 UTC, so upstream breakage
surfaces as a failed scheduled run rather than as an empty result page weeks later.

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
