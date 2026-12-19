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

## Vor dem Umschalten (alles noch auf next.rahlwes.eu)

1. Pläne 001, 002 und 006 eingespielt und `node scripts/verify-origin.mjs https://next.rahlwes.eu staging` endet mit Exit 0 (12 Prüfungen). **Stand 2026-12-08: 12 von 12.**
2. `TURNSTILE_SECRET_KEY` ist als Worker-Secret gesetzt (**erledigt**, `npx wrangler secret list`). Das Kontaktformular wurde einmal im echten Browser abgeschickt und die Mail kam an (**offen**: Headless-Chromium bekommt kein Turnstile-Token, das lässt sich nur von Hand prüfen).
3. Die Rechte am Nachgefragt-Video und an den Untertiteln sind mit dem Historischen Museum Frankfurt geklärt. **Offen.** Ebenso schriftlich: die Rechte an Pauline Wernigs Illustrationen. Der Footer zeigt sie auf jeder Seite.
4. **Web Analytics.** In der Zone `rahlwes.eu` besteht seit 2023-07-05 ein Zonen-Eintrag (Tag `d18c6f1e…`, `auto_install: true`). Sein Token ist **nicht** das in `PUBLIC_CF_BEACON_TOKEN`, und dieses gehört zu keinem Eintrag, den die API in einem der fünf Konten zeigt. **Offen, zu klären vor dem Umschalten:** Welches Token zählt auf `rahlwes.eu`? Prüfen, indem im Dashboard unter Web Analytics beide Einträge geöffnet werden und nachgesehen wird, welchem Host sie Aufrufe zuordnen. Dann das richtige in Schritt 8 eintragen. **Der Zonen-Eintrag hat `auto_install: true`:** Cloudflare kann damit selbst ein zweites Beacon in Antworten schreiben, zusätzlich zu dem, das `DefaultLayout` aus `PUBLIC_CF_BEACON_TOKEN` rendert. Auf der heutigen Squarespace-Seite geschieht das **nicht** (gemessen: kein `data-cf-beacon` im HTML), ob es bei Worker-Antworten geschieht, ist nicht belegt. Nach dem Umschalten messen: `curl -s https://rahlwes.eu/ | grep -o 'data-cf-beacon' | wc -l` muss **1** ergeben. Bei 2 den Eintrag im Dashboard (Web Analytics → Manage site) auf „Enable with JS Snippet installation" stellen. Was `lite: true` an diesem Eintrag ausschließt, ist nicht geklärt, und ob `datenschutz.mdx` danach noch stimmt, ist zu prüfen.
5. Keystatic-GitHub-App (github.com/settings/apps): Homepage-URL `https://rahlwes.eu/keystatic` und Callback-URL `https://rahlwes.eu/api/keystatic/github/oauth/callback` **zusätzlich** zu den bestehenden eintragen (siehe `.env.example`, Zeilen 11–13). Ohne das funktioniert die Anmeldung unter `/keystatic` auf der neuen Adresse nicht. Die `next`-Adresse bleibt eingetragen, bis der Rückweg nicht mehr gebraucht wird.
6. Turnstile-Widget `rahlwes` führt beide Hostnamen: `next.rahlwes.eu` und `rahlwes.eu`. **Erledigt** (`cf turnstile widgets list`).
7. Keine Testadresse auf `@example.com` verwenden; solche Adressen bouncen und schaden dem Absenderruf (AGENTS.md).
8. **Cloudflare Workers Builds:** Die Variablen `PUBLIC_TURNSTILE_SITEKEY`, `PUBLIC_CF_BEACON_TOKEN` und `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG` sind dort seit 2026-12-08 gesetzt, ein Push reicht. Nur `PUBLIC_CF_BEACON_TOKEN` kann sich beim Umschalten ändern (Schritt 4). Ändern mit dem `cf`-CLI, nicht mit Wrangler (siehe AGENTS.md). **Ein Aufruf mit einem Schlüssel fügt hinzu, er ersetzt nicht das ganze Set** (gemessen am 2026-12-08 mit einer Testvariable: vorher drei, mit Testvariable vier, danach wieder drei). Trotzdem danach zurücklesen: `cf builds workers get <tag> | jq '.production_settings.environment_variables | keys'` muss alle drei nennen.
9. **DNS gesichert:** `docs/dns-backup-rahlwes.eu.json` enthält die 18 Einträge, die die Zone selbst pflegt (die 11 von Cloudflare verwalteten, darunter alle `cf-bounce.*` und der AAAA von `next`, sind schreibgeschützt und fehlen mit Absicht). Aktuell halten: nach jeder Änderung an den Einträgen neu erzeugen, sonst stimmt der Rückweg nicht. Vor dem Umschalten gegen die Zone vergleichen: `node scripts/restore-squarespace-dns.mjs` muss `nothing to restore` melden.

