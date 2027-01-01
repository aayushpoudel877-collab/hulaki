import { beforeEach, describe, expect, it } from 'vitest'
import { addStamp, loadSave, loadSettings, loadStamps, putSave } from '../src/core/save'

let room = Infinity
const box = new Map<string, string>()
beforeEach(() => {
  box.clear(); room = Infinity
  ;(globalThis as any).localStorage = {
    getItem: (k: string) => box.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > room) throw new Error('full'); box.set(k, v) },
  }
})
describe('saves', () => {
  it('starts empty and comes back after a reload', () => {
    expect(loadSave().done).toBe(0)
    putSave({ done: 2, at: { ch: 2, beat: 'alley' }, answers: { sani: 1 }, facts: [] })
    expect(loadSave()).toMatchObject({ done: 2, at: { ch: 2, beat: 'alley' }, answers: { sani: 1 } })
  })
  it('carries progress over from the first version', () => {
    box.set('hulaki-campaign-v1', '{"completed":3,"choices":[]}')
    expect(loadSave().done).toBe(3)
  })
  it('survives a damaged save', () => {
    box.set('hulaki-save-2', '{"done":"lots","at":{"ch":9}}')
    expect(loadSave()).toMatchObject({ done: 0, at: null })
    box.set('hulaki-settings', '{"volume":40,"text":"x"}')
    expect(loadSettings()).toMatchObject({ volume: 1, text: 1 })
  })
  it('drops the oldest stamps when the browser is full', () => {
    const s = { img: 'x'.repeat(100), place: 'p', fact: 'f', on: 'o' }
    for (let i = 0; i < 5; i++) addStamp(s)
    room = 450
    addStamp({ ...s, place: 'new' })
    expect(loadStamps()[0].place).toBe('new')
    expect(loadStamps().length).toBeLessThan(5)
  })
})
