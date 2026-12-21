import { attic, bagIcons, images, kurrentLetters, kurrentLine, markArt, potArt, scratches, treasure, underside } from './art'
import { runLevel, type Running } from './platformer'
import {
  BAG_ITEMS,
  CLAIMS,
  CLAIM_IDS,
  HITS,
  LAST_STEP,
  MARKS,
  MARK_IDS,
  PINS,
  RIGHT_HIT,
  SCENES,
  bagMistakes,
  factsAt,
  hashFromStep,
  readName,
  search,
  stepFromHash,
  type BagItem,
  type Claim,
  type SceneId,
  type SearchTerm,
} from './state'
import { canSound, effect, hush, isOn, music, setOn, wake } from './sound'
import type { GameText } from './text/de'

interface PageData {
  text: GameText
  links: { article: string; service: string }
}

type Child = Node | string | false | undefined

/** Builds an element. `on…` props are listeners, `html` is for the drawings in art.ts only, never for text. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value as EventListener)
    else if (name === 'html') node.innerHTML = String(value)
    else node.setAttribute(name, value === true ? '' : String(value))
  }
  add(node, ...children)
  return node
}

/** `appendChild`, because the Workers types redeclare `Element.append` for the HTMLRewriter. */
function add(parent: Node, ...children: Child[]) {
  for (const child of children) if (child) parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child)
}

const root = document.getElementById('game')!
const { text, links } = JSON.parse(document.getElementById('game-data')!.textContent!) as PageData
const t = text.ui

let running: Running | undefined
let leave: (() => void) | undefined
const speech = h('p', { 'aria-live': 'polite', class: 'speech' })

function say(message: string, tone: 'plain' | 'good' | 'bad' = 'plain') {
  speech.textContent = message
  speech.dataset.tone = tone
  if (tone !== 'plain') effect(tone)
}

const button = (label: string, onclick: () => void, props: Record<string, unknown> = {}) =>
  h('button', { type: 'button', onclick, ...props }, label)

const speaker = (on: boolean) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 9h4l6-5v16l-6-5H3z"/><path class="line" d="${on ? 'M16 9q2.4 3 0 6M18.6 6.5q4.6 5.5 0 11' : 'M16 9l6 6M22 9l-6 6'}"/></svg>`

/** One button for all scenes: they are rebuilt on every step, and a level moves it to where the player looks. */
const soundButton = h('button', { type: 'button', class: 'quiet sound', onclick: () => toggleSound() })

function drawSound() {
  soundButton.innerHTML = speaker(isOn())
  soundButton.setAttribute('aria-label', isOn() ? t.soundOff : t.soundOn)
  soundButton.title = isOn() ? t.soundOff : t.soundOn
}

function toggleSound() {
  setOn(!isOn())
  drawSound()
  // Kept in the history entry, which survives a reload and stores nothing on the device.
  history.replaceState({ muted: !isOn() }, '')
}

/** The way on appears where the player is looking, and takes the focus the solved puzzle just lost. */
function offerNext(place: HTMLElement, step: number, label = t.next) {
  if (place.querySelector('.go')) return
  const next = button(label, () => go(step + 1), { class: 'go' })
  add(place, h('p', { class: 'actions' }, next))
  next.focus({ preventScroll: true })
  next.scrollIntoView({ block: 'nearest' })
}

