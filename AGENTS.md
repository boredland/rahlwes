# Working on this repo

Ann-Kathrin Rahlwes' website. Read [README.md](./README.md) for the architecture and
[REDAKTION.md](./REDAKTION.md) for how she uses it. This file is the things that are
easy to get wrong.

## Verify against production, not against the build

`npm run build` passing proves very little here. The Cloudflare runtime, the D1
bindings and the email service only exist once deployed, so a change to anything under
`src/newsletter/`, `src/pages/api/` or `src/worker.ts` is unverified until it has run
on `next.rahlwes.eu`.

```sh
npm run deploy                       # build + wrangler deploy
npx wrangler d1 execute rahlwes-newsletter --remote --command "SELECT …"
```

`wrangler dev --remote` currently fails with `SESSION bindings must have an "id" field`
— deploy instead of trying to fix that in passing.

Delete test rows when finished. Real sends cost reputation.

## Never send test mail to `@example.com`

Those addresses bounce, and Cloudflare scores bounce rate per sending domain. Use a
real mailbox you control. There are already 41 `deliveryFailed` events on
`send.rahlwes.eu` from exactly this mistake.

Two sending domains, deliberately separate — see *Sending domains* in the README.
Bulk mail must stay on `marketing.rahlwes.eu`.

## The content was imported from Squarespace

A previous importer dropped the inline images and kept the captions. Most pages have
since been restored, but a caption can still stand alone where its photo is gone, so do
not "tidy up" prose that reads as a stray fragment without checking the original.

Checked image by image against the live originals (Dec 2026): every photo on
`/ueber-mich/`, `/journal/familienerforschen/` and the `/projekte/*` pages is in
`src/assets/uploads/` and placed on the German page. Do not repeat this audit from the
old "missing images" counts; they were stale.

The `en` and `fr` project pages have the same blocks, headings, captions and image order as
`de` (compared on the built pages, Dec 2026). Two pairs still differ on purpose:

- `/journal/orteerforschen/`: the English text is Ann-Kathrin's own (`translated: false`),
  with other illustrations and eight images instead of six. Do not rebuild it from `de`.
- `/journal/` (the index): only the English cover image differs.

When a page drifts, restructure it by hand rather than re-running `npm run translate`,
which overwrites the target. Missing sentences go through the DeepLX worker, but check
cited titles and proper names by hand: it rendered the catalogue title differently from
the one on the booklet's cover and turned "Historisches Museum Frankfurt" into "Frankfurt
Historical Museum".

The Squarespace CDN hotlinks are gone: every image is hosted in `src/assets/uploads/`.
`/fuer-museen/` is the worked example of a restored page. Project pages are under
`src/content/projects/`, not `src/content/pages/`, and use `TwoColumn` (exactly one image
per block).

To compare with the originals, fetch `https://rahlwes.eu/<old-path>`. The old paths are
flat and listed in `src/redirects.ts` (`/nal`, `/uebermich`, `/familie-frank`, …); a
`/projekte/…` path 404s there. Compare by image content, not file name: the importer
renamed everything, and a name match once hid a duplicated photo. Check for
byte-identical files first — she reuses illustrations, and Astro deduplicates them anyway.

Facts in the articles were checked against sources on 2026-12-22 (Fritz Bauer Institut for the
Auschwitz trial, Institut für Stadtgeschichte for the registers, the brochure itself for the six
biographies). The register years in `familienerforschen` move every two years, next in 2028. The
Landeszentrale moved to `politischebildung.hessen.de`; its old `hlz.hessen.de` links answer 200 but
land on the home page, so a status check does not find them.

## Layout: `.prose` is capped at the reading measure

`ArticlePage.astro` sets `max-inline-size: var(--font-measure)` (70ch). That is right
for text and wrong for grids and full-width illustrations, which break out of it via
`margin-inline-end` (see `CardGrid.astro`). Do not widen `.prose` globally: journal
posts depend on the narrow measure.

`margin-inline: auto` cannot centre an element wider than its parent — it resolves to
`0` and the element hangs off to one side. The prose column is left-aligned inside
`.container`, so breakouts grow rightward rather than centring.

The header's content stops at 1168 px, and with the enquiry button and three languages the English navigation leaves
23 px next to the logo in a 1200 px wide window, 8 px with a visible scrollbar. A seventh entry or a longer label
needs measuring at 1200 with scrollbars on. The French menu says "Archives" and "Biographies" for that reason: the pages'
full titles pushed the button into a second row on every desktop width. Below 36rem the button has a row of its own, because logo, theme switch and
menu button already fill the first one. Links to `#kontakt` scroll smoothly for up to 2 s, so measure where they land
after that. A heading "Kontakt" in a page's text would take the id `kontakt` from the form.

## Moving the illustrations

The drawings are flat rasters by Pauline Wernig, who no longer has the source files; Ann-Kathrin
says the team may do with them what it likes (her word, not in writing). Before animating a part,
measure what visitors actually see:

- The `TintedBand` crops its picture with `object-fit: cover`. `ueber-mich-band` shows 23% of its
  width on a phone and 44% on a desktop, so the speech bubbles at its outer edges are never seen.
  Cutting them out worked (recomposited, no pixel off by more than 15 of 255), and was thrown
  away for that reason.
- Flat shapes on a flat ground can be cut out by colour. Thin lines on a texture cannot:
  `museen-verstehen`'s orange lines are 2 px wide and sit on a grid, a portrait and a map, and
  inpainting them leaves a pale smear, a reddish streak and a grey bar.
- So the lines stay in the picture and `Illustration.astro` lays a brighter stroke over them, keyed
  by file name. The endpoints were fitted to the measured line centres (the lines end in the
  small black nail heads, not the pin heads). The stroke runs on the `cover` range of the scroll
  timeline, 30-64%; on `entry` it was spent before the picture was fully visible.
