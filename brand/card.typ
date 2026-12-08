// Business card, 85 x 55 mm, two sides. `variant` is "druck" (default: 3 mm bleed on every edge,
// 91 x 61 mm, nothing outside it, as online printers ask), "marken" (the same with crop marks in
// an 8 mm margin, for a local print shop) or "screen" (trimmed size, to look at or to send by mail).
//
// Colours, fonts and the mark come from scripts/build-brand-assets.mjs and src/utils/logo-shapes.ts.
// Text is the public contact data of the imprint (Impressum): nothing here that is not already public.
#let blue = rgb("#5763a5")
#let orange = rgb("#d25300")
#let ink = rgb("#342c27")
#let paper = rgb("#f9f8f6")

// `--input variant=screen` arrives in sys.inputs; without it the file is the print version.
#let variant = sys.inputs.at("variant", default: "druck")

#let trim-w = 85mm
#let trim-h = 55mm
#let bleed = if variant == "screen" { 0mm } else { 3mm }
#let slug = if variant == "marken" { 8mm } else { 0mm }   // room for the crop marks
#let margin = 6mm                                       // safe area inside the trim edge

#set text(font: "PT Sans", fallback: false, fill: ink, lang: "de")
#set par(leading: 0.5em, spacing: 0pt)

// Crop marks: short lines outside the trim box at the four corners, 0.25 pt in registration black.
#let crop-marks() = {
  if variant == "marken" {
    let gap = bleed + 1mm
    let len = slug - 1.5mm
    let stroke = 0.25pt + black
    for (x, y) in ((0mm, 0mm), (trim-w, 0mm), (0mm, trim-h), (trim-w, trim-h)) {
      let sx = if x == 0mm { -1 } else { 1 }
      let sy = if y == 0mm { -1 } else { 1 }
      place(top + left, dx: slug + bleed + x, dy: slug + bleed + y,
        {
          place(dx: sx * gap - if sx < 0 { len } else { 0mm }, line(length: len, stroke: stroke))
          place(dy: sy * gap - if sy < 0 { len } else { 0mm }, line(angle: 90deg, length: len, stroke: stroke))
        })
    }
  }
}

#let page-size = (trim-w + 2 * (bleed + slug), trim-h + 2 * (bleed + slug))

// Content is positioned relative to the trim box.
#let on-trim(body) = place(top + left, dx: slug + bleed, dy: slug + bleed, box(width: trim-w, height: trim-h, body))

// ---------- Front: the logo on the paper colour ----------
#set page(width: page-size.at(0), height: page-size.at(1), margin: 0pt)

#page(fill: white, {
  // The ground runs into the bleed.
  place(top + left, dx: slug, dy: slug, rect(width: trim-w + 2 * bleed, height: trim-h + 2 * bleed, fill: paper))
  crop-marks()
  on-trim({
    // The lockup, centred. 54 mm wide leaves 15.5 mm on each side.
    place(center + horizon, image("build/rahlwes-logo.svg", width: 54mm))
    // The orange ground of the footer scene, as a band at the foot that runs off the edge: it extends
    // into the bleed on three sides, so a trim that is a little off does not leave a white sliver.
    place(bottom + left, dx: -bleed, dy: bleed, rect(width: trim-w + 2 * bleed, height: 4.2mm + bleed, fill: orange))
  })
})

// ---------- Back: name, role, contact ----------
#page(fill: white, {
  place(top + left, dx: slug, dy: slug, rect(width: trim-w + 2 * bleed, height: trim-h + 2 * bleed, fill: blue))
  crop-marks()
  on-trim({
    place(top + left, dx: margin, dy: margin, {
      set text(fill: white)
      text(size: 13pt, weight: "bold", tracking: 0.02em)[Ann-Kathrin Rahlwes]
      v(2.2mm)
      text(size: 7.5pt, tracking: 0.25em)[HISTORIKERIN]
      v(1.4mm)
      text(size: 7pt, fill: rgb("#dfe3f3"))[Historical Research Service]
    })
    place(bottom + left, dx: margin, dy: -margin, {
      set text(size: 8pt, fill: white)
      // One leading for the whole block: the lines were set at two spacings before.
      set par(leading: 0.7em)
      block(spacing: 0pt)[Martin-Luther-Straße 34 \ 60389 Frankfurt am Main]
      v(2.2mm)
      block(spacing: 0pt)[+49 693 487 6377 \ #text(weight: "bold")[letstalk\@rahlwes.eu] \ rahlwes.eu]
    })
    // The mark in white, top right: the one place the logo repeats.
    place(top + right, dx: -margin, dy: margin, image("build/rahlwes-zeichen-weiss.svg", height: 13mm))
  })
})
