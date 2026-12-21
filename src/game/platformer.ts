import { BODY, STEP, TILE, type Input } from './physics'
import { LEVELS, type Entity, type Level } from './levels'
import { BALL_RADIUS, createSim, stepSim, type Sim, type SimEvent } from './sim'
import type { GameText } from './text/de'
import { images, ink } from './art'
import { effect } from './sound'

export interface Hud {
  clips: number
  allClips: number
  filters: boolean[]
}

interface Options {
  canvas: HTMLCanvasElement
  id: Level['id']
  text: GameText
  onHud: (hud: Hud) => void
  onSay: (message: string) => void
  onDone: () => void
}

export interface Running {
  press: (key: keyof Input, down: boolean) => void
  pause: (on: boolean) => void
  stop: () => void
  sim: Sim
}

interface Pop {
  x: number
  y: number
  word: string
  age: number
}

/** Tiles are drawn smaller in the square picture on phones, or an obstacle appears one second before it is hit. */
const VIEW_H = { wide: 360, square: 460 }

const load = (src: string) => {
  const img = new Image()
  img.src = src
  return img
}

/** A number between 0 and 1 that is always the same for the same place, so shelves do not flicker. */
const noise = (a: number, b: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return n - Math.floor(n)
}

export function runLevel({ canvas, id, text, onHud, onSay, onDone }: Options): Running {
  const level = LEVELS[id]
  const sim = createSim(level)
  const ctx = canvas.getContext('2d')!
  const input: Input = { left: false, right: false, jump: false }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const font = getComputedStyle(canvas).fontFamily
  const art = {
    top: load(images.figureTop),
    front: load(images.figureFront),
    back: load(images.figureBack),
    stamp: load(images.stamp),
    star: load(images.star),
  }
  const allClips = level.entities.filter((e) => e.kind === 'clip').length
  const words = text.jump.words
  let pops: Pop[] = []
  let wordAt = 0
  let stride = 0
  let camera = { x: 0, y: 0 }
  let paused = false
  let frame = 0
  let last = 0
  let owed = 0

  const hud = () => onHud({ clips: sim.clips, allClips, filters: [...sim.filters] })
  const pop = (x: number, y: number, word = words[wordAt++ % words.length]) => pops.push({ x, y, word, age: 0 })

  function react(event: SimEvent) {
    effect(event.type)
    switch (event.type) {
      case 'stomp':
      case 'smash':
      case 'bump':
        pop(event.x, event.y)
        break
      case 'tea':
        pop(event.x, event.y, text.jump.teaWord)
        break
      case 'checkpoint':
        pop(event.x, event.y - 30, text.jump.checkpoint)
        break
      case 'filter':
        onSay(text.flood.found[sim.filters.filter(Boolean).length - 1])
        pop(sim.body.x, sim.body.y, text.flood.filters[event.index])
        break
      case 'locked':
        onSay(text.flood.locked)
        break
      case 'drowned':
      case 'fell':
        onSay(id === 'flood' ? text.flood.drowned : text.stacks.fell)
        break
      case 'rolled':
        onSay(text.stacks.ball)
        break
      case 'doorRight':
        onSay(text.stacks.right[event.index])
        break
      case 'doorWrong':
        onSay(text.stacks.wrong)
        break
      case 'done':
        onDone()
        break
    }
    hud()
  }

  function fit() {
    const box = canvas.getBoundingClientRect()
    const scale = Math.min(devicePixelRatio || 1, 2)
    const w = Math.round(box.width * scale)
    const h = Math.round(box.height * scale)
    if (w && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w
      canvas.height = h
    }
  }

  const mapH = level.grid.rows * TILE
  const mapW = level.grid.cols * TILE

  function draw(dt: number) {
    fit()
    const viewH = canvas.width > canvas.height * 1.3 ? VIEW_H.wide : VIEW_H.square
    const k = canvas.height / viewH
    const viewW = canvas.width / k
    const { body } = sim
    // A sector of the stacks is a room: the camera must not show the next one through the wall.
    const lead = sim.facing * viewW * 0.12
    const wantX = Math.max(0, Math.min(mapW - viewW, body.x + BODY.w / 2 - viewW * 0.4 + lead))
    // Room above the map, or the sign over the highest door is cut off.
    const wantY = Math.min(mapH - viewH, Math.max(-44, body.y - viewH * 0.45))
    const jump = Math.abs(wantX - camera.x) > viewW || dt === 0
    const ease = jump ? 1 : 1 - Math.exp(-dt * 6)
    camera = { x: camera.x + (wantX - camera.x) * ease, y: camera.y + (wantY - camera.y) * ease }

    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.fillStyle = ink.sky
    ctx.fillRect(0, 0, viewW, viewH)
    backdrop(viewW, viewH)
    ctx.translate(-camera.x, -camera.y)

    const from = Math.max(0, Math.floor(camera.x / TILE) - 1)
    const to = Math.min(level.grid.cols - 1, Math.ceil((camera.x + viewW) / TILE) + 1)
    for (const e of level.entities) if (e.col >= from - 1 && e.col <= to + 1) entity(e)
    tiles(from, to)
    foes()
    player(dt)
    if (sim.ball) ball()
    if (level.flood) water(viewW)
    effects(dt)
  }

  function backdrop(viewW: number, viewH: number) {
    const shift = reduced ? 0 : camera.x * 0.25
    for (let i = Math.floor(shift / 420); i <= (shift + viewW) / 420; i++) {
      const x = i * 420 - shift
      const top = 40 + noise(i, 1) * 70
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(x + 20, top + 60)
      ctx.lineTo(x + 150 + noise(i, 2) * 60, top)
      ctx.lineTo(x + 350, top + 40)
      ctx.lineTo(x + 330 + noise(i, 3) * 50, viewH)
      ctx.lineTo(x + 40, viewH)
      ctx.closePath()
      ctx.fillStyle = ink.paper
      ctx.fill()
      ctx.clip()
      ctx.lineWidth = 0.7
      ctx.strokeStyle = ink.grid
      ctx.beginPath()
      for (let g = 0; g < 420; g += 14) {
        ctx.moveTo(x + g, 0)
        ctx.lineTo(x + g, viewH)
      }
      for (let g = 0; g < viewH; g += 14) {
        ctx.moveTo(x, g)
        ctx.lineTo(x + 420, g)
      }
      ctx.stroke()
      ctx.restore()
    }
  }

  const SPINES = [ink.blue, ink.light, ink.paper, ink.brown, ink.blue, ink.light, ink.orange]

  function tiles(from: number, to: number) {
    for (let row = 0; row < level.grid.rows; row++) {
      for (let col = from; col <= to; col++) {
        const tile = level.grid.tiles[row][col]
        const x = col * TILE
        const y = row * TILE
        if (tile === '=') {
          ctx.fillStyle = ink.brown
          ctx.fillRect(x, y, TILE + 0.5, 11)
          ctx.fillStyle = ink.dark
          ctx.fillRect(x, y + 11, TILE + 0.5, 2)
        } else if (tile === '#' || tile === 'B') {
          const open = row > 0 && level.grid.tiles[row - 1][col] === '.'
          ctx.fillStyle = ink.deep
          ctx.fillRect(x, y, TILE + 0.5, TILE + 0.5)
          for (let i = 0; i < 4; i++) {
            const n = noise(col * 4 + i, row)
            ctx.fillStyle = SPINES[Math.floor(n * SPINES.length)]
            const tall = 24 + noise(row, col * 4 + i) * 8
            ctx.fillRect(x + i * 10 + 1, y + TILE - tall, 8, tall)
          }
          ctx.fillStyle = ink.brown
          ctx.fillRect(x, y, TILE + 0.5, open ? 9 : 5)
          if (tile === 'B') {
            ctx.fillStyle = ink.dark
            ctx.fillRect(x + 2, y - 7, TILE - 4, 9)
            ctx.fillStyle = ink.orange
            ctx.fillRect(x + 5, y - 11, TILE - 10, 6)
          }
        }
      }
    }
  }

  const bob = (e: Entity) => (reduced ? 0 : Math.sin(sim.time * 3 + e.col) * 3)

  function label(value: string, x: number, y: number, size: number, colour = ink.dark) {
    ctx.font = `700 ${size}px ${font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = colour
    ctx.fillText(value, x, y)
  }

  function sign(value: string, x: number, y: number, fill = ink.paper) {
    ctx.font = `700 15px ${font}`
    const w = ctx.measureText(value).width + 16
    ctx.fillStyle = fill
    ctx.fillRect(x - w / 2, y - 12, w, 24)
    ctx.lineWidth = 2
    ctx.strokeStyle = ink.dark
    ctx.strokeRect(x - w / 2, y - 12, w, 24)
    label(value, x, y + 1, 15)
  }

  function entity(e: Entity) {
    if (sim.taken.has(e)) return
    const x = (e.col + 0.5) * TILE
    const y = (e.row + 0.5) * TILE
    const floor = (e.row + 1) * TILE
    if (e.kind === 'clip') {
      ctx.save()
      ctx.translate(x, y + bob(e))
      ctx.rotate(0.5)
      ctx.strokeStyle = ink.dark
      ctx.lineWidth = 2.6
      ctx.beginPath()
      ctx.roundRect(-6, -12, 12, 24, 6)
      ctx.stroke()
      ctx.beginPath()
      ctx.roundRect(-3, -7, 6, 15, 3)
      ctx.stroke()
      ctx.restore()
    } else if (e.kind === 'tea') {
      const top = y + bob(e)
      ctx.fillStyle = ink.blue
      ctx.beginPath()
      ctx.moveTo(x - 14, top - 6)
      ctx.lineTo(x + 12, top - 6)
      ctx.lineTo(x + 7, top + 13)
      ctx.lineTo(x - 9, top + 13)
      ctx.fill()
      ctx.lineWidth = 4
      ctx.strokeStyle = ink.blue
      ctx.strokeRect(x + 10, top - 2, 8, 8)
      ctx.fillStyle = ink.orange
      ctx.fillRect(x - 12, top - 6, 22, 4)
      ctx.strokeStyle = ink.brown
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (const dx of [-6, 3]) {
        ctx.moveTo(x + dx, top - 11)
        ctx.quadraticCurveTo(x + dx + 5, top - 16, x + dx, top - 22)
      }
      ctx.stroke()
    } else if (e.kind === 'filter') {
      const top = y + bob(e)
      ctx.fillStyle = ink.orange
      ctx.beginPath()
      ctx.moveTo(x - 20, top - 18)
      ctx.lineTo(x + 20, top - 18)
      ctx.lineTo(x + 5, top + 3)
      ctx.lineTo(x + 5, top + 18)
      ctx.lineTo(x - 5, top + 13)
      ctx.lineTo(x - 5, top + 3)
      ctx.fill()
      sign(text.flood.filters[e.index], x, top - 32)
    } else if (e.kind === 'checkpoint') {
      const active = sim.spots.indexOf(e) <= sim.spot
      ctx.fillStyle = ink.dark
      ctx.fillRect(x - 2, floor - 58, 4, 58)
      ctx.fillStyle = active ? ink.orange : ink.paper
      ctx.beginPath()
      ctx.moveTo(x + 2, floor - 58)
      ctx.lineTo(x + 32, floor - 48)
      ctx.lineTo(x + 2, floor - 36)
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = ink.dark
      ctx.stroke()
    } else if (e.kind === 'door') {
      const sector = sim.level.entities.filter((o) => (o.kind === 'start' || o.kind === 'checkpoint') && o.col < e.col).length - 1
      ctx.fillStyle = ink.dark
      ctx.fillRect(x - 20, floor - 74, 40, 74)
      ctx.fillStyle = ink.light
      ctx.fillRect(x - 15, floor - 69, 30, 69)
      ctx.fillStyle = ink.orange
      ctx.fillRect(x + 7, floor - 34, 5, 5)
      sign(text.stacks.doors[sector][e.index], x - 2, floor - 88)
    } else if (e.kind === 'goal') {
      if (id === 'flood') {
        const open = !sim.filters.includes(false)
        ctx.strokeStyle = open ? ink.orange : ink.brown
        ctx.lineWidth = 7
        ctx.beginPath()
        ctx.arc(x, floor - 48, 20, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = ink.paper
        ctx.fill()
        ctx.lineWidth = 9
        ctx.strokeStyle = ink.brown
        ctx.beginPath()
        ctx.moveTo(x + 15, floor - 31)
        ctx.lineTo(x + 34, floor - 4)
        ctx.stroke()
        sign(text.flood.goal, x, floor - 86, open ? '#ffd9bd' : ink.paper)
      } else {
        ctx.fillStyle = ink.brown
        ctx.fillRect(x - 28, floor - 16, 56, 16)
        ctx.fillStyle = ink.orange
        ctx.beginPath()
        ctx.moveTo(x - 24, floor - 52)
        ctx.lineTo(x - 6, floor - 52)
        ctx.lineTo(x - 2, floor - 46)
        ctx.lineTo(x + 24, floor - 46)
        ctx.lineTo(x + 20, floor - 16)
        ctx.lineTo(x - 20, floor - 16)
        ctx.fill()
        sign('117', x, floor - 72)
      }
    }
  }

  function foes() {
    for (const foe of sim.foes) {
      if (!foe.alive) continue
      if (foe.kind === 'stamp') {
        if (art.stamp.complete) ctx.drawImage(art.stamp, foe.x + 1, foe.y - 1, 33, 41)
        // Its shadow says where it lands.
        ctx.fillStyle = 'rgb(45 42 41 / 0.25)'
        ctx.beginPath()
        ctx.ellipse(foe.x + 17, foe.floor + 40, 18, 3, 0, 0, Math.PI * 2)
        ctx.fill()
        continue
      }
      const wag = Math.sin(foe.time * 12) * 3
      ctx.save()
      ctx.translate(foe.x + 15, foe.y + 12)
      ctx.rotate(Math.sin(foe.time * 6) * 0.08)
      ctx.lineWidth = 3
      ctx.strokeStyle = ink.dark
      ctx.beginPath()
      ctx.moveTo(-7, 9)
      ctx.lineTo(-7 + wag, 20)
      ctx.moveTo(7, 9)
      ctx.lineTo(7 - wag, 20)
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.fillRect(-19, -14, 38, 25)
      ctx.lineWidth = 1.5
      ctx.strokeRect(-19, -14, 38, 25)
      ctx.fillStyle = ink.orange
      ctx.fillRect(-19, -9, 38, 2)
      ctx.fillStyle = ink.dark
      ctx.beginPath()
      ctx.arc(-6 + foe.dir * 3, 0, 2.4, 0, Math.PI * 2)
      ctx.arc(6 + foe.dir * 3, 0, 2.4, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(-11, -5)
      ctx.lineTo(-3, -3)
      ctx.moveTo(11, -5)
      ctx.lineTo(3, -3)
      ctx.stroke()
      ctx.restore()
    }
  }

  function player(dt: number) {
    const { body } = sim
    if (sim.hurt > 0 && Math.floor(sim.hurt * 10) % 2) return
    stride += Math.abs(body.vx) * dt * 0.055
    const running = Math.abs(body.vx) > 20
    const swing = !body.grounded ? 0.55 : running ? Math.sin(stride) * 0.5 : 0
    const scale = 68 / 400
    ctx.save()
    ctx.translate(body.x + BODY.w / 2, body.y + BODY.h + 1)
    if (sim.power > 0) {
      ctx.globalAlpha = 0.9
      if (art.star.complete) {
        ctx.save()
        ctx.translate(0, -32)
        if (!reduced) ctx.rotate(sim.time * 2)
        ctx.drawImage(art.star, -46, -46, 92, 92)
        ctx.restore()
      }
      ctx.globalAlpha = 1
    }
    ctx.scale(sim.facing * scale, scale)
    if (running && body.grounded) ctx.translate(0, -Math.abs(Math.sin(stride)) * 8)
    const leg = (img: HTMLImageElement, angle: number) => {
      ctx.save()
      ctx.translate(0, -190)
      ctx.rotate(angle)
      ctx.drawImage(img, -50, -214)
      ctx.restore()
    }
    if (art.top.complete && art.front.complete && art.back.complete) {
      leg(art.back, swing)
      leg(art.front, -swing)
      ctx.drawImage(art.top, -50, -404)
    }
    ctx.restore()
  }

  function ball() {
    const { x } = sim.ball!
    ctx.save()
    ctx.translate(x, 8 * TILE - BALL_RADIUS)
    ctx.rotate(x / BALL_RADIUS)
    ctx.fillStyle = ink.orange
    ctx.beginPath()
    ctx.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2)
    ctx.fill()
    ctx.lineWidth = 5
    for (let i = 0; i < 9; i++) {
      ctx.strokeStyle = i % 3 ? '#c9530a' : ink.paper
      ctx.beginPath()
      ctx.ellipse(0, 0, BALL_RADIUS - 4, 8 + noise(i, 7) * 40, i * 0.7, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  function water(viewW: number) {
    const y = sim.water
    const wave = (x: number) => y + (reduced ? 0 : Math.sin(x * 0.03 + sim.time * 2) * 5)
    ctx.fillStyle = 'rgb(255 250 243 / 0.93)'
    ctx.beginPath()
    ctx.moveTo(camera.x, mapH + 400)
    for (let x = camera.x; x <= camera.x + viewW + 20; x += 20) ctx.lineTo(x, wave(x))
    ctx.lineTo(camera.x + viewW + 20, mapH + 400)
    ctx.fill()
    // The flood is made of search results: index cards bobbing on and under the surface.
    for (let i = Math.floor(camera.x / 46) - 1; i <= (camera.x + viewW) / 46 + 1; i++) {
      for (let depth = 0; depth < 4; depth++) {
        const x = i * 46 + noise(i, depth) * 30
        ctx.save()
        ctx.translate(x, wave(x) + depth * 38 + 6)
        ctx.rotate((noise(depth, i) - 0.5) * 1.1 + (reduced ? 0 : Math.sin(sim.time * 1.5 + i) * 0.08))
        ctx.fillStyle = noise(i, depth + 9) > 0.8 ? ink.light : '#fff'
        ctx.fillRect(-20, -13, 40, 26)
        ctx.lineWidth = 1
        ctx.strokeStyle = ink.brown
        ctx.strokeRect(-20, -13, 40, 26)
        ctx.fillStyle = ink.orange
        ctx.fillRect(-20, -8, 40, 1.5)
        ctx.restore()
      }
    }
  }

  function effects(dt: number) {
    pops = pops.filter((p) => (p.age += dt) < 0.9)
    for (const p of pops) {
      const size = reduced ? 1 : Math.min(1, p.age * 9) * (1 + Math.max(0, 0.18 - p.age))
      ctx.save()
      ctx.translate(p.x, p.y - 22)
      ctx.scale(size, size)
      ctx.globalAlpha = Math.min(1, (0.9 - p.age) * 5)
      if (art.star.complete) ctx.drawImage(art.star, -52, -52, 104, 104)
      ctx.rotate(-0.12)
      ctx.lineWidth = 6
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#fff'
      ctx.font = `700 21px ${font}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeText(p.word, 0, 0)
      label(p.word, 0, 0, 21)
      ctx.restore()
    }
  }

  function loop(now: number) {
    frame = requestAnimationFrame(loop)
    // After a hidden tab the clock has jumped; nobody wants to have been playing meanwhile.
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
    last = now
    if (!paused) {
      owed += dt
      while (owed >= STEP) {
        owed -= STEP
        const vy = sim.body.vy
        stepSim(sim, input)
        // Stomps, springs and bumps also throw the player up, and have sounds of their own.
        if (vy - sim.body.vy > 300 && !sim.events.length) effect('jump')
        sim.events.forEach(react)
        if (sim.done) break
      }
    }
    draw(paused ? 0.0001 : dt)
    if (sim.done) cancelAnimationFrame(frame)
  }

  hud()
  frame = requestAnimationFrame(loop)

  return {
    sim,
    press: (key, down) => {
      input[key] = down
    },
    pause: (on) => {
      paused = on
      if (on) Object.assign(input, { left: false, right: false, jump: false })
    },
    stop: () => cancelAnimationFrame(frame),
  }
}