const show = (node: HTMLElement) => {
  node.hidden = false
  node.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/** A list of answers of which one is right. Wrong ones explain themselves and stay open to try. */
function choices<K extends string>(options: Record<K, string>, right: K, says: Record<K, string>, onRight: () => void, cls = '') {
  const list = h('ul', { class: `choices ${cls}`, role: 'list' })
  for (const [id, label] of Object.entries(options) as [K, string][]) {
    const option = button(label, () => {
      const good = id === right
      say(says[id], good ? 'good' : 'bad')
      option.dataset.state = good ? 'right' : 'wrong'
      if (!good) return
      for (const other of list.querySelectorAll('button')) other.disabled = true
      onRight()
    })
    add(list, h('li', {}, option))
  }
  return list
}

const heading = (label: string) => h('h3', {}, label)

const scenes: Record<SceneId, (place: HTMLElement, step: number) => void> = {
  attic(place, step) {
    const s = text.attic
    const stage = h('div', { class: 'stage' })
    const below = h('div', {})
    const seen = new Set<string>()

    const spot = (label: string, cls: string, onclick: () => void, shown = false) =>
      h('button', { type: 'button', class: `spot ${cls}`, 'aria-label': shown ? undefined : label, onclick }, h('span', {}, label))

    function room() {
      const { pot, ...rest } = s.spots
      stage.replaceChildren(
        h('div', { class: 'art', html: attic() }),
        spot(pot, 'at-pot', turn),
        ...(Object.entries(rest) as [keyof typeof rest, string][]).map(([id, label]) => spot(label, `at-${id}`, () => {
            effect('tick')
            say(s.says[id])
          })),
      )
    }

    function turn() {
      say(s.under.lead)
      const lens = h('img', { class: 'lens', src: images.hand, alt: '' })
      const finds = { mark: markArt(MARKS.right, true), number: '1832', wear: scratches() }
      stage.replaceChildren(
        h('div', { class: 'art', html: underside() }),
        ...(Object.entries(finds) as [keyof typeof finds, string][]).map(([id, drawn]) => {
          const mark = h('button', { type: 'button', class: `inscription on-${id}`, 'aria-label': s.under.spots[id], html: drawn })
          mark.addEventListener('click', () => {
            say(s.under.says[id], 'good')
            mark.dataset.state = 'right'
            const box = stage.getBoundingClientRect()
            const at = mark.getBoundingClientRect()
            lens.style.left = `${((at.x + at.width / 2 - box.x) / box.width) * 100}%`
            lens.style.top = `${((at.y + at.height / 2 - box.y) / box.height) * 100}%`
            seen.add(id)
            if (seen.size === 3 && !below.childElementCount) {
              add(below, 
                heading(s.question.title),
                h('p', {}, s.question.lead),
                choices(s.question.options, 'origin', s.question.says, lookUp),
              )
              show(below)
            }
          })
          return mark
        }),
        lens,
      )
      stage.querySelector<HTMLElement>('.inscription')!.focus({ preventScroll: true })
    }

    function lookUp() {
      const b = s.book
      const marks = h('ul', { class: 'marks', role: 'list' })
      for (const id of MARK_IDS) {
        const entry = h('button', { type: 'button' }, h('span', { html: markArt(MARKS[id]) }), h('span', { class: 'sr-only' }, b.shapes[id]), h('span', {}, ...b.entries[id].split(', ').map((line) => h('span', { class: 'line' }, line))))
        entry.addEventListener('click', () => {
          const good = id === 'right'
          say(b.says[id], good ? 'good' : 'bad')
          entry.dataset.state = good ? 'right' : 'wrong'
          if (!good) return
          for (const other of marks.querySelectorAll('button')) other.disabled = true
          offerNext(box, step)
        })
        add(marks, h('li', {}, entry))
      }
      const box = h(
        'div',
        {},
        heading(b.title),
        h('p', {}, b.lead),
        h('div', { class: 'lookup' }, h('figure', {}, h('div', { role: 'img', 'aria-label': b.shapes.pot, html: markArt(MARKS.right, true) }), h('figcaption', {}, b.yours)), marks),
      )
      add(place, box)
      show(box)
    }

    room()
    add(place, stage, below)
  },

  directory(place, step) {
    const s = text.directory
    const book = h('div', { class: 'book' })
    const [, right] = s.volumes
    const volumes = h('div', { class: 'volumes' })
    for (const year of s.volumes) {
      const volume = button(year, () => {
        if (year !== right) return say(s.wrongVolume, 'bad')
        volume.dataset.state = 'right'
        for (const other of volumes.querySelectorAll('button')) other.disabled = true
        names()
      })
      add(volumes, volume)
    }
    add(place, heading(s.volume), volumes, book)

    function names() {
      const page = h('div', { class: 'page' }, heading(s.names), h('p', {}, s.namesLead), choices(s.entries, 'auguste', s.says, streets, 'printed'))
      add(book, page)
      show(page)
    }
    function streets() {
      const says = { h5: s.wrongHouse, h7: s.letter, h9: s.wrongHouse }
      const page = h('div', { class: 'page' }, heading(s.streets), h('p', {}, s.streetsLead), choices(s.houses, 'h7', says, letter, 'printed'))
      add(book, page)
      show(page)
    }
    function letter() {
      const box = h('div', {}, heading(s.letter), choices(s.letters, 'owner', s.letterSays, () => offerNext(box, step)))
      add(place, box)
      show(box)
    }
  },

  flood: (place, step) => level(place, step, 'flood'),
  stacks: (place, step) => level(place, step, 'stacks'),

  search(place, step) {
    const s = text.search
    const term = h('select', { id: 'g-term' }, h('option', { value: '' }, t.choose), ...Object.entries(s.terms).map(([id, label]) => h('option', { value: id }, label)))
    const year = (id: string) => h('input', { id, type: 'text', inputmode: 'numeric', maxlength: 4, autocomplete: 'off', size: 4 })
    const from = year('g-from')
    const to = year('g-to')
    const results = h('div', { hidden: true })
    const form = h(
      'form',
      {
        class: 'mask',
        onsubmit: (event: Event) => {
          event.preventDefault()
          if (!term.value) return say(t.choose, 'bad')
          const outcome = search(term.value as SearchTerm, Number(from.value), Number(to.value))
          say(s.says[outcome], outcome === 'found' ? 'good' : 'bad')
          if (outcome === 'found') show(results)
          else results.hidden = true
        },
      },
      h('p', {}, h('label', { for: 'g-term' }, s.term), term),
      h('p', {}, h('label', { for: 'g-from' }, s.from), from),
      h('p', {}, h('label', { for: 'g-to' }, s.to), to),
      h('p', {}, h('button', { type: 'submit' }, s.submit)),
    )

    const hits = h('ul', { class: 'choices hits', role: 'list' })
    for (const id of HITS) {
      const hit = s.hits[id]
      const option = h('button', { type: 'button' }, h('strong', {}, hit.mark), h('span', {}, hit.text), h('span', {}, hit.years))
      option.addEventListener('click', () => {
        const good = id === RIGHT_HIT
        say(s.hitSays[id], good ? 'good' : 'bad')
        option.dataset.state = good ? 'right' : 'wrong'
        if (!good) return
        for (const other of hits.querySelectorAll('button')) other.disabled = true
        order()
      })
      add(hits, h('li', {}, option))
    }
    add(results, heading(s.hitsTitle), hits)
    add(place, form, results)

    function order() {
      const box = h(
        'div',
        {},
        heading(s.markTitle),
        h('ul', { class: 'parts' }, ...s.markParts.map((part) => h('li', {}, part))),
        h('p', {}, s.markNote),
        heading(s.purposeTitle),
        h('p', {}, s.purposeLead),
        choices(s.purposes, 'origin', s.purposeSays, () => offerNext(box, step)),
      )
      add(place, box)
      show(box)
    }
  },

  reading(place, step) {
    const s = text.reading
    const packed = new Set<BagItem>()
    const bag = h('div', { class: 'bag' })
    for (const item of BAG_ITEMS) {
      const toggle = h('button', { type: 'button', 'aria-pressed': 'false', html: bagIcons[item] })
      add(toggle, h('span', {}, s.items[item]))
      toggle.addEventListener('click', () => {
        effect('tick')
        const on = !packed.has(item)
        if (on) packed.add(item)
        else packed.delete(item)
        toggle.setAttribute('aria-pressed', String(on))
      })
      add(bag, toggle)
    }
    const enter = button(s.pack, () => {
      const { wrong, missing } = bagMistakes(packed)
      const problem = wrong[0] ?? missing[0]
      if (problem) return say(s.itemSays[problem], 'bad')
      say(s.packed, 'good')
      enter.disabled = true
      for (const other of bag.querySelectorAll('button')) other.disabled = true
      script()
    })
    add(place, bag, h('p', { class: 'actions' }, enter))

    function script() {
      const name = h('input', { id: 'g-name', type: 'text', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', maxlength: 20 })
      const marks = h('ol', { class: 'letters', role: 'list' })
      const form = h(
        'form',
        {
          class: 'mask',
          onsubmit: (event: Event) => {
            event.preventDefault()
            const { right, letters } = readName(name.value)
            const given = [...name.value.trim().replace(/^emma\s+/i, '')]
            marks.replaceChildren(
              ...given.map((letter, i) =>
                h('li', { 'data-state': letters[i] ? 'right' : 'wrong' }, letter, h('span', { class: 'sr-only' }, ` ${letters[i] ? s.letterState.right : s.letterState.wrong}`)),
              ),
            )
            say(right ? s.rightName : s.wrongName, right ? 'good' : 'bad')
            if (!right) return
            name.disabled = true
            form.querySelector('button')!.disabled = true
            cite()
          },
        },
        h('p', {}, h('label', { for: 'g-name' }, s.nameLabel), name),
        h('p', {}, h('button', { type: 'submit' }, t.check)),
        marks,
      )
      const box = h(
        'div',
        {},
        heading(s.scriptTitle),
        h('p', {}, s.scriptLead),
        h('div', { class: 'sheet', role: 'img', 'aria-label': s.scriptAlt, html: kurrentLine() }),
        h(
          'details',
          { class: 'chart', open: true },
          h('summary', {}, s.chart),
          h('ul', { role: 'list' }, ...kurrentLetters.map(({ letter, art }) => h('li', {}, h('span', { html: art }), letter))),
        ),
        form,
      )
      add(place, box)
      show(box)
    }

    function cite() {
      const box = h('div', {}, heading(s.citeTitle), choices(s.cites, 'full', s.citeSays, () => offerNext(box, step)))
      add(place, box)
      show(box)
    }
  },

  board(place, step) {
    const s = text.board
    const threads = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    threads.setAttribute('aria-hidden', 'true')
    const board = h('div', { class: 'board' })
    const claimList = h('div', { class: 'claims' })
    const pinList = h('div', { class: 'pins' })
    const claims = new Map<Claim, HTMLButtonElement>()
    const pins = new Map<string, HTMLButtonElement>()
    const solved = new Set<Claim>()
    let picked: Claim | undefined

    function draw() {
      const box = board.getBoundingClientRect()
      threads.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
      threads.replaceChildren(
        ...[...solved].map((id) => {
          const a = claims.get(id)!.getBoundingClientRect()
          const b = pins.get(CLAIMS[id])!.getBoundingClientRect()
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
          line.setAttribute('d', `M${a.right - box.x - 6} ${a.y + a.height / 2 - box.y}L${b.x - box.x + 6} ${b.y + b.height / 2 - box.y}`)
          return line
        }),
      )
    }

    for (const id of CLAIM_IDS) {
      const claim = button(s.claims[id], () => {
        effect('tick')
        picked = id
        for (const [other, node] of claims) node.setAttribute('aria-pressed', String(other === id))
        say(s.pickPin)
      }, { 'aria-pressed': 'false' })
      claims.set(id, claim)
      add(claimList, claim)
    }
    for (const id of PINS) {
      const pin = button(s.pins[id], () => {
        if (!picked) return say(s.pickClaim)
        if (CLAIMS[picked] !== id) return say(s.wrong[id], 'bad')
        const claim = claims.get(picked)!
        claim.disabled = true
        claim.dataset.state = 'right'
        claim.setAttribute('aria-pressed', 'false')
        solved.add(picked)
        say(s.right[picked], 'good')
        picked = undefined
        draw()
        if (solved.size === CLAIM_IDS.length) offerNext(place, step)
        else claimList.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
      })
      pins.set(id, pin)
      add(pinList, pin)
    }
    add(board, claimList, pinList, threads)
    add(place, board)
    const watch = new ResizeObserver(draw)
    watch.observe(board)
    leave = () => watch.disconnect()
  },
}

function level(place: HTMLElement, step: number, id: 'flood' | 'stacks') {
  const j = text.jump
  const s = text[id]
  const ride = () => {
    effect('lift')
    finish()
  }
  const lift = (props = {}) => button(j.lift, ride, { class: 'quiet', title: j.liftNote, ...props })
  const canvas = h('canvas', { role: 'img', 'aria-label': j.canvas })
  const stage = h('div', { class: 'stage jump', tabindex: -1 }, canvas)
  const status = h('p', { class: 'hud' })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const play = button(j.play, start, reduced ? { class: 'quiet' } : {})
  const ways = [play, reduced ? button(j.lift, ride) : lift()]
  const card = h(
    'div',
    { class: 'card' },
    id === 'stacks' && h('p', {}, h('strong', {}, text.stacks.signature)),
    h('p', {}, j.controls),
    h('p', {}, `${j.stomp} ${j.tea}`),
    h('p', { class: 'actions' }, ...(reduced ? ways.reverse() : ways)),
    h('p', { class: 'small' }, j.liftNote),
  )
  add(stage, card)

  const hold = (label: string, sign: string, key: 'left' | 'right' | 'jump') => {
    const pad = h('button', { type: 'button', 'aria-label': label, class: `pad pad-${key}` }, sign)
    const set = (down: boolean) => (event: Event) => {
      event.preventDefault()
      running?.press(key, down)
    }
    pad.addEventListener('pointerdown', (event) => {
      pad.setPointerCapture(event.pointerId)
      set(true)(event)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, set(false))
    pad.addEventListener('contextmenu', (event) => event.preventDefault())
    return pad
  }
  const pads = h('div', { class: 'pads', hidden: true }, hold(j.left, '◀', 'left'), hold(j.right, '▶', 'right'), hold(j.up, '▲', 'jump'))
  const under = h('p', { class: 'actions', hidden: true }, lift())
  add(place, h('div', { class: 'hud-row' }, status, canSound() && soundButton), stage, pads, under)

  const KEYS: Record<string, 'left' | 'right' | 'jump'> = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
  }
  const onKey = (event: KeyboardEvent) => {
    if (!running || event.ctrlKey || event.metaKey || event.altKey) return
    // Space on a focused button must still press that button.
    if (event.code === 'Space' && (event.target as HTMLElement).closest?.('button, a, summary, input')) return
    if (event.key.toLowerCase() === 'm' && event.type === 'keydown' && !event.repeat) return toggleSound()
    if (event.code === 'Escape' && event.type === 'keydown') return pause()
    const key = KEYS[event.code]
    if (!key || stage.querySelector('.card')) return
    event.preventDefault()
    running.press(key, event.type === 'keydown')
  }
  const onHide = () => document.hidden && pause()

  function pause() {
    if (!running || stage.querySelector('.card')) return
    running.pause(true)
    hush(true)
    const resume = button(j.resume, () => {
      stage.querySelector('.card')?.remove()
      running?.pause(false)
      hush(false)
      stage.focus({ preventScroll: true })
    })
    add(stage, h('div', { class: 'card' }, h('p', {}, h('strong', {}, j.paused)), h('p', { class: 'actions' }, resume, lift())))
    resume.focus({ preventScroll: true })
  }

  function start() {
    card.remove()
    pads.hidden = under.hidden = false
    running = runLevel({
      canvas,
      id,
      text,
      onSay: (message) => say(message),
      onHud: ({ clips, allClips, filters }) => {
        const found = filters.filter(Boolean).length
        status.textContent =
          id === 'flood'
            ? `${text.flood.counts[found]} ${text.flood.hits} · ${j.clips}: ${clips}/${allClips}`
            : `${text.stacks.signature} · ${j.clips}: ${clips}/${allClips}`
      },
      onDone: finish,
    })
    if (import.meta.env.DEV) Object.assign(window, { gameSim: running.sim })
    addEventListener('keydown', onKey)
    addEventListener('keyup', onKey)
    addEventListener('blur', pause)
    document.addEventListener('visibilitychange', onHide)
    stage.focus({ preventScroll: true })
    status.parentElement!.scrollIntoView({ block: 'start' })
  }

  leave = () => {
    hush(false)
    running?.stop()
    running = undefined
    removeEventListener('keydown', onKey)
    removeEventListener('keyup', onKey)
    removeEventListener('blur', pause)
    document.removeEventListener('visibilitychange', onHide)
  }

  function finish() {
    leave?.()
    pads.hidden = under.hidden = true
    stage.querySelector('.card')?.remove()
    add(stage, h('div', { class: 'card' }, h('p', {}, s.done), h('p', { class: 'actions' }, button(t.next, () => go(step + 1), { class: 'go' }))))
    stage.querySelector<HTMLElement>('.go')!.focus({ preventScroll: true })
  }
}

function title() {
  root.replaceChildren(
    h('div', { class: 'cover' }, h('div', { class: 'cover-pot', html: potArt() }), h('img', { class: 'cover-figure', src: images.figure, alt: '' })),
    h('h1', { tabindex: -1 }, text.title),
    h('p', { class: 'subtitle' }, text.subtitle),
    ...text.intro.map((line) => h('p', { class: 'lead' }, line)),
    h('p', { class: 'actions' }, button(t.start, () => go(1), { class: 'go' })),
    h('p', { class: 'small' }, text.duration),
    h('p', { class: 'small' }, text.disclaimer),
  )
}

function ending() {
  const e = text.ending
  root.replaceChildren(
    h('div', { class: 'stage wide', html: treasure() }),
    h('h1', { tabindex: -1 }, e.title),
    h('p', { class: 'lead' }, e.lead),
    h('p', { class: 'footnote' }, h('sup', {}, '1'), ` ${e.footnote}`),
    h('p', {}, e.museum),
    h('p', {}, e.party),
    h(
      'div',
      { class: 'serious' },
      h('p', {}, e.serious),
      h('ul', {}, h('li', {}, h('a', { href: links.article }, e.article)), h('li', {}, h('a', { href: links.service }, e.service))),
    ),
    h('p', { class: 'actions' }, button(t.restart, () => go(0), { class: 'quiet' })),
    h('p', { class: 'small' }, e.credits),
  )
}

function scene(step: number) {
  const id = SCENES[step - 1]
  const s = text[id]
  const place = h('div', { class: `scene scene-${id}` })
  let hints = 0
  const hint = button(t.hint, () => {
    hints = Math.min(3, hints + 1)
    say(`${t.hintNo.replace('{n}', String(hints))}: ${s.hints[hints - 1]}`)
  }, { class: 'quiet' })
  const facts = factsAt(Object.fromEntries(SCENES.map((name) => [name, text[name].facts])) as Record<SceneId, string[]>, step)

  root.replaceChildren(
    h('p', { class: 'where' }, t.sceneOf.replace('{n}', String(step)).replace('{all}', String(SCENES.length))),
    h('h1', { tabindex: -1 }, s.title),
    place,
    h('div', { class: 'talk' }, h('img', { src: images.figure, alt: '' }), speech, hint),
    h(
      'details',
      { class: 'notebook' },
      h('summary', {}, `${t.notebook} (${facts.length})`),
      facts.length ? h('ul', {}, ...facts.map((fact) => h('li', {}, fact))) : h('p', {}, t.notebookEmpty),
    ),
  )
  say(s.lead)
  scenes[id](place, step)
}

/** Quieter in the reading room, of course. */
function tuneFor(step: number): Parameters<typeof music> {
  const id = SCENES[step - 1]
  if (id === 'flood' || id === 'stacks') return [id]
  if (step === LAST_STEP) return ['finale']
  return ['archive', id === 'reading' ? 0.4 : 1]
}

function render(focus: boolean) {
  leave?.()
  leave = undefined
  const step = stepFromHash(location.hash)
  if (step === 0) title()
  else if (step === LAST_STEP) ending()
  else scene(step)
  if (canSound() && !soundButton.isConnected) root.insertBefore(soundButton, root.firstChild)
  music(...tuneFor(step))
  if (!focus) return
  root.scrollIntoView({ block: 'start' })
  root.querySelector<HTMLElement>('h1')!.focus({ preventScroll: true })
}

function go(step: number) {
  const hash = hashFromStep(step)
  // An empty hash cannot be set without a reload or a stray `#`, so the address is written directly.
  history.pushState({ muted: !isOn() }, '', hash || location.pathname)
  effect('page')
  render(true)
}

if ((history.state as { muted?: boolean } | null)?.muted) setOn(false)
drawSound()
addEventListener('popstate', () => render(true))
// Before the button's own handler, so the very click that starts the game is already heard.
for (const type of ['click', 'keydown']) root.addEventListener(type, (event) => soundButton.contains(event.target as Node) || wake(), true)
render(false)
