import { TRIVIA, NUMBERS, LIKELY, QUIPS, DRAWS, TRACKS, META } from './content.js'
import { shuffle, pick, rnd, rand } from './util.js'

// Очередь эпох в музыкальном раунде: на 20 песен выходит 7 новогодних, 8 мировых хитов и 5 русских
const GROUPS = ['ny', 'world', 'ru', 'world', 'ny', 'world', 'ny', 'ru']
const label = t => `${t.artist} — ${t.title}`
// Одну песню поют разные артисты (Santa Baby): такие варианты не должны стоять рядом
const song = t => t.title.toLowerCase().replace(/^(a|the) /, '').replace(/[^a-zа-яё0-9]/g, '').replace('comingto', 'cominto')

/** Неиспользованный элемент; когда всё сыграно, колода замешивается заново */
function fresh(room, deck, items, key) {
  if (!items.length) return null
  const used = (room.used[deck] ??= new Set())
  let free = items.filter(x => !used.has(key(x)))
  if (!free.length) {
    for (const x of items) used.delete(key(x))
    const now = room.round.keys
    free = items.filter(x => !now.has(deck + key(x)))
    if (!free.length) return null
  }
  const x = pick(free)
  used.add(key(x))
  room.round.keys.add(deck + key(x))
  room.lastKey = [deck, key(x)]
  return x
}

function choice(text, right, wrong, more) {
  const options = shuffle([right, ...wrong])
  return { text, options, correct: options.indexOf(right), ...more }
}
const distinctWrong = (labels, right) => shuffle([...new Set(labels)].filter(l => l.toLowerCase() !== right.toLowerCase())).slice(0, 3)

export const factKey = (p, f) => p.id + '|' + f.a.toLowerCase()
export const trackKey = p => p.id + '|' + p.track.audio
const freeFacts = (room, p) => p.facts.filter(f => !room.used.facts.has(factKey(p, f)))
const freeTrack = (room, p) => p.track && !p.trackBad && !room.used.tracks.has(trackKey(p))

/** Что этот телевизор уже показывал в прошлых запусках: { колода: [ключи, от старых к новым] } */
const DECKS = { music: () => TRACKS.map(label), trivia: () => TRIVIA.map(q => q[0]), number: () => NUMBERS.map(q => q[0]), quip: () => QUIPS, draw: () => DRAWS, likely: () => LIKELY }
export function remember(room, seen) {
  for (const [deck, keys] of Object.entries(DECKS)) {
    if (!Array.isArray(seen?.[deck])) continue
    const all = new Set(keys())
    const old = [...new Set(seen[deck].slice(-1000).filter(k => all.has(k)))]
    // Самое давнее возвращаем в колоду, чтобы новых хватило хотя бы на один полный раунд
    const keep = Math.max(0, all.size - META[deck][2])
    room.used[deck] = new Set(keep ? old.slice(-keep) : [])
  }
}

/** Наименее «засвеченный» автор: так в раунд попадают все по кругу */
function nextAuthor(room, list, counter) {
  if (!list.length) return null
  const min = Math.min(...list.map(p => p[counter]))
  return pick(list.filter(p => p[counter] === min))
}

/** Сколько вопросов реально получится; 0 — раунд пропускается */
export function capacity(room, id) {
  const want = META[id][room.config.length === 'full' ? 2 : 1]
  const all = [...room.players.values()]
  const near = all.filter(p => room.near(p)).length
  const cap = n => Math.min(want, n)
  switch (id) {
    case 'music': return cap(playable().length)
    case 'who': {
      if (all.filter(p => p.facts.length).length < 3) return 0
      const n = all.reduce((s, p) => s + freeFacts(room, p).length, 0)
      return n < 3 ? 0 : cap(n)
    }
    case 'mytrack': { const n = all.filter(p => freeTrack(room, p)).length; return n < 3 ? 0 : cap(n) }
    case 'trivia': return cap(TRIVIA.length)
    case 'number': return cap(NUMBERS.length)
    case 'likely': return near < 2 ? 0 : cap(LIKELY.length)
    case 'quip': return near < 2 ? 0 : cap(QUIPS.length)
    case 'draw': return near < 2 ? 0 : cap(DRAWS.length)
    case 'tug': case 'potato': return near < 2 ? 0 : want
    default: return near < 1 ? 0 : want
  }
}

