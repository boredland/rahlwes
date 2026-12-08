# Umschalten von next.rahlwes.eu auf rahlwes.eu

Reihenfolge einhalten. Jeder Schritt nennt, woran man erkennt, dass er erledigt ist.
`npm run verify:origin` prüft den Stand gegen eine laufende Adresse; es verschickt keine Mails.

## Vor dem Umschalten (alles noch auf next.rahlwes.eu)

1. Die Pläne 001, 002 und 006 sind eingespielt und `npm run verify:origin -- https://next.rahlwes.eu staging` endet mit Exit 0.
2. `TURNSTILE_SECRET_KEY` (Worker-Secret) und `PUBLIC_TURNSTILE_SITEKEY` (`.env`, vor dem Build) sind gesetzt; das Kontaktformular wurde einmal von Hand abgeschickt und die Mail kam an. Prüfen: `npx wrangler secret list`.
3. Die Rechte am Nachgefragt-Video und an den Untertiteln sind mit dem Historischen Museum Frankfurt geklärt.
4. In Cloudflare Web Analytics ist der Hostname `rahlwes.eu` hinzugefügt (das Token ist an Hostnamen gebunden).
5. Keystatic-GitHub-App: Homepage-URL und Callback-URLs für `https://rahlwes.eu/…` ergänzt (siehe `.env.example`, Zeilen 11–12). Ohne das funktioniert die Anmeldung auf der neuen Adresse nicht.
6. Turnstile-Widget in Cloudflare um den Hostnamen `rahlwes.eu` erweitert.
7. Keine Testadresse auf `@example.com` verwenden; solche Adressen bouncen und schaden dem Absenderruf (AGENTS.md).
8. **Cloudflare Workers Builds** (Workers → rahlwes → Settings → Builds): Jeder `git push` auf `main` baut und veröffentlicht die Seite dort selbst, ohne die lokale `.env`. Die Variablen `PUBLIC_TURNSTILE_SITEKEY`, `PUBLIC_CF_BEACON_TOKEN` und `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG` sind dort seit 2026-12-08 gesetzt (ohne sie fehlten Turnstile-Widget und Beacon nach jedem Push). **Beim Umschalten ändern sich zwei davon:** der Turnstile-Sitekey gilt je Hostname (Schritt 6 erweitert das Widget um `rahlwes.eu`, der Schlüssel kann derselbe bleiben), und das Web-Analytics-Token gehört zur Website `next.rahlwes.eu`, für `rahlwes.eu` braucht es ein neues. Ändern mit dem `cf`-CLI, nicht mit Wrangler (siehe AGENTS.md): `cf builds workers edit <tag> --production-settings-environment-variables '{"PUBLIC_CF_BEACON_TOKEN":{"value":"…","is_secret":false}}'`. Prüfen: nach einem Push, ohne vorher neu zu veröffentlichen, `npm run verify:origin -- https://rahlwes.eu production`; Prüfung 12 muss grün sein.

## Umschalten (ein Commit)

9. `astro.config.mjs`, Zeile 44: `site: 'https://rahlwes.eu'`. Das schaltet zugleich `noindex` aus und `robots.txt` auf `Allow` (`src/layouts/DefaultLayout.astro` Zeile 56, `src/pages/robots.txt.ts` Zeile 9).
10. `src/newsletter/email.ts`, Zeile 12: `SITE_ORIGIN = 'https://rahlwes.eu'`. Daraus entstehen Bestätigungs-, Abmelde- und `List-Unsubscribe`-Links in jeder Mail.
11. `wrangler.jsonc`, Zeile 70: Route `rahlwes.eu` als Custom Domain. **Achtung:** das löst die Domain von Squarespace. Vorher die bestehenden DNS-Einträge sichern.
12. `.github/workflows/scrape-cfps.yml`, Zeile 69: neue Adresse für `/api/cfps/notify`.
13. `npm run deploy` (nicht `wrangler deploy`, siehe README „Analytics“). Vor Schritt 8 nicht pushen: Cloudflare würde die Seite sonst ohne Widget und Beacon neu bauen.
14. `npm run verify:origin -- https://rahlwes.eu production` muss mit Exit 0 enden (Prüfung 12 eingeschlossen). **Bleibt etwas rot, nicht freigeben.**

## Nach dem Umschalten

15. Google Search Console: Domain-Property `rahlwes.eu` anlegen, `https://rahlwes.eu/sitemap-index.xml` einreichen, die alte `sitemap.xml` entfernen.
16. Bing Webmaster Tools: Sitemap einreichen.
17. Mit einer eigenen Adresse den Newsletter abonnieren und prüfen, dass der Bestätigungslink auf `rahlwes.eu` zeigt (`SITE_ORIGIN`).
18. README und REDAKTION.md: `next.rahlwes.eu` durch `rahlwes.eu` ersetzen; ebenso `.env.example` (Zeilen 11–12) und die User-Agent-Texte in `src/ankai/lib/http.ts` (Zeile 3) und `scripts/scrape-cfps.mjs` (Zeile 17).
19. RSS-Abonnenten der alten Seite verlieren den Feed (`/journal?format=rss` liefert danach HTML). Entscheidung des Betreibers: keine RSS-Ausgabe.

`next.rahlwes.eu` danach abschalten oder per 301 auf `rahlwes.eu` leiten. Solange der Host nicht
`rahlwes.eu` heißt, bleibt er `noindex` und `Disallow`, also nie neben der Produktion indexierbar.