- **Pictures side by side in a row move only on a click or tap** (owner, 2026-12-28: a whole row moving with the scroll was too
  much). That is every moving `ImageCard` and the home page's service cards: `onClick` on `Illustration`, `on-click`/`playing` from
  `src/utils/play-on-click.ts`, no hover. Single illustrations keep the scroll. Do not put a new card back on a scroll timeline.
- Cards (`ImageCard`) show the picture at a third of the width and get no stroke. The home page's teapot card does, with the
  hopping lid, on the owner's request (2026-12-28). The spark of `museen-forschen` runs on its card there too (from
  544 px up, as everywhere).
- `museen-vermitteln` has cut-out parts (`LAYERS` in `Illustration.astro`): the picture on the page
  is a plate without the teapot and the note, and each part is a small WebP placed in percent of
  the plate. The teapot stood on the plinth, so the plate has to refill the plinth's orange under
  it; filling with white left a hollow when it lifted.
- Cut the parts from the original with its alpha intact, never from a copy flattened onto white.
  The site has a dark mode (`.darkmode`, body near black), and the first version, cut from a
  white-flattened copy, showed a white outline round the teapot and a glowing block for the note:
  19% of their pixels were off by more than 40 of 255 in dark mode. Keep each part's own alpha and
  edge pixels, and check the recomposite on white, dark grey and black.
- Write the plate lossless (`cv2.IMWRITE_WEBP_QUALITY` above 100). The original is already a lossy
  WebP, and re-encoding it lossy at any quality (88 to 98) changes about 2,600 pixels by more than
  40 of 255 outside the cuts; lossless changes none. The plate is 4.9% smaller than the original
  file, and the plate with both parts (88.6 KB) weighs the same as the original (88.9 KB).
- To compare a composed figure with the original, put both through the same Astro pipeline on one
  page, and put the original next to a copy of itself first: two identical pictures already differ
  by 0.3% of the pixels (2.2% around the 2 px cable) from sub-pixel placement alone. Comparing
  against a file scaled by another tool measured only that tool.
- The audio cable is not redrawn: its 61 dashes sit 4 to 18 px apart, so no regular dash pattern
  matches them (a redrawn one was visibly off from the original). It stays in the plate and a
  light stroke travels along it, like the lines of `museen-verstehen`.
- Small parts load before the big plate they sit on (3 KB against 18 to 85 KB), which showed the
  teapot alone on white for 0.7 s on 3G. A module script in `Illustration.astro` hides the parts
  until the plate has loaded; without the script nothing is hidden.
- `museen-forschen` has one moving part, the orange spark, and no plate: the picture is unchanged and
  a cut-out of the star lies over it, growing to 1.4 and back. A copy that only grows covers the
  original (0 to 3 of 2,808 pixels left showing at any scale up to 1.4); turning it as well left
  13 to 424 pixels of the old star beside the new one. Keep the picture's own pixels in the part:
  replacing the rim with the star's colour moved the part off the picture by up to 114 of 255 at
  rest, against 1 with the original pixels.
- The spark layer is hidden below 544 px (`max-width: 33.99rem`): the star is 21 px wide there, the
  growth moves its points about 4 px, and the layer scaled on its own differed from the picture
  by 49 pixels over 40 of 255. Hidden, the figure equals the picture exactly.
- Teapot and note in `museen-vermitteln` cannot be hidden on a phone the way the spark is: the plate
  has neither, so hiding the layer would delete them from the drawing. They stay in place and only
  their animation starts at 544 px (`min-width: 34rem`). At 390 px the lift would be 5 px. Hide a
  layer only when the picture underneath still shows the part; otherwise switch off its motion.
- The hand holding the polaroid was tried and left alone. Lifted 4 or 8 px, or turned about the
  thumb by 3 or 6 degrees, it showed white streaks across the polaroid and the blue disc: the
  picture under the hand does not exist, and inpainting invents it badly. A part that moves needs
  the ground behind its whole outline, not just a thin rim, wherever it overlaps something that is
  not flat.
- Astro stores byte-identical files once. Putting an unchanged copy of a picture into the uploads
  to compare against it renders the same asset, and a selector on the copy's name finds nothing.
  Compare the figure with the moving layer shown and hidden instead.
- The speech bubble in `digitales-storytelling` grows by 5% about the foot of its tail, so the tail
  stays on the phone. A growing copy leaves 819 pale rim pixels uncovered at 4% (14 of 255 from
  white on average), invisible on white. From 1.06 the original's lower edge line shows as a second
  thin orange stroke under the copy's; the pixel count (262 at 1.1) did not show that, photographs
  at 1.00, 1.04, 1.06, 1.08 and 1.1 did. The layer is lossy at quality 95: 23 KB, against 82 KB
  lossless, and at most 12 of 255 off the picture.
- A scroll timeline tied to the part (`view()`) is wrong for a figure that is already in view when
  the page loads. The bubble sits in the first figure on `/fuer-museen/`, which starts 475 px down,
  so on windows from 900 px high it stood at 0.26 to 0.96 progress with the page unscrolled, i.e.
  enlarged on arrival. No `cover` or `entry` range fixed that on every window (best: 2 of 7 sizes
  failed). It runs on the page scroll instead (`scroll(root block)`, `84px 404px`, on a phone `136px 456px`), which is 0 at
  load whatever the window. That suits only a figure near the top of its page. For every other
  part, check at load (`scrollY` 0) that progress is 0 or 1; the teapot, note, cable, spark and
  the lines of `museen-verstehen` are, on windows up to 3840x2160.
- `schwieriges-erbe` has three moving parts, the two earrings and the bow, cut from the original with
  its alpha (38% of it transparent): the earrings swing about the lobe, the bow about its knot, a few
  times and settling, up to 10 and 7 degrees. Alpha under the parts is 254 to 255 everywhere, so
  nothing is transparent behind them; recomposited, 4 pixels of 3,400 differ by more than 40.
