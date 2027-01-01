import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resample } from '../src/core/math'
import { along, length, Paths } from '../src/core/paths'

const roads = (id: string) => (JSON.parse(readFileSync(`public/data/${id}/osm.json`, 'utf8')).ways as { p: number[]; t: Record<string, string> }[]).filter((w) => w.t.highway).map((w) => ({ p: resample(w.p, 3) }))

describe('paths', () => {
  it('turns a corner instead of cutting it', () => {
    const p = new Paths([{ p: resample([0, 0, 50, 0], 3) }, { p: resample([50, 0, 50, 50], 3) }])
    const r = p.route(0, 0, 50, 50)
    expect(length(r)).toBeGreaterThan(95)
    const [x, z] = along(r, 50)
    expect(Math.hypot(x - 50, z)).toBeLessThan(4)
  })
  const legs: [string, string, number[]][] = [
    ['phewa', 'ridge to take-off', [226, -2632, 494, -2343]], ['bhaktapur', 'Durbar Square to the potters', [-59, -47, -106, 190]], ['bhaktapur', 'potters to the five roofs', [-106, 200, 56, 45]],
    ['kagbeni', 'riverbed to the kitchen', [100, -420, 460, -839]], ['kagbeni', 'south path', [200, 0, 460, -839]], ['langtang', 'old village to new', [330, -130, 1372, -195]], ['khumbu', 'the last climb', [-7, 923, -55, -754]], ['khumbu', 'upper climb', [-30, -100, -55, -754]],
  ]
  it.each(legs)('%s: %s', (id, _n, [a, b, c, d]) => {
    const r = new Paths(roads(id)).route(a, b, c, d)
    expect(length(r)).toBeLessThan(Math.hypot(c - a, d - b) * 2.6)
  })
})
