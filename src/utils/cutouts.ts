/**
 * Uploads drawn on a transparent ground (hands, a lens, a circle) that are used as a cover or
 * teaser image. A teaser frame is 3:2, and filling it crops the square files by a third, which
 * cut off the lens and the top of the circle. These are shown whole instead; photos keep
 * filling the frame.
 *
 * The alpha channel cannot be read in the prerender (it runs in workerd, and the images are
 * converted at build time in Node), so the list is kept by hand and `test/cutouts.test.ts`
 * compares it with the files: an upload that is transparent and used as a cover but missing
 * here fails there, by name.
 */
export const CUTOUT_COVERS: Record<string, true> = {
  'familienerforschen.png': true,
  'gab-es-zwangsarbeit-whrend-des-nationalsozialismus-in-frankfurt.png': true,
  'schwieriges-erbe.png': true,
}

export const isCutout = (src: string): boolean => CUTOUT_COVERS[src.replace(/^\/uploads\//, '')] === true