- The picture in the family research section of `/biografieforschung/` is a plate (`schwieriges-erbe-platte.webp`) swapped in by the
  `plate` field of the table entry, not by renaming: the same file is the cover image of the three
  journal articles, which do not go through `Illustration` and must keep earrings and bow. Replacing
  the file would have deleted them there. Check every place a picture is used before replacing it.
- Earrings and bow stand still below 544 px. The earring is 10 px wide there and 10 degrees move its
  lower end 2 px. The plate has none of them, so hiding is not possible, only stopping.
- Their figure starts 3557 px (1440 wide) to 6148 px (390 wide) down `/biografieforschung/` since
  the family research page was merged into it (2026-12-19), so they are at rest at load on every
  common window. On the old `/familienforschung/` it started 1566 to 1721 px down.
- A check that reads a part's visibility right after `networkidle` fails on phones: the lazy plate is
  not loaded yet, so the script keeps the parts at opacity 0 by design. Scroll to the figure and
  wait before judging.
- The amounts are set at the limit of what a measurement allowed, not by feel: each part was moved
  past its amount on the live page, the pixels of bare plate at its old place counted, and the
  extreme step photographed, in light and dark where the ground differs. Teapot: no limit from the
  plate any more, see the next note; 25% used because past it the pot looks like it jumps. Note:
  clean to 4 degrees. Earrings: clean to 10. Bow: 300 bare pixels at 7 degrees, white edges at its
  knot near 8. Spark: clean to 1.4 in both modes. Bubble: clean to 1.05; the count looked fine at
  1.1 and the photograph did not. Raise one only after repeating both, because the count alone
  misses a stripe.
- The orange stripe that limited the teapot to 15% was not missing plate. The teapot part carried
  the pot's own orange shadow (116 pixels), and the plate carried the same shadow at the same
  pixels (116 of 116), so lifting the part floated a second copy of it. The shadow is now cut out
  of the part and stays on the plate; the lift is clean to 34%, photographed in light and dark. When
  a moving part leaves a stripe, compare the part's pixels with the plate's at the same place
  before enlarging the fill.
- Cut a pixel out of a part only where the plate under it is opaque and holds the same colour (within
  8, or within 30 for an orange of its own). The first cut dropped 20 rim pixels as well; at two of
  them the plate is transparent, so the dark page showed through (221 of 255 off the original,
  against 44 before) and 22 more pixels differed by over 40. Recompositing the plate, note and part
  on white, dark grey and black and comparing with the original catches that; the first check missed
  it because it left the note out. The kept cut: 113 pixels dropped, 3 orange left, 154 over 40 as
  before, 732 over 8 against 722.
- The teapot also hops when touched (mouse hover, tap or click; not focusable, nothing for the
  keyboard). The script animates `translate`, which composes with the scroll-driven `transform`
  instead of replacing it, so do not move the scroll lift to `translate` or the hop to `transform`.
  It is the only part with `pointer-events: auto`, works on phones too, and does not run under
  `prefers-reduced-motion`. The hop is 45% of the pot's height (27 px at 1440, 9 at 390), the lid
  170% of its own on top; at its peak the lid stays 85 px (28 at 390) inside the figure's top edge.
  Raised from 30% and 113% on request ("etwas mehr hüpfen", 2026-12-19).
- The lid is cut out of the teapot (`museen-vermitteln-deckel.webp`, the `inner` part of the teapot
  in `LAYERS`), so it rides on the pot's scroll lift and hop and adds its own: seated while the pot
  rises, then higher and later, landing after the pot. Under it the pot has an invented opening (thin
  light rim, dark inside), seen only mid-hop. The lid took every pixel of ring and knob, including
  their antialiased top edge, and the pot is transparent wherever the lid is not opaque, so at rest
  lid over pot equals the old teapot within 1 of 255 on white, dark grey and black. The lid's
  keyframes only go up from the seat: a lid that lags the pot from the start sinks into it.
- The big teapot in `museen-verstehen` hops only its lid (hover, tap, click). Its body stays: the
  magnifier, the hand and the blue disc lie round it and nothing exists behind them. The picture is
  not replaced (the home page card shows it plain); an `opening` layer lies
  over it, the mouth and the squared paper behind the knob, and the lid layer over that. The paper
  was copied from one major square (60 px) to the left, same rows: the shift with the lowest error
  (60 right, 30 up) took a paler patch without the fine lines and showed as a white bar. The lid
  carries the knob's antialiased halo, so at rest the figure is the picture exactly in the source;
  in the browser 81 of 183,000 pixels differ by over 40, at the lid's edge, from resampling. The lid
  rises 12 px: at 16 the knob covered the nail and its paper-coloured halo showed over the lines.
  Asked for a bigger hop (2026-12-19), 18 px (1.5 times) was photographed and the lines broke off
  at the knob; it got larger and more rebounds (7%, 3%, 1%) and 820 ms instead of a higher peak.
- The small teapot on the phone in `museen-vermitteln` hops 160 ms after the big one (35% of its
  height, 12 px at 1440, 4 at 390). It was cut from the plate in git, not from the working copy:
  the cut script reads the picture it rewrites, and a second run on the new plate cut nothing.
  The part keeps only pixels that differ from the refilled plate by more than 8, as for the big pot.
- The speech bubbles of `schwieriges-erbe` take turns growing, the top one to 1.3, the lower to 1.2
  (1.06 and then 1.15 were too quiet for the owner). The limits are the neighbours, not the cut: the
  top bubble meets the circle's edge at 1.4, the lower covers the woman's forehead and reaches the
  man's nose from 1.25. They grow about the root of
  their tail, not its tip: about the tip the lower edge moved away and the original's edge showed
  as a second white line from 1.02. About the root both the round part and the tail are convex, so
  the copy covers the original; photographed clean to 1.4 in light and dark, at 1440 and 390. The
  lower bubble touches the woman's bright forehead, so its cut was separated there by an opening
  and the tail tip kept from the unopened mask.
