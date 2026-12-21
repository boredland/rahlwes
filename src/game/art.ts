import figure from '../assets/game/figur.webp'
import figureTop from '../assets/game/figur-oben.webp'
import figureFront from '../assets/game/figur-bein-vorn.webp'
import figureBack from '../assets/game/figur-bein-hinten.webp'
import hand from '../assets/uploads/familienerforschen.png'
import stamp from '../assets/uploads/biografie-aufbauen-stempel.webp'
import star from '../assets/uploads/biografie-stiften-stern-orange.webp'
import kurrent from './kurrent.json'
import type { Mark } from './state'

export const images = {
  figure: figure.src,
  figureTop: figureTop.src,
  figureFront: figureFront.src,
  figureBack: figureBack.src,
  hand: hand.src,
  stamp: stamp.src,
  star: star.src,
}

/** The colours of the illustrations, measured from the files, not the theme's text colours. */
export const ink = {
  sky: '#b4c7e5',
  blue: '#6673b6',
  deep: '#434d92',
  light: '#a3b7e4',
  orange: '#f36f14',
  brown: '#836c5d',
  paper: '#fffaf3',
  dark: '#2d2a29',
  grid: '#f3b98f',
}

/** The pot of the illustrations, redrawn: the originals are 120 px wide or covered by the magnifier. */
const pot = (lidTurn = 0) => `
  <path d="M286 104 306 70 336 62 362 82 366 122 346 160 300 186" fill="none" stroke="${ink.blue}" stroke-width="24"/>
  <path d="M96 186 58 160 44 108 22 84 50 62 74 88 84 128 100 138Z" fill="${ink.blue}"/>
  <path d="M22 84 50 62 56 69 29 91Z" fill="${ink.light}"/>
  <path d="M98 100 82 138 86 178 110 218 148 242 246 242 284 218 308 178 312 138 296 100Z" fill="${ink.blue}"/>
  <path d="M136 236 258 236 246 248 148 248Z" fill="${ink.light}"/>
  <path d="M98 100 140 86 254 86 296 100 256 116 138 116Z" fill="${ink.light}"/>
  <g transform="rotate(${lidTurn} 197 100)">
    <path d="M118 100 150 90 244 90 276 100 246 109 148 109Z" fill="${ink.deep}"/>
    <path d="M186 94 180 78 170 68 184 58 212 58 224 68 214 78 208 94Z" fill="${ink.light}"/>
  </g>`

const paperPattern = (id: string) => `
  <pattern id="${id}" width="60" height="60" patternUnits="userSpaceOnUse">
    <rect width="60" height="60" fill="${ink.paper}"/>
    <path d="M12 0V60M24 0V60M36 0V60M48 0V60M0 12H60M0 24H60M0 36H60M0 48H60" stroke="${ink.orange}" stroke-width=".8" opacity=".45"/>
    <path d="M0 0H60M0 0V60" stroke="${ink.orange}" stroke-width="2.4" opacity=".75"/>
  </pattern>`

const svg = (w: number, h: number, body: string) =>
  `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${body}</svg>`

export const potArt = () => svg(400, 270, pot())

