// The full logo: the four-piece mark and three set lines, as src/components/Logo.astro draws them.
// `mark-file` and `ink` are defined by the generator in front of this file
// (scripts/build-brand-assets.mjs), so one source gives every colour variant.
//
// The mark is not redrawn here: it is the SVG the same script writes from
// src/utils/logo-shapes.ts, so it keeps the curves of the logo on the site.
//
// Each line sits in a box of the height the browser gives it (line-height x font-size,
// measured on the live header: 22.17, 15.34 and 11.50 px) with the text centred in it. Setting
// only the glyphs leaves the lines too close together: measured against the header, the gap
// between name and role was 0.04 of the mark's height instead of 0.15.
#set page(width: auto, height: auto, margin: 0pt, fill: none)
#set text(font: "PT Sans", fallback: false, fill: ink)

// 1 rem of the website = 16 px; here 1 px = 1pt, so the mark is 44pt high.
#let px = 1pt
#let mark-h = 44 * px

#let line-box(height, body) = box(height: height * px, align(horizon + left, body))

#box(inset: 2 * px, {
  stack(dir: ltr, spacing: 8 * px,
    image(mark-file, height: mark-h),
    // The hairline spans the whole text block (49.02 px), not only the mark.
    box(height: 49.02 * px, line(angle: 90deg, length: 49.02 * px, stroke: 0.75pt + ink.transparentize(76%))),
    stack(dir: ttb, spacing: 0pt,
      line-box(22.17, text(size: 21.12 * px, weight: "bold", tracking: 0.325em)[RAHLWES]),
      line-box(15.34, text(size: 10.24 * px, tracking: 0.581em)[HISTORIKERIN]),
      line-box(11.50, text(size: 9.6 * px, tracking: 0.076em)[Historical Research Service]),
    ),
  )
})