- `GLOW` takes a stroke `width` per picture. The lines of `museen-verstehen` want 5.5; the cable of
  `museen-vermitteln` keeps 3.2, because its dashes are thinner and a wider light fills the gaps
  between them and spills past. The cable's light is 11% of the line long (was 7%), `span` 47 so it
  keeps the speed it had; the lines of `museen-verstehen` are 22%.
- `biografie-stiften` (Biografieforschung, beside prose through `MediaText moving`, which renders `Illustration embedded` at the
  column's width) has scissors, ribbon and three stars. The plate (`biografie-stiften-platte.webp`, a separate file: the original stays
  for any other use) has neither blades nor ribbon; the blades turn about the screw (13 degrees each, two snips, then shut), the two
  ribbon halves about the balls on the posts (38 degrees, falling down along the posts after the second snip), and all return at the end of the range.
  The ribbon under the steep blade was reconstructed by a polynomial fit of its edges. At rest the parts equal the drawing within
  16 pixels over 40 of 255 on white, dark grey and black. The stars are grown copies over the unchanged picture (1.35; the white one
  at 1.45 covered the camera), one after another. All of it runs on phones too, photographed at 1440 and 390 in light and dark.
- `biografie-aufbauen` (first block of Biografieforschung): the smoke discs hand their pattern on down the chain and the stamp
  rocks (9, 7, 4 degrees, settling) about the middle of its base. Each disc is cut whole from the original (the watercolour runs on
  across the overlaps, so every part of a disc has real pixels). The plate keeps the clouds; each disc is a window, clipped to a
  circle a hair inside its outline, that fades in its right-hand neighbour's picture and then the next one's, and out again, the
  right disc (over the chimney) first and each one to its left 10% of the scroll later. A first version turned the discs
  instead (a disc turned about its centre keeps its outline); the owner preferred the hand-over (2026-12-19). Moving the discs
  themselves was not tried: it needs the grid behind them rebuilt, thin lines on a texture. The stamp needed a plate
  (`biografie-aufbauen-platte.webp`, lossless): table colour under it and the dark ellipse refilled from a fit of the visible
  edge (centre 794.4/1034.6, 98.7 x 21.6). Rest recomposite: 21 pixels over 40 of 255 on white, 13 on dark grey, 27 on black.
  The stamp range starts at 50%: at 43% on a 2160 px window it was tilted at load.
- `biografie-sammeln` (second block of Biografieforschung, `MediaText moving`): the woman hands the dancer figurine to the two
  cupped hands. The plate (`biografie-sammeln-platte.webp`, lossless) has no figurine; the arm behind it was rebuilt, not copied: the
  hidden part of its outline is the harmonic continuation of the visible edges (signed distance to the ground, solved as a Laplace
  problem), its shading the harmonic fill of the visible grey; the sideboard behind the figure is a row interpolation, the ground a
  fit of the flat colour and the ellipse. Row interpolation across the arm and an inpaint gave streaks and cut edges ("zerschnitten",
  owner). The figure part (`-figur.webp`) has its base completed as a clean box where the front hand hid it, and travels 94% of its width
  along a small arc, waits on the receiving hand, and goes back by the end of the range (`translate`, so it composes with nothing else).
  The front hand's thumb and fingers (`-hand.webp`, the grey component plus 2 px, orange ring pixels dropped) lie over it, static.
  Rest recomposite: 263 pixels over 40 of 255 on white, dark grey and black. Defringing the figure's rim (nearest interior colour,
  estimated alpha) made it worse (691) and was dropped; the pale rim is the original's. Photographed at 1440 and 390, light and dark.
- `biografie-mitgestalten` (fourth block of Biografieforschung, `MediaText moving`): the placard is waved about the end of its
  stick (7 degrees right, 3 left, settling; past 3 to the left its corner leaves the picture), the megaphone's lines go out in three
  waves (grow to 1.3 and fade, come back small), and the earrings swing with the `earring-swing` keyframes of `schwieriges-erbe`,
  standing still below 544 px like those. The plate (`biografie-mitgestalten-platte.webp`) has no placard, stick, lines or earrings: the squared paper behind them was copied from whole 35 px grid periods along
  the same row, the paper's left edge is a fitted straight line (0.3 px off), and the face and neck under the earrings a fitted edge
  over the grid. The stick runs on under the hand, which is a static layer above it. The lines are black on transparent and vanished on
  the dark page, in the original too; the plate has none, so the part alone gets `filter: invert(1)` under `.darkmode`.
  Rest recomposite: 0 pixels over 40 of 255 on white and dark grey, 3 on black. Photographed at 1440 in light and dark, at 390 in dark.
  This plate is lossy (quality 95, 108 KB against 377 KB lossless and the original's 98 KB), unlike the rule above: measured, it
  differs from the lossless plate by 0 pixels over 40 (alpha-weighted, alpha unchanged), the same as the original re-encoded at
  95. Measure before following either way; visitors get Astro's resized copies (7 to 71 KB) in any case.
- `museen-konzepte` (Familienbande project page, `TwoColumn moving`): the booklet leafs through itself. Two sheets turn about the spine,
  which runs down at 31.1 degrees: `rotate(31.1deg) skewX() scaleY() rotate(-31.1deg)` keeps the spine still and moves only the free
  edge; a plain `rotate` would lift the sheet off its binding. Plate: back cover and rearmost sheet; front cover, first sheet and hand are a
  static layer on top. The sheets run on as blank paper only where another part hides them, and the typed lines on the front one are a
  copy of those behind it, so the rest recomposite in the source is identical (0 pixels off on white, dark grey and black). On `/fuer-museen/` both cards with the
  booklet move too (`ImageCard moving`); so does the home page's card (`MOVING` in
  `HomePage.astro`, by file name, since the cards are edited in Keystatic). The original file is unchanged.