const byGroup = {}
for (const t of TRACKS) (byGroup[t.g] ??= []).push(t)
const playable = () => TRACKS.filter(t => new Set(byGroup[t.g].map(x => label(x).toLowerCase())).size >= 4)

/** Собирает следующий вопрос раунда или null, если материал кончился */
export function make(room, id) {
  switch (id) {
    case 'music': {
      const pool = playable()
      const g = GROUPS[(room.round.asked++) % GROUPS.length]
      const used = room.used.music ?? new Set()
      const group = pool.filter(t => t.g === g)
      // Группа кончилась раньше остальных: возвращаем её песни, иначе целая эпоха пропала бы из игры
      if (group.every(t => used.has(label(t)))) for (const t of group) if (!room.round.keys.has('music' + label(t))) used.delete(label(t))
      const inG = group.filter(t => !used.has(label(t)))
      const t = fresh(room, 'music', inG.length ? inG : pool, label)
      if (!t) return null
      const media = t.audio ? { audio: t.audio } : { yt: t.yt, start: Number(t.start) || Math.round(rand(30, 60)) }
      return choice('Что это за песня?', label(t), distinctWrong(byGroup[t.g].filter(x => song(x) !== song(t)).map(label), label(t)), { media, info: { artist: t.artist, title: t.title, cover: t.cover } })
    }
    case 'trivia': {
      const x = fresh(room, 'trivia', TRIVIA, q => q[0])
      return x && choice(x[0], String(x[1]), x[2].map(String), { note: x[3] })
    }
    case 'who': {
      const p = nextAuthor(room, [...room.players.values()].filter(p => freeFacts(room, p).length), 'askedFacts')
      if (!p) return null
      const f = pick(freeFacts(room, p))
      p.askedFacts++
      room.used.facts.add(factKey(p, f))
      return { text: `${f.q}: «${f.a}»`, correct: p.id }
    }
    case 'mytrack': {
      const p = nextAuthor(room, [...room.players.values()].filter(p => freeTrack(room, p)), 'askedTracks')
      if (!p) return null
      p.askedTracks++
      room.used.tracks.add(trackKey(p))
      const { audio, title, artist, cover } = p.track
      return { text: 'Чья это песня вечера?', correct: p.id, media: { audio }, info: { title, artist, cover } }
    }
    case 'likely': { const x = fresh(room, 'likely', LIKELY, q => q); return x && { text: `Кто из нас ${x.replace(/[?？\s]+$/, '')}?` } }
    case 'quip': { const x = fresh(room, 'quip', QUIPS, q => q); return x && { text: x } }
    case 'draw': { const x = fresh(room, 'draw', DRAWS, q => q); return x && { text: x } }
    case 'number': {
      const x = fresh(room, 'number', NUMBERS, q => q[0])
      return x && { text: x[0], correct: x[1], unit: typeof x[2] === 'string' ? x[2] : '', note: x[3] }
    }
    case 'stopwatch': {
      const target = fresh(room, 'stopwatch', [5000, 7000, 10000, 12000], String)
      return { text: `Останови ровно на ${target / 1000} секундах`, target }
    }
    case 'tug': return { text: 'Тапай! Тяни мандарин на свою сторону!' }
    case 'potato': return { text: 'Избавься от мандарина, пока не рвануло!' }
    case 'reaction': return { text: 'Жди зелёный… и жми!' }
    case 'simon': {
      const len = room.config.length === 'full' && room.round.n > 1 ? 8 : 6
      const seq = []
      while (seq.length < len) {
        const c = rnd(4)
        if (seq.length > 1 && seq.at(-1) === c && seq.at(-2) === c) continue
        seq.push(c)
      }
      return { text: 'Смотри на гирлянду и повтори', seq, len, correct: seq }
    }
  }
  return null
}
