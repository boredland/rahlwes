# Umschalten von next.rahlwes.eu auf rahlwes.eu

Reihenfolge einhalten. Jeder Schritt nennt, woran man erkennt, dass er erledigt ist.
`npm run verify:origin` prüft den Stand gegen eine laufende Adresse; es verschickt keine Mails.

Stand der Prüfung: 2026-12-08, gegen die echte Lage gelesen (Cloudflare-API, DNS, beide Hosts).

## Was heute ist

- `rahlwes.eu` ist eine **Squarespace-Seite hinter Cloudflare**. Die Zone liegt im selben
  Cloudflare-Konto wie der Worker `rahlwes`, es braucht keinen Kontowechsel.
- Auf dem Apex stehen **vier proxied A-Einträge** (`198.185.159.144`, `198.185.159.145`,
  `198.49.23.144`, `198.49.23.145`) und `www` ist ein CNAME auf `ext-cust.squarespace.com`.
- **Mail liegt nicht an der Webseite:** MX am Apex gehen an Google Workspace, `send.` und
  `marketing.` laufen über Cloudflare. Das Umschalten ändert nur A, AAAA und CNAME der Seite.
- Alle 20 URLs, die die alte Seite in ihrer Sitemap führt, enden auf `next.rahlwes.eu` auf einer
  Seite mit 200 (geprüft; die Journal-Pfade ohne Schrägstrich über ein 307, siehe `redirects.ts`).
- Newsletter: **1** bestätigter Abonnent, **0** verschickte Kampagnen, **0** CFP-Abonnenten.
  Es gibt also keine ausgelieferte Mail mit einem Link auf `next.rahlwes.eu`.

## Wer macht was

| Schritt | Wer | Warum nicht ich |
|---|---|---|
| 3 Rechte Nachgefragt-Video | Anka | Zusage des Historischen Museums |
| 5 Keystatic-GitHub-App | Anka | Nur der App-Besitzer kann die Callback-URL ergänzen (die Einstellungen sind privat) |
| 4 Web-Analytics-Token | entscheiden, dann ich | Siehe Schritt 4 |
| 11a DNS-Einträge löschen | ich, nach deiner Freigabe | Schaltet die Seite um, nicht rückholbar ohne Schritt R |
| 15, 16 Search Console, Bing | Anka | Eigenes Konto, Domain-Bestätigung |
| 19 RSS | Anka | Entscheidung |

## Vor dem Umschalten (alles noch auf next.rahlwes.eu)

1. Pläne 001, 002 und 006 eingespielt und `node scripts/verify-origin.mjs https://next.rahlwes.eu staging` endet mit Exit 0 (12 Prüfungen). **Stand 2026-12-08: 12 von 12.**
2. `TURNSTILE_SECRET_KEY` ist als Worker-Secret gesetzt (**erledigt**, `npx wrangler secret list`). Das Kontaktformular wurde einmal im echten Browser abgeschickt und die Mail kam an (**offen**: Headless-Chromium bekommt kein Turnstile-Token, das lässt sich nur von Hand prüfen).
3. Die Rechte am Nachgefragt-Video und an den Untertiteln sind mit dem Historischen Museum Frankfurt geklärt. **Offen.** Ebenso schriftlich: die Rechte an Pauline Wernigs Illustrationen. Der Footer zeigt sie auf jeder Seite.
4. **Web Analytics.** In der Zone `rahlwes.eu` besteht seit 2023-07-05 ein Zonen-Eintrag (Tag `d18c6f1e…`, `auto_install: true`). Sein Token ist **nicht** das in `PUBLIC_CF_BEACON_TOKEN`, und dieses gehört zu keinem Eintrag, den die API in einem der fünf Konten zeigt. **Offen, zu klären vor dem Umschalten:** Welches Token zählt auf `rahlwes.eu`? Prüfen, indem im Dashboard unter Web Analytics beide Einträge geöffnet werden und nachgesehen wird, welchem Host sie Aufrufe zuordnen. Dann das richtige in Schritt 8 eintragen.
5. Keystatic-GitHub-App (github.com/settings/apps): Homepage-URL `https://rahlwes.eu/keystatic` und Callback-URL `https://rahlwes.eu/api/keystatic/github/oauth/callback` **zusätzlich** zu den bestehenden eintragen (siehe `.env.example`, Zeilen 11–13). Ohne das funktioniert die Anmeldung unter `/keystatic` auf der neuen Adresse nicht. Die `next`-Adresse bleibt eingetragen, bis der Rückweg nicht mehr gebraucht wird.
6. Turnstile-Widget `rahlwes` führt beide Hostnamen: `next.rahlwes.eu` und `rahlwes.eu`. **Erledigt** (`cf turnstile widgets list`).
7. Keine Testadresse auf `@example.com` verwenden; solche Adressen bouncen und schaden dem Absenderruf (AGENTS.md).
8. **Cloudflare Workers Builds:** Die Variablen `PUBLIC_TURNSTILE_SITEKEY`, `PUBLIC_CF_BEACON_TOKEN` und `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG` sind dort seit 2026-12-08 gesetzt, ein Push reicht. Nur `PUBLIC_CF_BEACON_TOKEN` kann sich beim Umschalten ändern (Schritt 4). Ändern mit dem `cf`-CLI, nicht mit Wrangler (siehe AGENTS.md).
9. **DNS gesichert:** `docs/dns-backup-rahlwes.eu.json` enthält die 18 Einträge, die die Zone selbst pflegt (die 11 von Cloudflare verwalteten, darunter alle `cf-bounce.*` und der AAAA von `next`, sind schreibgeschützt und fehlen mit Absicht). Aktuell halten: nach jeder Änderung an den Einträgen neu erzeugen, sonst stimmt der Rückweg nicht. Vor dem Umschalten gegen die Zone vergleichen: `node scripts/restore-squarespace-dns.mjs` muss `nothing to restore` melden.