- `later` on `Illustration` (percent of the scroll, 9 in `TwoColumn`) delays the lines of `museen-verstehen` and the figurine of
  `biografie-sammeln`. On the project pages the first figure stands 1045 to 1290 px down, so without it both were mid-motion
  at load on 1080x1920 and 3840x2160. The figurine now stands at 0 there; two of the four lines still show a light at load
  (progress 0.01 to 0.23). Left so: clearing it needs 15%, and the last line would then light up at the top edge of a 900 px window. The cover images above them do not move, for the same reason.
- `museen-bildmaterial` as an article cover (`Magnifier.astro`, used by `ArticlePage` for that file only): the arm with the
  magnifying glass swings 5 degrees down to the right when touched (mouse hover, tap or click, nothing under reduced motion). The
  cover itself is untouched; the parts are hidden until the movement and again after it. Never let it swing up or left: that uncovers
  half of the man's face and the child's head, which the picture does not contain. The way it swings uncovers squared paper (copied whole periods,
  91 x 90.5 px), the photo's frame (mirrored from its right half) and the photo's upper left corner, scaled back by 1.3 from what the lens shows. `-grund.webp`
  is transparent wherever the arm always covers it. More than 5 degrees needs a new cut. On `/fuer-museen/` the card with it (`ImageCard moving`) swings
  the same way on a click anywhere on the picture. The small one in the overview
  (`familienerforschen.png`) has a transparent ground and nothing behind it, so `ImageCard` turns the whole picture.
  The speech bubble and the pencil beside it are the same case (`WHOLE` in `ImageCard.astro`): one talks about the tip of its
  tail, the other scribbles.
- `museen-vermittlung` (overview of `/fuer-museen/`): the headphones nod 6 degrees about the plug, so the cable stays connected.
  The file itself is 300 px on opaque white; plate and part were cut from `design-ohne-titel-3.webp`, the same drawing at 800 px
  (2 of 90,000 pixels differ by over 40 when scaled down). The paper behind the cups is copied whole grid periods. Plate and part
  are transparent round the drawing (the paper disc stays opaque), so the card has no white tile in dark mode; the edges of hand,
  cable and headphones were unmixed from the white ground, or they would glow there. At rest on white 390 pixels differ by over 40,
  nearly all from the lossy plate; the original re-encoded the same way has 786. `museen-vermittlung.webp` itself is
  unchanged and still opaque where it is used as a plain picture (`/ueber-mich/`, `orteerforschen`).
## Dates in the sitemap come from `updatedAt`, never from git

`src/sitemap-lastmod.ts` gives a page its `<lastmod>` from the entry's `updatedAt`, else its
`publishedAt`; an entry with neither has no `<lastmod>`. `updatedAt` is also the visible
"Aktualisiert" line and the JSON-LD `dateModified`, so one field says the same thing to
visitors and crawlers, and Anka maintains it in Keystatic.

- Set `updatedAt` when the **text** of a page changed. A fixed alt text, a layout change or
  a copy edit does not count, and neither does the import: for the Squarespace pages the
  only commit date is the import date, which says nothing about the content.
- Do not backfill dates from `git log`. The build clones shallowly (every file then carries
  the build date), and even with full history the last commit says when someone touched the
  file, not when the text changed. A sitemap where every page changed today is ignored.
- A date belongs to the language file whose text changed. A commit that fixed the German
  text is no reason to date the English page: layout, the spelling of proper names and alt
  texts do not count either.
- Undated is correct for a page nobody has revised. 52 of the 80 URLs carry a date; the
  rest are the project pages that were only copy-edited, the three imported pages and the
  index pages.

`/llms.txt` is generated from the same collections (`src/pages/llms.txt.ts`), published
locales only, legal pages left out. It was cited in about 0.2% of answers in the audits
behind openaeo: keep it correct, do not expect it to move anything.

## The press kit is generated and checked in

`/presse/` (and `/en/presse/`) offers the logo, a business card and a profile sheet for download.
Everything under `public/presse/` and `src/utils/presse-groessen.json` is **written by
`node --experimental-strip-types scripts/build-brand-assets.mjs`** and checked in: Cloudflare's
build does not run it (there is no Typst there), so a file that is not in git is not on the site.
Run it after changing the mark (`src/utils/logo-shapes.ts`), the colours in that script, or
`brand/*.typ`, and commit the result. Needs `typst` and the fonts in `brand/fonts/` (PT Sans, OFL).

- **One mark.** The mark is drawn once, in `logo-shapes.ts`; the SVGs, the PNGs and the card all
  come from it. Typst places the mark as an SVG and sets the three lines in PT Sans (outlined in
  the SVG). The lockup was measured against the header (`Logo.astro`), not eyeballed: the text
  is 2.905 mark-heights wide in both, and the lines sit at the same offsets.
- **The colours are the header's, not the config's.** The header draws the mark in `primary-450`
  and the bar in `accent-500` (`#5763a5`, `#d25300`); `theme.config.ts` and the favicon use the
  base colours (`#6673b6`, `#f17018`), which are lighter, and the base orange is only 3.0:1 on
  white. Decided with the owner on 2026-12-08. The favicon was not changed and still differs.
