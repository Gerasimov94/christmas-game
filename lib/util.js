import { randomBytes, randomInt } from 'node:crypto'

export const SPEED = Math.max(0.1, Number(process.env.SPEED) || 1)
/** Игровые миллисекунды → реальные (SPEED ускоряет всё для тестов) */
export const T = ms => ms / SPEED

export const rnd = n => randomInt(n)
export const rand = (a, b) => a + Math.random() * (b - a)
export const pick = a => a[rnd(a.length)]
export const uid = (n = 9) => randomBytes(n).toString('base64url')
export const r10 = n => Math.round(n / 10) * 10
export const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x)

export function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Строка без управляющих символов, обрезанная по символам, а не по половинкам эмодзи */
export function clean(s, max) {
  if (typeof s !== 'string') return ''
  const t = s.slice(0, 4000).replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim()
  return [...t].slice(0, max).join('').trim()
}