10. **Zonenregel `browser locale de` (Weiterleitungsregel, `http_request_dynamic_redirect`, ID `421a295a…`).** Sie leitet `/` auf `/de` um, aber **nur für den Host `next.rahlwes.eu`** (Ausdruck mit `http.host eq "next.rahlwes.eu"`, gemessen am 2026-12-08: 302 für `Accept-Language: de`, 200 für `en`). Auf `rahlwes.eu` greift sie nicht, dort gibt es kein Problem mit `/` → `/de`. Der Worker bedient `/de/…` an Ort und Stelle (`src/worker.ts`, `withoutGermanPrefix`), die Canonical bleibt ungeprefixt, es ist also ein Duplikat unter `next`, kein toter Link. Nach dem Umschalten die Regel löschen: Dann kann der Worker `/de/*` per 302 auf den ungeprefixten Pfad leiten (Kommentar in `worker.ts`), und `next` hat keine zweite URL pro Seite mehr. Vorher nichts tun.

## Umschalten

Zuerst der Code (ein Commit), danach die DNS-Einträge. **Nicht umgekehrt:** Fehlt der Code, liefert die neue Domain eine Seite, die sich selbst noch `next` nennt; fehlt die Domain, ist der Commit wirkungslos.

11. `astro.config.mjs`, Zeile 47: `site: 'https://rahlwes.eu'`. Das schaltet zugleich `noindex` aus und `robots.txt` auf `Allow` (`src/layouts/DefaultLayout.astro` Zeile 56, `src/pages/robots.txt.ts` Zeile 9).
12. `src/newsletter/email.ts`, Zeile 12: `SITE_ORIGIN = 'https://rahlwes.eu'`. Daraus entstehen Bestätigungs-, Abmelde- und `List-Unsubscribe`-Links in jeder Mail.
13. Entfällt: Workflow und Route der Ausschreibungen-Mails wurden am 2026-12-19 entfernt (die Ausschreibungen laufen jetzt lokal im Skill `ausschreibungen`).
14. `wrangler.jsonc`, Zeile 70: Route auf `rahlwes.eu` ändern. **`next.rahlwes.eu` bleibt vorerst als zweite Route** (für den Rückweg und bis die 301 steht): `"routes": [{ "pattern": "rahlwes.eu", "custom_domain": true }, { "pattern": "next.rahlwes.eu", "custom_domain": true }]`. Danach ist `next` kein `noindex`-Spiegel mehr, sondern dieselbe Seite mit `rahlwes.eu` als kanonischem Host; Prüfung 4 von `verify-origin` stellt sicher, dass alle Sitemap-Adressen `rahlwes.eu` nennen.
15. **Der Umschalt-Commit liegt auf dem Zweig `cutover-draft` (Worktree `~/Documents/rahlwes-cutover`), nicht auf `main`.** Cloudflare baut und veröffentlicht **jeden Push auf `main` selbst** (Vorschauen für andere Zweige sind aus, `previews_enabled: false`). Ein Push dieses Commits auf `main` führt die Umschaltung also **ohne euer Zutun** aus: Cloudflare versucht `wrangler deploy` mit der neuen Route, und scheitert es an den DNS-Einträgen (100117), steht `main` auf einem Stand, der nicht deploybar ist; sind die Einträge schon weg, geht die Seite ohne Prüfung live. Deshalb wird der Commit **erst in Schritt 18** nach `main` gebracht, nachdem Schritt 17 grün war.
16. **DNS-Einträge löschen und deployen, in dieser Reihenfolge, in einem Zug.** Das ist der einzige Moment, in dem die Seite offline sein kann. Die Dauer ist **geschätzt, nicht gemessen**: ein Deploy dauert bisher 40 bis 60 Sekunden, bis dahin gibt es für den Apex keinen Eintrag.
    1. Die vier A-Einträge des Apex löschen und den CNAME `www`, **einzeln über ihre ID**, nicht „alle Einträge des Namens". Eine Abfrage nach dem Namen `rahlwes.eu` liefert auch MX, TXT und CAA, und eine Schleife darüber nimmt die Mail mit (bestätigt in der Praxis, siehe Quellen unten). Nur diese fünf; MX, TXT und die `cf-bounce.*`-Einträge nicht anfassen. Vorher `node scripts/restore-squarespace-dns.mjs` ausführen und prüfen, dass es `nothing to restore` meldet: Dann ist die Sicherung aktuell.
    2. **Vorher, vor dem Löschen:** `.env` in den Worktree legen und prüfen, **dann** bauen. Ein `git worktree` kopiert ignorierte Dateien nicht: `~/Documents/rahlwes-cutover` hat **keine** `.env` (am 2026-12-08 geprüft), und der Entwurfs-Build von diesem Tag trägt deshalb weder Turnstile-Widget noch Beacon (`widget: 0 beacon: 0`). Ohne diesen Schritt geht `rahlwes.eu` ohne Kontaktformular live, und Prüfung 12 meldet es erst, wenn die Seite schon erreichbar ist.
       1. `ln -s ~/Documents/rahlwes/.env ~/Documents/rahlwes-cutover/.env`
       2. `npm run build` im Worktree (etwa 20 Sekunden).
       3. **Prüfen, bevor irgendein Eintrag gelöscht wird:** `awk '/class="cf-turnstile"/{w=1} /data-cf-beacon/{b=1} END{print "widget:", w+0, "beacon:", b+0}' dist/client/index.html` muss `widget: 1 beacon: 1` sagen. Bei `0` nicht weitermachen.
       Danach (das `dist/` ist gerade gebaut und enthält die drei `PUBLIC_*`-Werte): Erst dann die Einträge löschen und **sofort** ein nacktes `npx wrangler deploy` auf dieses frische `dist/` geben. Das verkürzt die Zeit ohne Apex-Eintrag um den Build, und die README-Regel (nie ein altes `dist/` deployen) bleibt erfüllt, weil es gerade gebaut wurde. Ohne das Löschen aus 16.1 meldet der Deploy `Hostname 'rahlwes.eu' already has externally managed DNS records [code: 100117]`; das ist der Hinweis, dass die Einträge noch da sind. Bei 100117 ist das Skript **schon hochgeladen**, nur die Domain-Bindung fehlt: Eintrag löschen und `npx wrangler deploy` wiederholen genügt, ein Neubau ist nicht nötig.
    3. `www.rahlwes.eu` ist danach **leer**: Eine Custom Domain deckt nur den exakten Host ab. Wer `www` aufruft, soll auf den Apex kommen. Dafür eine Weiterleitungsregel `www` → Apex anlegen und einen proxied A-Eintrag `www` → `192.0.2.0` (Platzhalter ohne Ziel, die Regel fängt die Anfrage ab). Vorher ist `www` nach dem Löschen nicht erreichbar, und die alte Seite hat `www` auf den Apex weitergeleitet, es gibt also eingehende Links darauf.