- **The card comes in three files.** `visitenkarte-druck.pdf` is what online printers ask for:
  91 x 61 mm (85 x 55 trim plus 3 mm bleed), no marks, `TrimBox` and `BleedBox` set (Typst does
  not; `pdf-lib`, unmaintained since 2022, does it after the build). `-schnittmarken.pdf` is the
  same with crop marks in an 8 mm margin (107 x 77 mm), for a local print shop. `visitenkarte.pdf`
  is trimmed, for screens. All RGB; the page says the printer may convert to CMYK. Its data is the
  public imprint: address, phone, mail.
- **The lockup SVGs hold the mark as paths.** Typst nests it as a `data:image/svg+xml` image,
  which Word, Google Docs and some RIPs drop; `inlineMark` in the generator swaps it for the
  four paths and fails the run if it does not find exactly one image.
- **Profile wording is copied from `archivrecherche.mdx`**, collaborators included ("together
  with three other people", "together with the archivist Johannes Beermann"), and exhibition
  titles stay German. A title translated for the press sheet reads as a different project.
- The font notice is `brand/fonts/OFL.txt`, the full licence from google/fonts: committing the
  TTFs is redistribution and OFL 1.1 wants the text with every copy.
- **No photo, no fee.** The portrait is not offered: nothing in the repo names its photographer,
  and a press photo without a credit is a rights problem. The imprint credits Claudia Simchen for
  "photographs of the team" and Pauline Wernig for the illustrations; neither is in the kit. The
  fee is left off the profile sheet on purpose, it is passed on to third parties.
- **A component cannot read `public/`.** The prerender runs in a Workers runtime where
  `process.cwd()` is `/bundle` and `import.meta.url` points into `dist/server/`, so
  `statSync` in `DownloadCard` failed twice. The sizes are measured by the generator and
  imported as JSON; a file missing from it fails the build.
- **Do not mix preview shapes in one `CardGrid`.** Cards in a row are stretched to the tallest
  one, so a wide logo next to a square mark left a hole. Wide, square and tall cards each have
  their own group; `compact` keeps two tall cards at the width of two columns of three.
- No French page: the French footer links the German one, and a page missing in one language simply has no URL there
  (as `impressum` and `datenschutz`).

## Podcasts: an `<audio>` element, not a Spotify embed

Spotify's embed sets a one-year cookie (`sp_t`) as soon as the page opens (measured 2026-12-28), and
the privacy policy promises no cookies and no banner. `familienbande.mdx` plays the MP3 from the podcast's
own feed with `preload="none"`, so nothing is requested before the click, and links to Spotify beside it.

## The game: what must stay true

See *The game* in the README for the files.

- **Everything in it is invented and stays clear of 1933 to 1945.** Names, street, archive (AGG) and
  shelfmark were searched for on 2026-12-21 without a match (Kalliope did not answer). The first
  surname, Kannengießer, was dropped because a ceramics firm is called Kannegießer. Search again before
  adding a name. No portrait from the illustrations gets an invented name.
- **The facts are real.** Bag and handling rules come from the Hausordnung (§ 4) and the
  Lesesaalordnung of the Hessisches Landesarchiv, read on 2026-12-21; "pencil only" is a rule of
  other archives, hence "in vielen Lesesälen". A stamp is a Punze on metal and a Bodenmarke on ceramics,
  and a bare number on a base is usually a model number (checked 2026-12-22); hence the 1832 trap. The rest is from `familienerforschen.mdx`.
- **English and French are written, not translated.** The puns do not survive DeepL, so do not run the
  game text through it. French edits go through the `redaction` skill. In `fr.ts` type ordinary spaces:
  `src/game/text/index.ts` makes the ones before `: ; ! ?` and inside « » no-break.
- **A level change needs its tests.** They play the maps with the real rules. The first map let a
  player drop past a filter and never get back; the boards after each filter are that way back.
- **The tunes are original.** Do not quote the film's march or any other known melody in `music.ts`.
- `Element.append` is typed by the Workers' HTMLRewriter here. Use `add()` in `main.ts`.

## Translations go through the translate skill

German is the source. `npm run translate` handles content; for one-off strings use the
DeepLX worker rather than translating inline. `/translate` rejects `EN-GB` — use bare
`EN`. It rate-limits around 5 requests, so space calls out and retry on `429`.

Human translations already in the repo beat machine output: when restructuring an
`en`/`fr` page, keep its existing prose and only translate what is genuinely new.

The French skills `redaction` and `boileau` are third-party (MIT) and changed for this repo: parts
were removed on purpose, see the top of each `SKILL.md`. Do not overwrite them with the originals.

All French texts were copy-edited against the German and proofread by a second reader on 2026-12-22,
by agents, not by a native speaker. Terms and names are in `redaction/references/glossaire-rahlwes.md`.
After editing a French file run `python3 .claude/skills/redaction/scripts/espaces.py --ecrire`: it sets
the no-break spaces and reports headings, links, images and anchors that differ from `de`.

## Astro gotchas that cost time here

- **Stale content cache.** After deleting or renaming anything under `src/content/`,
  remove `node_modules/.astro/data-store.json` or the build fails resolving a module
  for a file that no longer exists.
- **Nested dynamic routes under a static path** are shadowed by the site-wide
  `/[locale]/` route. `/admin/newsletter/preview/[locale]/[slug]` silently 404ed;
  `/admin/preview?locale=&slug=` works.
- **A Worker cannot fetch its own public hostname** — it loops back through the edge
  and returns 522. Use the `SELF` service binding.
- **Astro's CSRF check rejects cross-origin POSTs.** That is correct for forms and
  wrong for RFC 8058 unsubscribe, which is why that one path is answered in
  `src/worker.ts` ahead of the framework.
- **Cloudflare builds every push to `main` itself, from build variables it stores, not from
  `.env`.** Git-connected Workers Builds ("Workers Builds: rahlwes", a second check on each
  commit) rebuilds and deploys within about 90 seconds. Until 2026-12-08 it had no variables, so
  every push shipped the page without the Turnstile widget (the contact form then fails closed
  for every visitor) and without the beacon, and `npm run deploy` had to follow each push. The
  three `PUBLIC_*` values are now set on the build and a push is enough; proven on 2026-12-08 by an
  empty commit (push 08:16 UTC, build 08:17, widget, beacon and `verify-origin` check 12 all
  present with no deploy from this machine). They are public, in every page's HTML, so they are
  plain variables, not secrets.
  Change them with the `cf` CLI (`npm i -g cf`, `cf auth login`; Wrangler's token gets 403 from
  the Builds API, `cf` has its own login):
  `CLOUDFLARE_ACCOUNT_ID=cd1e88db5a44de0f45317275cbcef879 cf builds workers edit <tag>
  --production-settings-environment-variables '{"NAME":{"value":"…","is_secret":false}}'`,
  with the tag from `cf workers get rahlwes | jq -r .id`. Changing a value here does not rebuild:
  push, or run `npm run deploy`. A new variable the build needs must be added in both places,
  `.env` for local builds and here for Cloudflare's. A live measurement taken right after a
  push may still be the previous version: read it first (`wrangler deployments list`).
- **A push is not a release.** Every page names the commit it was built from in
  `<meta name="build">` (`WORKERS_CI_COMMIT_SHA` on Cloudflare's build, `git rev-parse HEAD`
  locally, see `astro.config.mjs`). `npm run live -- <path> [--text "…"]` waits until the site
  serves the pushed commit (or a later one) and the text is on the page; nothing counts as online
  before it exits 0. A failed Workers Build leaves the old version up and only shows as a timeout
  there.
- **Response headers live in two places.** Prerendered pages come straight from Workers Assets,
  which reads `public/_headers` and never runs the Worker; the admin, the API and `/media/*` come
  from the Worker, which ignores `_headers`. `src/security-headers.ts` is the list the Worker
  applies and `test/security-headers.test.ts` fails if `public/_headers` differs. Change both or
  neither. The adapter adds its own `/_astro/*` cache rule to the built `_headers`; that is fine.
- **There is no enforcing Content-Security-Policy, on purpose.** Every page has 6 to 8 inline
  scripts and over 10 inline `style` attributes, so `script-src 'self'` breaks it and
  `'unsafe-inline'` protects nothing. Do not add one without moving those inline scripts out
  first. `Cross-Origin-Opener-Policy` is also left out: Keystatic's GitHub login uses a popup.
- **The analytics beacon logs a CORS error in the console** on every page
  (`cloudflareinsights.com/cdn-cgi/rum`, "No Access-Control-Allow-Origin"), with the security
  headers on and with them stripped, so they are not the cause. Not investigated further.

## Archive search and Ausschreibungen run locally, not in the Worker

Since 2026-12-19 both are skills on the bot's machine (`archivsuche`, `suchabo`,
`ausschreibungen`), not routes of the site. Do not move them back behind `/api/admin`: the
Worker's 15 s limit cut off every proxied archive search, and there was no way to watch a
request fail. They are not website changes, so `npm run live` proves nothing about them;
run the skill instead.