export const attic = () =>
  svg(
    1200,
    800,
    `<defs>${paperPattern('attic-paper')}</defs>
    <rect width="1200" height="800" fill="${ink.sky}"/>
    <path d="M90 640 130 250 610 40 1080 270 1130 640Z" fill="url(#attic-paper)"/>
    <path d="M0 640H1200V800H0Z" fill="${ink.orange}"/>
    <path d="M0 330 600 -20 640 -20 640 32 40 372 0 372Z" fill="${ink.brown}"/>
    <path d="M1200 330 600 -20 560 -20 560 32 1160 372 1200 372Z" fill="#715b4d"/>
    <path d="M590 20H624V120H590Z" fill="${ink.brown}"/>
    <path d="M520 160 700 152 704 300 524 306Z" fill="${ink.blue}"/>
    <path d="M534 173 605 170 607 227 536 230ZM618 169 688 166 690 224 620 227ZM537 242 607 239 609 291 539 294ZM620 239 690 236 692 288 622 291Z" fill="#fff"/>
    <path d="M524 306 704 300 860 640 420 640Z" fill="#fff" opacity=".35"/>
    <g transform="translate(925 285)">
      <path d="M0 40 75 0 150 40 146 400 6 400Z" fill="${ink.brown}"/>
      <circle cx="75" cy="85" r="47" fill="${ink.paper}"/>
      <path d="M75 85V52M75 85 100 98" stroke="${ink.dark}" stroke-width="6"/>
      <path d="M40 160H110V340H40Z" fill="${ink.dark}"/>
      <path d="M75 165V285" stroke="${ink.orange}" stroke-width="5"/><circle cx="75" cy="292" r="19" fill="${ink.orange}"/>
    </g>
    <g transform="translate(70 500)">
      <path d="M0 40 260 24 268 220 8 226Z" fill="${ink.deep}"/>
      <path d="M0 40 260 24 262 74 2 90Z" fill="${ink.blue}"/>
      <path d="M90 34 92 8 172 3 174 28" fill="none" stroke="${ink.brown}" stroke-width="12"/>
      <path d="M36 118 98 110 104 150 42 158Z" fill="${ink.orange}"/>
      <circle cx="160" cy="148" r="27" fill="${ink.paper}"/>
      <path d="M196 96 248 92 244 130 202 138Z" fill="${ink.light}"/>
      <path d="M118 176 176 184 170 210 112 204Z" fill="${ink.paper}"/>
    </g>
    <g transform="translate(452 590)">
      <path d="M0 0 320 -8 314 160 10 160Z" fill="${ink.brown}"/>
      <path d="M4 46 317 40M7 98 315 94" stroke="${ink.dark}" stroke-width="5"/>
    </g>
    <g transform="translate(418 348)">${pot(-5)}</g>
    <g transform="translate(222 318) rotate(-7)">
      <path d="M0 0H140V104H0Z" fill="#fff"/>
      <path d="M16 28H120M16 48H104M16 68H88" stroke="${ink.blue}" stroke-width="6"/>
      <circle cx="70" cy="2" r="11" fill="${ink.orange}"/>
    </g>
    <path d="M820 96V214" stroke="${ink.dark}" stroke-width="2.5"/>
    <g transform="translate(820 232)" stroke="${ink.dark}" stroke-width="4" fill="none">
      <path d="M-16-6-38-22-48-4M-17 2-42-2-50 16M-15 9-36 18-38 36M16-6 38-22 48-4M17 2 42-2 50 16M15 9 36 18 38 36"/>
      <ellipse rx="19" ry="22" fill="${ink.dark}"/><circle cx="-7" cy="10" r="4" fill="#fff" stroke="none"/><circle cx="7" cy="10" r="4" fill="#fff" stroke="none"/>
    </g>`,
  )

/**
 * A factory mark. `worn` is the one pressed into the pot: tilted, because a round base has no top,
 * and with the second dot nearly gone.
 */
export function markArt({ tool, up, dots, single }: Mark, worn = false) {
  const end =
    tool === 'spoon'
      ? '<ellipse cx="50" cy="20" rx="10" ry="15"/>'
      : '<path d="M39 6H43V22H48V6H52V22H57V6H61V28Q50 38 39 28Z"/>'
  const one = (turn: number) =>
    `<g transform="rotate(${turn} 50 54)${up ? '' : ' rotate(180 50 54)'}">${end}<path d="M47.5 30H52.5L54 100H46Z"/></g>`
  const spots = dots === 2 ? [40, 60] : dots === 1 ? [50] : []
  const wear = worn
    ? `<path d="M-2 40 104 66M10 92 96 28" stroke="${ink.paper}" stroke-width="5"/><path d="M4 78 70 112" stroke="${ink.paper}" stroke-width="4"/>`
    : ''
  return `<svg viewBox="-6 -6 112 132" aria-hidden="true" focusable="false"><g fill="${worn ? ink.blue : ink.dark}"${worn ? ' transform="rotate(152 50 60)"' : ''}>${
    single ? one(0) : one(-36) + one(36)
  }${spots.map((x, i) => `<circle cx="${x}" cy="114" r="5"${worn && i ? ' opacity=".45"' : ''}/>`).join('')}${wear}</g></svg>`
}

export const scratches = () =>
  `<svg viewBox="0 0 120 44" aria-hidden="true" focusable="false"><path d="M6 30 54 8M22 38 82 12M48 36 112 6M70 38 104 24" stroke="${ink.brown}" stroke-width="2.5" fill="none"/></svg>`

/** The pot seen from below. What is on it are HTML buttons on top of the drawing. */
export const underside = () =>
  svg(
    1200,
    800,
    `<defs>${paperPattern('under-paper')}</defs>
    <rect width="1200" height="800" fill="${ink.sky}"/>
    <path d="M60 740 120 90 980 40 1150 700Z" fill="url(#under-paper)"/>
    <path d="M250 180 330 90 640 60 870 130 960 330 930 560 760 710 470 730 280 600 215 400Z" fill="${ink.blue}"/>
    <path d="M330 220 420 150 650 135 800 200 860 350 830 520 700 630 490 645 350 545 300 390Z" fill="${ink.light}"/>
    <path d="M372 250 450 190 640 178 768 235 815 355 790 500 680 588 505 600 388 515 345 390Z" fill="${ink.paper}"/>`,
  )