17. `node scripts/verify-origin.mjs https://rahlwes.eu production` muss mit Exit 0 enden (Prüfung 12 eingeschlossen). **Bleibt etwas rot, nicht freigeben, sondern Rückweg R.**
18. Danach den Zweig `cutover-draft` nach `main` bringen (`git switch main && git merge --ff-only cutover-draft && git push`). Ab jetzt stimmt `main` mit dem Stand auf der Domain überein; ohne diesen Schritt würde der nächste Push (zum Beispiel der tägliche Ausschreibungs-Lauf um 05:00 UTC) die Seite mit der **alten** Konfiguration neu bauen und die Route `rahlwes.eu` wieder entfernen. Cloudflares Build läuft mit den Build-Variablen aus Schritt 8; ohne zweites Deploy prüfen, dass Widget und Beacon da sind.

## Rückweg R

Wenn Schritt 17 rot bleibt oder die Seite nicht erreichbar ist, **in dieser Reihenfolge**. Es genügt nicht, nur die Route zu entfernen: Dann bliebe `site` auf `rahlwes.eu`, `next.rahlwes.eu` wäre ein indexierbarer Spiegel mit Canonical auf die (wieder) Squarespace-Seite, und `SITE_ORIGIN` ließe neue Bestätigungsmails auf den Apex zeigen, der die Verifikation nicht kennt.