- The archive code is TypeScript that Node runs as is (`.claude/skills/archivsuche/ankai/`).
  Imports end in `.ts`, and only erasable syntax is allowed: a parameter property
  (`constructor(readonly x)`) makes Node refuse the file.
- Arcinsys, Yad Vashem and Arolsen go direct, then FlareSolverr, then the fetch-proxy
  (`ankai/lib/transport.ts`). The proxy loses Set-Cookie and follows redirects itself, so a
  session flow through it returns an empty list that looks like "no hits"; Arcinsys and
  Arolsen are barred from it. Check any new route with a forced run
  (`ARCHIVSUCHE_WEG=flaresolverr|fetch-proxy`) and two different names.
- The fetch-proxy token and the AI proxy URL are read with `gh variable get` at run time
  and kept in memory. Never print them or write them to a file.
- The CFP mail digest is gone, but the `cfp_subscribers` table and its migration stay in
  `rahlwes-newsletter`. Do not drop the table or delete the migration file: D1 tracks
  applied migrations by name.

## Archive search: a source that did not answer is not "nothing found"

Each source in a search response has a `state` (see *Per-source state* in the README). An
adapter that cannot answer throws `SourceUnavailable` with `not-configured`, `unreachable` or
`empty`; it never returns an empty list for that. A new adapter follows the same rule. Found
on 2026-12-18: DDB, Arcinsys and Yad Vashem lacked their secrets, Arolsen was down (503) and
the Gedenkbuch copy had never been loaded, and all of it read as "0 hits".

- Yad Vashem's two calls must use the same `tabName` (`victim`). Reading `other` after
  building `victim` returned the same 7 cards for every name. Verify an upstream fix with
  two different names, not one.
- The `suchabo` skill keeps the old state of a source that did not answer, so its new hits
  come out on the next good run. Do not "simplify" that into treating a failure as no change.
- The object pages of the Historisches Museum Frankfurt (texts and HTML, read off Common
  Crawl and the Internet Archive) live only in the skill's data folder. The museum says nothing about the rights to its
  texts, so they belong neither in git nor on the site; tests use invented objects.
  Objects whose page is missing take values from other sources only by the old object number or
  the inventory number, never by title, and name the source (`hmf-reiffenstein.ts`). METAhub Frankfurt is the one exception
  (owner, 2026-12-31): it has no old number, so a title that is the same to the letter and stands once in both lists
  counts there. Checked on 141 objects whose own page is loaded, the inventory number was right 141 times. Read a new
  match by hand and leave it out when the entry contradicts itself (`CONTRADICTORY` in `hmf-metahub.ts`). Such an object stays in
  `hmf-offen.json` until its own page is loaded; the own page then replaces it. All 21 got theirs on
  2026-12-31: the inventory numbers matched, but METAhub names other people on five, so its makers are not proof.
