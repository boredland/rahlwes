import { describe, expect, it } from 'vitest'
import { iconSvg, shardsFor } from '../src/utils/logo-shapes'

const colours = { main: '#6673b6', accent: '#f17018' }

describe('shardsFor', () => {
  it('colours only the crossbar in the accent variant, so the letter stays readable as an R', () => {
    expect(shardsFor('accent').map((s) => s.tone)).toEqual(['main', 'accent', 'main', 'main'])
  })

  it('draws every piece in the main colour in the plain fallback', () => {
    expect(shardsFor('plain').every((s) => s.tone === 'main')).toBe(true)
  })

  it('keeps the same four pieces in both variants, so the icons need no change to switch', () => {
    expect(shardsFor('plain').map((s) => s.d)).toEqual(shardsFor('accent').map((s) => s.d))
    expect(shardsFor('accent')).toHaveLength(4)
  })
})

describe('iconSvg', () => {
  it('draws the accent colour exactly once in the accent variant and never in the plain one', () => {
    const count = (svg: string) => (svg.match(/#f17018/g) ?? []).length
    expect(count(iconSvg(shardsFor('accent'), colours))).toBe(1)
    expect(count(iconSvg(shardsFor('plain'), colours))).toBe(0)
  })

  it('is transparent unless a background is passed, because a tab icon must show the browser chrome through', () => {
    expect(iconSvg(shardsFor('accent'), colours)).not.toContain('<rect')
    expect(iconSvg(shardsFor('accent'), colours, { background: '#f9f8f6' })).toContain('<rect width="47" height="47" fill="#f9f8f6"/>')
  })

  it('recolours only the main pieces for dark browser chrome and adds no style block otherwise', () => {
    const dark = iconSvg(shardsFor('accent'), colours, { darkMain: '#f7d5d0' })
    expect(dark).toContain('@media (prefers-color-scheme:dark){.main{fill:#f7d5d0}}')
    expect(dark.match(/class="accent"/g)).toHaveLength(1)
    expect(dark.match(/class="main"/g)).toHaveLength(3)
    expect(iconSvg(shardsFor('accent'), colours)).not.toContain('<style>')
  })

  it('renders at the requested pixel size without changing the drawing', () => {
    const small = iconSvg(shardsFor('accent'), colours, { size: 16 })
    const large = iconSvg(shardsFor('accent'), colours, { size: 512 })
    expect(small).toContain('width="16" height="16"')
    expect(large).toContain('width="512" height="512"')
    expect(small.replace(/width="16" height="16"/, '')).toBe(large.replace(/width="512" height="512"/, ''))
  })
})