1. **Den Stand vor dem Umschalten deployen.** Vor Schritt 18 (Commit noch nicht auf `main`): im Hauptordner `git switch main`, `npm run deploy`. Nach Schritt 18: `git revert <Umschalt-Commit>`, pushen, Cloudflares Build abwarten, dann `npm run deploy`. Beides stellt `site: 'https://next.rahlwes.eu'`, `SITE_ORIGIN` und die Route `next.rahlwes.eu` allein wieder her. Die Route `rahlwes.eu` verschwindet dabei aus der Konfiguration, **und das Entfernen der Custom Domain räumt den DNS-Eintrag auf, den Cloudflare dafür angelegt hat** (aus der Cloudflare-Doku geschlossen, **nicht ausprobiert**). Ohne den Revert würde der nächste Push die Route wieder anbringen.
2. Prüfen, dass der Apex keinen Worker-Eintrag mehr hat: `cf dns records list --zone b8bbc431816d1a3308cd8518f1f55eaa` darf für `rahlwes.eu` nur die MX, TXT und, falls schon zurückgespielt, die A-Einträge zeigen, keinen von Cloudflare verwalteten (schreibgeschützten) A oder AAAA. Steht dort noch einer, die Domain im Dashboard unter Workers → rahlwes → Domains entfernen, **bevor** Schritt 3 läuft: Die vier A-Einträge daneben anzulegen wird sonst abgelehnt oder von der Custom Domain überstimmt.
3. `CLOUDFLARE_ACCOUNT_ID=cd1e88db5a44de0f45317275cbcef879 node scripts/restore-squarespace-dns.mjs --apply` spielt die vier A-Einträge und den `www`-CNAME zurück (ohne `--apply` zeigt es nur, was fehlt). Nur diese fünf; Mail wird nicht angefasst, und die Cloudflare-eigenen Einträge (`cf-bounce.*`) sind schreibgeschützt und werden gar nicht erst versucht.
4. `curl -sI https://rahlwes.eu/` muss wieder `server: cloudflare` mit dem Squarespace-Cookie `crumb` zeigen.
5. **Nicht getestet:** das echte `--apply` des Skripts und ob die Custom Domain beim Entfernen ihren Eintrag wirklich löscht. Der Trockenlauf und die Anfrage (`cf --dry-run`) sind geprüft, ein Schreibzugriff auf die produktive Zone nicht. Wer den Rückweg braucht, liest die Ausgabe von Schritt 3 genau und prüft Schritt 2 zuerst.

## Nach dem Umschalten