- The Internet Archive agreed to slow, one-time loading and advised using another connection, since it could not unblock
  this one. That consent covers the whole project (owner, 2026-12-31), not just the first 410 pages; the other 631 non-coin
  pages came the same way that day. The terms stay: each page once, 30 s apart, stop at the first refusal, no proxy.
- A loaded object page replaces every other source except Reiffenstein's manuscript entries, which no object page has
  (`buildHmfDetails`). Keep them when touching that merge.
- Proveana and Lost Art sit behind Anubis and have no API. They are read through FlareSolverr as
  the search Ann-Kathrin would run herself (owner, 2026-12-31): one result page per search, no
  loops over names. Their `robots.txt` bars `/search`, not the `/de/suche` used here. Keep it at
  that scale; anything bigger needs asking the Deutsches Zentrum Kulturgutverluste.
- The Jüdisches Museum Berlin (`jmberlin`) is behind Anubis too and read on the same terms as Proveana. Keep
  `LANG: en-US` in the FlareSolverr compose file: unset, the museum answers 500; in German, FlareSolverr misses
  Cloudflare's check page. Its `mem_limit` must hold several browsers at once; 1.5 GB did not.
- Hessen Kassel Heritage (`kassel`) has a weak server: on 2027-01-01 a handful of searches at the same time left even its
  stylesheet unanswered. One request at a time, also when testing, and no retries.
- APERTUS mixes up its answers when asked in parallel: one request at a time.
- The Saarland finding aid (`saarland`) names thousands of people from denazification files. Like the
  museum's texts above it lives only in the data folder; tests use invented entries.
- The UB Frankfurt's Digitale Sammlungen (`ubffm`, Compact Memory included) have a bot check in front,
  and their `robots.txt` bars every `?query=` URL. The owner decided on 2027-01-01 to read the one
  result page anyway, under the same limits as Proveana. The OCR text of a page
  (`/download/fulltext/plain/<id>`) has no check and is not barred.
- Entry pages are fine at every source, but only one at a time and only for a hit that matters
  (owner, 2027-01-01): `search.mjs seite <url>`, never fetched for every hit or in a loop. MAK, Städel and
  museum-digital read their object pages with each search because their result lists carry almost
  nothing; do not add that to the walled sources.
- The owner allowed these on 2027-01-01 although their `robots.txt` bars the search, because rahlbot is only an interface for the searches
  Ann-Kathrin would run herself: hebis (`hwk1.hebis.de`), the US Holocaust Memorial Museum, the Mémorial de la Shoah, the Center for Jewish History and CompGen's address books. Same limits as the UB: one result page per
  search, no loops over names. The Swiss federal archives through LINDAS, and Dodis, were allowed the same day.
- The server of the Mémorial let its TLS certificate run out on 2026-12-30, and the owner asked to work around it (2027-01-01). `lib/lapsed-tls.ts` still checks it: only the date
  may be wrong, the public key must be the known one, and not for longer than 90 days. Never switch the check off (`rejectUnauthorized: false` alone, `curl -k`) for this or another
  source. Before pinning a key, verify the certificate for a date on which it was valid (`openssl s_client -attime`).
- The National Library of Israel (`nli`) answers programs only through its API (`NLI_API_KEY`). Its website and catalogue turn them away since 2027-01-01: do not send
  FlareSolverr there again. The key never goes into an error message, a log or git.
- ANNO (`anno`) is asked through the interface of its own search page, which `robots.txt` leaves open. Its page viewer stands behind a Turnstile check:
  do not send FlareSolverr there. The lines with the name come from the preview call, one issue at a time, through `seite`.
- The Bundesarchiv's finding aids (`bundesarchiv`) are CC0, but name thousands of victims and accused, patients among them. The
  copy lives only in the data folder; tests use invented entries.
- The Swiss refugee lists (`schweiz`) name refugees and people expelled as Nazis. The copy stays in the data folder; tests use invented entries.
- The Deutsche Digitale Bibliothek as a whole was removed on 2026-12-19 by the owner's decision. On 2027-01-01
  the owner let it back in as the way to chosen houses only (`adapters/ddb.ts`): do not turn it into a
  search over everything. Its newspapers (`zeitungen`) came the same day, on the owner's request. The Deutsches Historisches Museum is read there because its own database
  (`db.dhm.de`) bars every program in `robots.txt`; do not query that site.

## Newsletter consent is not a detail

The opt-in box on the contact forms must stay separate from the contact consent and
must stay unticked. Merging them, defaulting it to checked, or skipping the
confirmation mail all turn a valid double opt-in into unlawful list-building, and the
bounced complaints land on a sending domain that also carries her contact replies.

Both entry points go through `enrollSubscriber` for that reason. If you add a third
one, use it rather than writing the insert again.

## Conventions

- Comments explain **why**, never what. Delete restating comments in code you touch.
- Match the surrounding file: flat i18n keys, `satisfies Record<Locale, …>` for
  per-language tables, `Record<string, true>` for small static lookups over `Set`.
- Every user-facing string exists in `de`, `en` and `fr`. A missing key is a type
  error by design — keep it that way.
- All three languages are published, French since 2026-12-26 (not yet read by a native speaker).
  `publishedLocales` in `src/i18n/config.ts` decides what is routed, linked, mailed and put in
  the sitemap; `locales` is the full set that keeps files, UI strings and Keystatic entries
  type-checking. To hold a language back, take it out of `publishedLocales` and out of
  `i18n.locales` and the sitemap `locales` in `astro.config.mjs`. New code that lists languages
  for a reader uses `publishedLocales`, not `locales`.
- Legal pages (`impressum`, `datenschutz`) are German-only on purpose; every locale
  links the original.
- Never add `Co-Authored-By` or attribution lines to commits.