## Umschalten

Zuerst der Code (ein Commit), danach die DNS-Einträge. **Nicht umgekehrt:** Fehlt der Code, liefert die neue Domain eine Seite, die sich selbst noch `next` nennt; fehlt die Domain, ist der Commit wirkungslos.

10. `astro.config.mjs`, Zeile 47: `site: 'https://rahlwes.eu'`. Das schaltet zugleich `noindex` aus und `robots.txt` auf `Allow` (`src/layouts/DefaultLayout.astro` Zeile 56, `src/pages/robots.txt.ts` Zeile 9).
11. `src/newsletter/email.ts`, Zeile 12: `SITE_ORIGIN = 'https://rahlwes.eu'`. Daraus entstehen Bestätigungs-, Abmelde- und `List-Unsubscribe`-Links in jeder Mail.
12. `.github/workflows/scrape-cfps.yml`, Zeile 69: neue Adresse für `/api/cfps/notify`.
13. `wrangler.jsonc`, Zeile 70: Route auf `rahlwes.eu` ändern. **`next.rahlwes.eu` bleibt vorerst als zweite Route** (für den Rückweg und bis die 301 steht): `"routes": [{ "pattern": "rahlwes.eu", "custom_domain": true }, { "pattern": "next.rahlwes.eu", "custom_domain": true }]`. Danach ist `next` kein `noindex`-Spiegel mehr, sondern dieselbe Seite mit `rahlwes.eu` als kanonischem Host; Prüfung 4 von `verify-origin` stellt sicher, dass alle Sitemap-Adressen `rahlwes.eu` nennen.
14. **Commit, aber noch nicht pushen.** Ein Push löst Cloudflares Build aus, der ohne die DNS-Änderung an `wrangler deploy` scheitern würde (Schritt 15) und die Seite nicht verändert.
15. **DNS-Einträge löschen und deployen, in dieser Reihenfolge, in einem Zug.** Das ist der einzige Moment, in dem die Seite offline sein kann. Die Dauer ist **geschätzt, nicht gemessen**: ein Deploy dauert bisher 40 bis 60 Sekunden, bis dahin gibt es für den Apex keinen Eintrag.
    1. Die vier A-Einträge des Apex löschen und den CNAME `www`, **einzeln über ihre ID**, nicht „alle Einträge des Namens". Eine Abfrage nach dem Namen `rahlwes.eu` liefert auch MX, TXT und CAA, und eine Schleife darüber nimmt die Mail mit (bestätigt in der Praxis, siehe Quellen unten). Nur diese fünf; MX, TXT und die `cf-bounce.*`-Einträge nicht anfassen. Vorher `node scripts/restore-squarespace-dns.mjs` ausführen und prüfen, dass es `nothing to restore` meldet: Dann ist die Sicherung aktuell.
    2. Sofort `npm run deploy` (nicht `wrangler deploy`, siehe README „Analytics"). Ohne Schritt 1 meldet der Deploy `Hostname 'rahlwes.eu' already has externally managed DNS records [code: 100117]`; das ist der Hinweis, dass Schritt 1 fehlt. Bei 100117 ist das Skript **schon hochgeladen**, nur die Domain-Bindung fehlt: Eintrag löschen und `npm run deploy` wiederholen genügt, ein Neubau ist nicht nötig.
    3. `www.rahlwes.eu` ist danach **leer**: Eine Custom Domain deckt nur den exakten Host ab. Wer `www` aufruft, soll auf den Apex kommen. Dafür eine Weiterleitungsregel `www` → Apex anlegen und einen proxied A-Eintrag `www` → `192.0.2.0` (Platzhalter ohne Ziel, die Regel fängt die Anfrage ab). Vorher ist `www` nach dem Löschen nicht erreichbar, und die alte Seite hat `www` auf den Apex weitergeleitet, es gibt also eingehende Links darauf.
16. `node scripts/verify-origin.mjs https://rahlwes.eu production` muss mit Exit 0 enden (Prüfung 12 eingeschlossen). **Bleibt etwas rot, nicht freigeben, sondern Rückweg R.**
17. Danach pushen. Cloudflares Build läuft mit den Build-Variablen aus Schritt 8; ohne zweites Deploy prüfen, dass Widget und Beacon da sind.

## Rückweg R

Wenn Schritt 16 rot bleibt oder die Seite nicht erreichbar ist, **in dieser Reihenfolge**:

1. Die Route `rahlwes.eu` aus `wrangler.jsonc` nehmen (Commit nicht nötig, `wrangler deploy` genügt) und deployen. Das entfernt die Custom Domain samt dem DNS-Eintrag, den Cloudflare dafür angelegt hat.
2. `CLOUDFLARE_ACCOUNT_ID=cd1e88db5a44de0f45317275cbcef879 node scripts/restore-squarespace-dns.mjs --apply` spielt die vier A-Einträge und den `www`-CNAME zurück (ohne `--apply` zeigt es nur, was fehlt). Mail wird nicht angefasst.
3. `curl -sI https://rahlwes.eu/` muss wieder `server: cloudflare` mit dem Squarespace-Cookie `crumb` zeigen.
4. **Nicht getestet:** das echte `--apply` des Skripts. Der Trockenlauf und die Anfrage (`cf --dry-run`) sind geprüft, ein Schreibzugriff auf die produktive Zone nicht. Wer den Rückweg braucht, liest die Ausgabe von Schritt 2 genau.

## Nach dem Umschalten

18. Google Search Console: Domain-Property `rahlwes.eu` anlegen, `https://rahlwes.eu/sitemap-index.xml` einreichen, die alte `sitemap.xml` entfernen. Sie leitet danach per 301 auf `sitemap-index.xml`.
19. Bing Webmaster Tools: Sitemap einreichen (Copilot antwortet aus Bings Index).
20. Mit einer eigenen Adresse (nicht `@example.com`) den Newsletter abonnieren und prüfen, dass der Bestätigungslink auf `rahlwes.eu` zeigt (`SITE_ORIGIN`).
21. README und REDAKTION.md: `next.rahlwes.eu` durch `rahlwes.eu` ersetzen; ebenso `.env.example` (Zeilen 11–12) und die User-Agent-Texte in `src/ankai/lib/http.ts` (Zeile 3) und `scripts/scrape-cfps.mjs` (Zeile 17).
22. RSS-Abonnenten der alten Seite verlieren den Feed (`/journal?format=rss` liefert danach HTML, heute auf der alten Seite `application/rss+xml`). Entscheidung der Betreiberin: keine RSS-Ausgabe.
23. `docs/dns-backup-rahlwes.eu.json` und `scripts/restore-squarespace-dns.mjs` behalten, bis die Squarespace-Seite nicht mehr gebraucht wird. Danach löschen: Die Sicherung enthält die Squarespace-Adressen, die dann veraltet sind.

Quellen für die Reihenfolge in Schritt 15: Cloudflare-Doku „Custom Domains" („You cannot create a Custom
Domain on a hostname with an existing CNAME DNS record"; Cloudflare legt den Eintrag selbst an) und der
Praxisbericht furkancolak.net „Wrangler will not overwrite a DNS record" (100117, Skript schon hochgeladen).

`next.rahlwes.eu` danach per 301 auf `rahlwes.eu` leiten und aus `wrangler.jsonc` nehmen.

**Achtung, das gilt nicht mehr, sobald `next` an derselben Route hängt.** `noindex` und `Disallow` hängen
an `site`, nicht am Host der Anfrage: Der Build mit `site: 'https://rahlwes.eu'` liefert auf **beiden**
Hosts `Allow: /` und `index, follow`. Gemessen am Entwurfs-Build (2026-12-08): `next.rahlwes.eu` ist dann
indexierbar, nur die Canonical auf `rahlwes.eu` verweist auf die Hauptseite. Das ist ein Duplikat, das
Suchmaschinen meist auflösen, aber nicht sicher. Deshalb: die Route `next.rahlwes.eu` **nur so lange
behalten, wie der Rückweg gebraucht wird (Tage, nicht Wochen)**, dann Schritt 24. Wer das nicht will,
nimmt `next` schon in Schritt 13 aus der Route und akzeptiert, dass der Rückweg dann Schritt R 1 und 2
braucht und `next` danach neu angelegt werden muss.

24. Route `next.rahlwes.eu` aus `wrangler.jsonc` nehmen, deployen, in Cloudflare unter Workers → rahlwes →
    Domains prüfen, dass nur `rahlwes.eu` steht. Optional vorher eine 301-Regel `next.rahlwes.eu/*` →
    `https://rahlwes.eu/$1` in der Zone, damit alte Links (Mails, Chats) nicht ins Leere laufen.

## Beim Lesen aufgefallen, nicht Teil des Umschaltens

- Der SPF-Eintrag des Apex nennt `include:_spf.scw-tem.cloud` (Scaleway Transactional Email). Im Repo
  kommt dieser Absender nirgends vor. Wer ihn nicht kennt, sollte ihn prüfen: Ein unbekannter
  Absender in SPF darf mit `-all` Mail senden, die als von `rahlwes.eu` kommt.
- `_dmarc.rahlwes.eu` ist `p=none`, `_dmarc.send.` und `_dmarc.marketing.` sind `p=reject`.