19. Google Search Console: Domain-Property `rahlwes.eu` anlegen, `https://rahlwes.eu/sitemap-index.xml` einreichen, die alte `sitemap.xml` entfernen. Sie leitet danach per 301 auf `sitemap-index.xml`.
20. Bing Webmaster Tools: Sitemap einreichen (Copilot antwortet aus Bings Index).
21. Mit einer eigenen Adresse (nicht `@example.com`) den Newsletter abonnieren und prüfen, dass der Bestätigungslink auf `rahlwes.eu` zeigt (`SITE_ORIGIN`).
22. README und REDAKTION.md: `next.rahlwes.eu` durch `rahlwes.eu` ersetzen; ebenso `.env.example` (Zeilen 11–12) und die User-Agent-Texte in `.claude/skills/archivsuche/ankai/lib/http.ts` (Zeile 2) und `.claude/skills/ausschreibungen/sammeln.mjs` (`USER_AGENT`).
23. RSS: **erledigt, nichts zu tun.** Die neue Seite beantwortet die alten Feed-Adressen `/journal?format=rss` und `/journal-en?format=rss` selbst mit `application/rss+xml` (`serveLegacyFeed` in `src/worker.ts`, über `run_worker_first`), dazu die neuen `/journal/rss.xml` und `/en/journal/rss.xml`. Die Beiträge der alten Feeds (sechs deutsche, ein englischer) behalten ihre Squarespace-GUIDs, Abonnenten bekommen sie also nicht doppelt. Nach dem Umschalten prüfen: `curl -sI 'https://rahlwes.eu/journal?format=rss' | grep -i content-type` zeigt `application/rss+xml`. Auf Jonas' Auftrag gebaut (2026-12-18); die frühere Notiz „keine RSS-Ausgabe“ gilt nicht mehr.
24. `docs/dns-backup-rahlwes.eu.json` und `scripts/restore-squarespace-dns.mjs` behalten, bis die Squarespace-Seite nicht mehr gebraucht wird. Danach löschen: Die Sicherung enthält die Squarespace-Adressen, die dann veraltet sind.

Quellen für die Reihenfolge in Schritt 16: Cloudflare-Doku „Custom Domains" („You cannot create a Custom
Domain on a hostname with an existing CNAME DNS record"; Cloudflare legt den Eintrag selbst an) und der
Praxisbericht furkancolak.net „Wrangler will not overwrite a DNS record" (100117, Skript schon hochgeladen).

`next.rahlwes.eu` danach per 301 auf `rahlwes.eu` leiten und aus `wrangler.jsonc` nehmen.

**Achtung, das gilt nicht mehr, sobald `next` an derselben Route hängt.** `noindex` und `Disallow` hängen
an `site`, nicht am Host der Anfrage: Der Build mit `site: 'https://rahlwes.eu'` liefert auf **beiden**
Hosts `Allow: /` und `index, follow`. Gemessen am Entwurfs-Build (2026-12-08): `next.rahlwes.eu` ist dann
indexierbar, nur die Canonical auf `rahlwes.eu` verweist auf die Hauptseite. Das ist ein Duplikat, das
Suchmaschinen meist auflösen, aber nicht sicher. Deshalb: die Route `next.rahlwes.eu` **nur so lange
behalten, wie der Rückweg gebraucht wird (Tage, nicht Wochen)**, dann Schritt 25. Wer das nicht will,
nimmt `next` schon in Schritt 14 aus der Route und akzeptiert, dass der Rückweg dann Schritt R 1 und 2
braucht und `next` danach neu angelegt werden muss.

25. Route `next.rahlwes.eu` aus `wrangler.jsonc` nehmen, deployen, in Cloudflare unter Workers → rahlwes →
    Domains prüfen, dass nur `rahlwes.eu` steht. Optional vorher eine 301-Regel `next.rahlwes.eu/*` →
    `https://rahlwes.eu/$1` in der Zone, damit alte Links (Mails, Chats) nicht ins Leere laufen.

## Beim Lesen aufgefallen, nicht Teil des Umschaltens

- Der SPF-Eintrag des Apex nennt `include:_spf.scw-tem.cloud` (Scaleway Transactional Email). Im Repo
  kommt dieser Absender nirgends vor. Wer ihn nicht kennt, sollte ihn prüfen: Ein unbekannter
  Absender in SPF darf mit `-all` Mail senden, die als von `rahlwes.eu` kommt.
- `_dmarc.rahlwes.eu` ist `p=none`, `_dmarc.send.` und `_dmarc.marketing.` sind `p=reject`.