export const treasure = () =>
  svg(
    1200,
    620,
    `<defs>${paperPattern('end-paper')}</defs>
    <rect width="1200" height="620" fill="${ink.sky}"/>
    <path d="M110 520 190 60 700 20 1090 110 1120 520Z" fill="url(#end-paper)"/>
    <path d="M0 500H1200V620H0Z" fill="${ink.orange}"/>
    <path d="M190 400 1010 392 1040 440 160 448Z" fill="${ink.brown}"/>
    <path d="M220 446H262V570H220ZM940 442H982V570H940Z" fill="#715b4d"/>
    <g transform="translate(420 150)">${pot(-14)}</g>
    <path d="M440 236C400 260 392 300 392 356" stroke="${ink.orange}" stroke-width="12" fill="none"/>
    ${[300, 366, 800, 880]
      .map(
        (x, i) =>
          `<g transform="translate(${x} 344)"><path d="M0 0H54L44 52H10Z" fill="${i % 2 ? ink.light : ink.blue}"/><path d="M52 10H68V32H48" fill="none" stroke="${i % 2 ? ink.light : ink.blue}" stroke-width="8"/><path d="M4 0H50V9H6Z" fill="${ink.orange}"/></g>`,
      )
      .join('')}
    <image href="${images.stamp}" x="1040" y="352" width="120" height="150"/>
    <path d="M1036 420 1164 440M1036 446 1164 420M1040 470 1160 464" stroke="${ink.orange}" stroke-width="11"/>
    <image href="${images.figure}" x="60" y="196" width="88" height="360"/>`,
  )

const icon = (body: string) => `<svg viewBox="0 0 80 80" aria-hidden="true" focusable="false">${body}</svg>`

export const bagIcons = {
  pencil: icon(`<path d="M10 60 54 14 66 26 22 71 6 75Z" fill="${ink.orange}"/><path d="M10 60 22 71 6 75Z" fill="${ink.paper}"/><path d="M8 68 13 73 6 75Z" fill="${ink.dark}"/>`),
  laptop: icon(`<path d="M16 14H64V50H16Z" fill="${ink.dark}"/><path d="M21 19H59V45H21Z" fill="${ink.light}"/><path d="M6 52H74L68 62H12Z" fill="${ink.brown}"/>`),
  camera: icon(`<path d="M8 26H26L31 17H50L55 26H72V62H8Z" fill="${ink.dark}"/><circle cx="40" cy="44" r="15" fill="${ink.light}"/><circle cx="40" cy="44" r="7" fill="${ink.deep}"/>`),
  pen: icon(`<path d="M20 50 56 10 70 23 34 60Z" fill="${ink.blue}"/><path d="M20 50 34 60 10 72Z" fill="${ink.dark}"/><circle cx="62" cy="64" r="8" fill="${ink.deep}"/><circle cx="48" cy="72" r="4" fill="${ink.deep}"/>`),
  tea: icon(`<path d="M20 22H60L54 72H26Z" fill="${ink.paper}"/><path d="M16 14H64V24H16Z" fill="${ink.brown}"/><path d="M22 36H58L56 54H24Z" fill="${ink.orange}"/>`),
  cream: icon(`<path d="M22 8H58L52 58H28Z" fill="${ink.light}"/><path d="M30 60H50V74H30Z" fill="${ink.blue}"/><path d="M31 24H49V40H31Z" fill="${ink.paper}"/>`),
  sticky: icon(`<path d="M12 14 60 10 64 56 48 70 16 68Z" fill="${ink.orange}"/><path d="M64 56 46 54 48 70Z" fill="#ffd0a8"/><path d="M22 28 52 26M23 39 53 37" stroke="${ink.paper}" stroke-width="4"/>`),
  coat: icon(`<path d="M28 10 40 18 52 10 70 28 62 42 57 37V74H23V37L18 42 10 28Z" fill="${ink.brown}"/><path d="M40 18V74" stroke="${ink.dark}" stroke-width="3"/><circle cx="46" cy="38" r="2.5" fill="${ink.dark}"/><circle cx="46" cy="52" r="2.5" fill="${ink.dark}"/>`),
}

/** Handwriting as outlines. The hairlines vanish at reading size without the thin stroke. */
const glyphs = (d: string, w: number, stroke: number) =>
  `<svg viewBox="-60 -900 ${w + 160} 1260" aria-hidden="true" focusable="false"><path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="${stroke}"/></svg>`

export const kurrentLine = () => glyphs(kurrent.line.d, kurrent.line.w, 9)
export const kurrentLetters = Object.entries(kurrent.letters).map(([letter, { d, w }]) => ({ letter, art: glyphs(d, w, 14) }))
