/** Everything the browser remembers. Nothing leaves the player's machine. */
export interface Settings { quality: 'auto' | 'low' | 'medium' | 'high'; volume: number; music: number; look: number; invert: boolean; text: number; calm: boolean }
export interface Save { done: number; at: { ch: number; beat: string } | null; answers: Record<string, number>; facts: string[] }
export interface Stamp { img: string; place: string; fact: string; on: string }

export const SETTINGS: Settings = { quality: 'auto', volume: 0.8, music: 0.6, look: 1, invert: false, text: 1, calm: false }
const KEY = { save: 'hulaki-save-2', settings: 'hulaki-settings', stamps: 'hulaki-stamps', old: 'hulaki-campaign-v1' }
/** False when the browser blocks storage, so the game can say that progress will not be kept. */
export let kept = true
const memory = new Map<string, string>()

function read(key: string): any {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return JSON.parse(memory.get(key) ?? 'null') }
}
function write(key: string, v: unknown) {
  const s = JSON.stringify(v)
  memory.set(key, s)
  try { localStorage.setItem(key, s); return true } catch { kept = false; return false }
}

const int = (v: unknown, lo: number, hi: number, or: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : or)
const num = (v: unknown, lo: number, hi: number, or: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v as number)) : or)

export function loadSave(): Save {
  const s = read(KEY.save)
  if (!s) { const o = read(KEY.old); return { done: int(o?.completed, 0, 5, 0), at: null, answers: {}, facts: [] } }
  const at = s.at && typeof s.at.beat === 'string' ? { ch: int(s.at.ch, 0, 4, 0), beat: s.at.beat } : null
  return { done: int(s.done, 0, 5, 0), at, answers: s.answers && typeof s.answers === 'object' ? s.answers : {}, facts: Array.isArray(s.facts) ? s.facts : [] }
}
export const putSave = (s: Save) => write(KEY.save, s)
export const resetSave = () => putSave({ done: 0, at: null, answers: {}, facts: [] })

export function loadSettings(): Settings {
  const s = read(KEY.settings) ?? {}
  return {
    quality: ['auto', 'low', 'medium', 'high'].includes(s.quality) ? s.quality : 'auto',
    volume: num(s.volume, 0, 1, SETTINGS.volume), music: num(s.music, 0, 1, SETTINGS.music), look: num(s.look, 0.3, 2.5, 1),
    invert: !!s.invert, text: num(s.text, 0.85, 1.5, 1),
    calm: typeof s.calm === 'boolean' ? s.calm : typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  }
}
export const putSettings = (s: Settings) => write(KEY.settings, s)

export const loadStamps = (): Stamp[] => { const s = read(KEY.stamps); return Array.isArray(s) ? s : [] }
/** Keeps the newest 24 pictures, fewer if the browser runs out of room. */
export function addStamp(s: Stamp) {
  const all = [s, ...loadStamps()].slice(0, 24)
  while (all.length > 1 && !write(KEY.stamps, all)) all.pop()
  return all.length
}
