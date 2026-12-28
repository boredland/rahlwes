/**
 * Cover images drawn without a ground of their own, which a 3:2 teaser or a 12:7 article cover
 * would crop by a third to three fifths (the lens, the top of a circle, a speech bubble). They are
 * shown whole instead; photos keep filling the frame.
 *
 * - `clear`: a transparent ground. The page shows through, light or dark.
 * - `white`: a plain white ground baked into the file. Left alone it would show as a white block
 *   with dark bars at the sides in dark mode, so the frame is painted white to keep it one piece.
 *
 * The pixels cannot be read in the prerender (it runs in workerd, and the images are converted at
 * build time in Node), so the list is kept by hand and `test/cutouts.test.ts` compares it with the
 * files: a cover that qualifies but is missing here, or is listed with the wrong ground, fails
 * there, by name.
 */
export const CUTOUT_COVERS: Record<string, 'clear' | 'white'> = {
  'biografie-sammeln.webp': 'clear',
  'digitale-spiele.png': 'white',
  'digitales-storytelling.png': 'white',
  'familienerforschen.png': 'clear',
  'gab-es-zwangsarbeit-whrend-des-nationalsozialismus-in-frankfurt.png': 'clear',
  'google-arts-and-culture.png': 'white',
  'museen-bildmaterial.webp': 'white',
  'orteerforschen-en.jpg': 'white',
  'orteerforschen.jpg': 'white',
  'schwieriges-erbe.png': 'clear',
}

export const cutoutGround = (src: string): 'clear' | 'white' | undefined => CUTOUT_COVERS[src.replace(/^\/uploads\//, '')]
