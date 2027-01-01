// Боты для проверки игры.
//   node scripts/bots.js --url ws://localhost:3000/ws --n 16 [--length short|full] [--games 2]
//   node scripts/bots.js --n 5 --code ABCD --pin 1234 [--keep]   — просто гости в твоей комнате
// SPEED=20 задай такой же, как у сервера. Код выхода 1, если нарушен хоть один инвариант.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1] }
const URL_ = arg('url', `ws://localhost:${process.env.PORT || 3000}/ws`)
const N = Math.max(1, Math.min(16, Number(arg('n', 6)) || 6))
const KEEP = !!arg('keep', false), GUEST = arg('code', null), LENGTH = arg('length', 'short')
const GAMES = Number(arg('games', 1)) || 1
const SPEED = Math.max(0.1, Number(process.env.SPEED) || 1)
const T = ms => ms / SPEED
const wait = ms => new Promise(r => setTimeout(r, ms))
const rand = (a, b) => a + Math.random() * (b - a), int = n => Math.floor(Math.random() * n), pick = a => a[int(a.length)]

const tracks = JSON.parse(fs.readFileSync(new URL('../content/tracks.json', import.meta.url))).filter(t => t.audio)
const NAMES = ['Аня', 'Боря', 'Вика', 'Гоша', 'Даша', 'Егор', 'Жанна', 'Захар', 'Инна', 'Костя', 'Лена', 'Миша', 'Настя', 'Олег', 'Полина', 'Рома']
const EMOJI = ['🦊', '🐻', '🐸', '🦄', '🐙', '🐯', '🐼', '🦉', '🐷', '🐔', '🐨', '🦁', '🐰', '🐺', '🐹', '🐲']
const FACTS = ['Холодная гречка с вареньем', 'Голуби, они следят', 'Космонавтом-стоматологом', 'В очереди в МФЦ', 'Шевелю ушами', 'Третий блендер', 'Кусок льда из морозилки', 'Танцую с пылесосом', 'Сжёг воду', 'Салат из одного огурца']
const JOKES = ['Застрял в лифте с оленем', 'Это был не я, а Снегурочка', 'Навигатор увёл в Кострому', 'Мандарины сами себя съели', 'Борода на техобслуживании', 'Я думал, это завтра']

const problems = []
const bad = msg => { if (!problems.includes(msg)) { problems.push(msg); console.error('НАРУШЕНИЕ:', msg) } }

// ───────── рисунок бота: настоящий PNG ─────────
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length)
  b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8)
  b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length)
  return b
}
function drawing() {
  const S = 240, px = Buffer.alloc(S * (S + 1), 0)
  let x = S / 2, y = S / 2, a = 0
  for (let c = 1; c < 4; c++) for (let i = 0; i < 400; i++) {
    a += rand(-0.35, 0.35); x += Math.cos(a) * 2; y += Math.sin(a) * 2
    if (x < 8 || y < 8 || x > S - 8 || y > S - 8) { a += Math.PI / 2; x = Math.max(8, Math.min(S - 8, x)); y = Math.max(8, Math.min(S - 8, y)) }
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) px[(Math.round(y) + dy) * (S + 1) + 1 + Math.round(x) + dx] = c
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head[8] = 8; head[9] = 3
  const pal = Buffer.from([255, 243, 220, 163, 21, 58, 15, 64, 51, 255, 122, 26])
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('PLTE', pal), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}

// ───────── общий сокет ─────────
class Client {
  constructor(hello) { this.hello = hello; this.s = null; this.off = false; this.dead = false }
  open() {
    if (this.dead) return
    this.off = false
    const ws = this.ws = new WebSocket(URL_)
    ws.on('open', () => ws.send(JSON.stringify(this.hello())))
    ws.on('error', e => { this.lastError = e.message })
    ws.on('close', () => { if (this.ws === ws && !this.off && !this.dead) setTimeout(() => this.open(), 300) })
    ws.on('message', d => {
      if (this.ws !== ws) return
      const m = JSON.parse(d)
      try {
        if (m.t === 'state') { this.s = m; this.check(m); this.onState(m) } else if (m.t === 'err') this.onErr(m.e)
      } catch (e) { bad('бот упал на сообщении сервера: ' + e.stack) }
    })
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)) }
  drop() { this.off = true; this.ws?.close() }
  stop() { this.dead = true; this.ws?.close() }
  check() {} onState() {} onErr(e) { bad(`${this.name ?? 'ТВ'}: ошибка сервера ${e}`) }
}

function checkPlayers(s, who) {
  const ids = new Set(), hues = new Set()
  for (const p of s.players) {
    for (const k of ['score', 'delta']) if (!Number.isInteger(p[k]) || p[k] % 10 || p[k] < 0) bad(`${who}: ${k}=${p[k]} не кратно 10`)
    if (ids.has(p.id) || hues.has(p.hue) || p.hue < 0 || p.hue > 15) bad(`${who}: повтор id или hue`)
    ids.add(p.id); hues.add(p.hue)
  }
  if (s.players.length && s.players.filter(p => p.host).length !== 1) bad(`${who}: ведущих не один`)
  const r = s.q?.reveal
  if (r) {
    const refs = [...Object.keys(r.votes ?? {}), ...(r.ranks ?? []).map(x => x.id), ...(r.entries ?? []).flatMap(e => [e.by, ...e.votes]), ...(r.mvp ?? []).filter(Boolean), r.loser ?? null].filter(Boolean)
    for (const id of refs) if (!ids.has(id)) bad(`${who}: reveal ссылается на неизвестного игрока`)
    for (const x of r.ranks ?? []) if (x.pts % 10) bad(`${who}: ranks.pts не кратно 10`)
  }
}

// ───────── телевизор ─────────
let secret = null // правильные данные текущего вопроса, известные ТВ до reveal
const seen = new Map() // qid → что ТВ увидел на reveal
class Tv extends Client {
  constructor() {
    super(() => ({ t: 'hello', role: 'tv', code: this.s?.code, key: this.s?.key }))
    this.rounds = new Set(); this.kinds = {}; this.print = ''; this.movedAt = Date.now(); this.lastQ = 0; this.finals = 0; this.errs = 0
  }
  check(s) {
    checkPlayers(s, 'ТВ')
    const q = s.q
    if (q && q.stage !== 'reveal' && ('reveal' in q || 'correct' in q)) bad('ТВ: ответ виден до reveal')
    if (q?.entries?.some(e => 'by' in e)) bad('ТВ: голосование не анонимно')
    const print = [s.phase, s.round?.id, q?.id, q?.stage, q?.go, s.paused].join()
    if (print !== this.print) { this.print = print; this.movedAt = Date.now() }
    if (q) {
      const n = Number(q.id.slice(1))
      if (n < this.lastQ) bad('qid пошёл назад')
      this.lastQ = n
      secret = q.stage === 'reveal' ? null : { id: q.id, media: q.media }
      if (q.stage === 'reveal' && !seen.has(q.id)) { seen.set(q.id, 1); this.kinds[q.kind] = (this.kinds[q.kind] ?? 0) + 1; this.rounds.add(s.round.id) }
    }
  }
  onState(s) {
    const q = s.q
    if (q?.media && q.stage === 'ask' && this.mediaFor !== q.id) {
      this.mediaFor = q.id
      const id = q.id, fail = Math.random() < 0.12
      if (fail) this.errs++
      if (Math.random() < 0.9) setTimeout(() => this.send({ t: fail ? 'mediaerr' : 'mediaok', qid: id }), T(rand(300, 2500)))
      if (Math.random() < 0.2) setTimeout(() => this.send({ t: 'mediaerr', qid: 'q' + (Number(id.slice(1)) - 1) }), T(1000)) // запоздалый, должен быть проигнорирован
    }
    if (s.phase === 'final' && this.phase !== 'final') this.finals++
    this.phase = s.phase
  }
}

// ───────── игрок ─────────
class Bot extends Client {
  constructor(i, room) {
    super(() => ({ t: 'hello', role: 'phone', code: room.code, pin: room.pin, pid: this.pid }))
    this.pid = randomUUID(); this.i = i; this.name = NAMES[i]; this.acted = ''; this.skill = rand(0.4, 0.9)
  }
  /** Подождать и ответить, если вопрос ещё тот же */
  later(ms, qid, stage, fn) { setTimeout(() => { const q = this.s?.q; if (!this.off && q?.id === qid && q.stage === stage) fn(q) }, ms) }
  onErr(e) { if (GUEST) { console.error(`${this.name}: ${e}`); this.stop() } else super.onErr(e) }

  check(s) {
    checkPlayers(s, this.name)
    if ('key' in s) bad('телефону утёк key')
    const me = s.players.find(p => p.id === s.me?.id)
    if (!me?.host && 'pin' in s) bad('не ведущему утёк pin')
    const q = s.q
    if (!q) return
    if ('seq' in q) bad('телефону утёк seq')
    if ('media' in q && q.media !== true) bad('телефону утекло media')
    if (q.stage === 'reveal') return
    if ('reveal' in q || 'correct' in q || 'note' in q || s.me?.result) bad(`ответ утёк до reveal (${q.kind})`)
    if (q.entries?.some(e => 'by' in e)) bad('автор работы утёк до reveal')
    if (q.kind === 'who' && s.me && q.subs.includes(s.me.id)) for (const p of s.players) if (!q.subs.includes(p.id)) bad('автор факта вычисляется по subs')
    if (secret?.id === q.id && secret.media) {
      const { mytrack, ...rest } = s
      const dump = JSON.stringify(rest)
      if ((secret.media.audio && dump.includes(secret.media.audio)) || (secret.media.yt && q.options && !me?.host && dump.includes(secret.media.yt))) bad('ссылка на трек утекла на телефон')
    }
  }

  onState(s) {
    if (!s.me) {
      if (this.joining) return
      this.joining = true
      setTimeout(() => { this.joining = false }, 2000)
      return this.send({ t: 'join', name: this.name, emoji: EMOJI[this.i] })
    }
    if (!this.filled) {
      this.filled = true
      const qs = [...(s.prompts ?? ['Мой бесполезный талант'])].sort(() => Math.random() - 0.5).slice(0, 3)
      this.send({ t: 'facts', list: qs.map(q => ({ q, a: pick(FACTS) + (GUEST ? '' : ` (${this.i}-${int(1e4)})`) })) })
      const t = tracks[(this.i * 7 + 3) % tracks.length]
      this.send({ t: 'ready', on: true })
      this.send({ t: 'track', track: { title: t.title, artist: t.artist, audio: t.audio, cover: t.cover } })
    }
    const q = s.q
    if (!q || s.paused || q.stage === 'reveal') return
    const key = q.id + q.stage + (q.kind === 'potato' ? q.go + (q.holder === s.me.id) : q.go)
    if (this.acted === key) return
    this.acted = key
    if (!q.subs.includes(s.me.id)) return
    const others = s.players.filter(p => p.id !== s.me.id), id = q.id
    const think = q.left ?? s.left ? rand(0.08, 0.7) * s.left : T(rand(1500, 9000))
    const ans = (v, ms = think) => this.later(ms, id, 'ask', () => {
      this.send({ t: 'ans', qid: id, v })
      if (Math.random() < 0.15) this.later(T(300), id, 'ask', () => { this.send({ t: 'undo', qid: id }); this.later(T(400), id, 'ask', () => this.send({ t: 'ans', qid: id, v })) })
    })
    if (Math.random() < 0.04) return // задумался и не ответил
    if (q.stage === 'vote') {
      const e = q.entries.filter(e => !e.mine)
      return e.length && this.later(think, id, 'vote', () => this.send({ t: 'vote', qid: id, v: pick(e).id }))
    }
    switch (q.kind) {
      case 'choice': return ans(int(4))
      case 'who': case 'likely': return ans(pick(q.kind === 'who' ? others : s.players).id)
      case 'number': return ans(pick([88, 206, 1984, Math.round(10 ** rand(1, 5))]))
      case 'quip': {
        const text = pick(JOKES) + (GUEST ? '' : ' ' + this.i)
        this.later(think / 2, id, 'ask', () => this.send({ t: 'draft', qid: id, v: text.slice(0, 9) }))
        return Math.random() < 0.8 && ans(text)
      }
      case 'draw': {
        const v = drawing()
        this.later(think / 2, id, 'ask', () => this.send({ t: 'draft', qid: id, v }))
        return Math.random() < 0.8 && ans(v)
      }
      case 'stopwatch': return ans(Math.round(q.target + rand(-900, 900) / this.skill), T(q.target))
      case 'reaction': return q.go ? ans(Math.round(rand(190, 480)), T(rand(200, 500))) : Math.random() < 0.08 && ans(-1, T(2000))
      case 'simon': // цвета видны только на ТВ; бот «помнит» их лишь в своей комнате
        return q.go && ans(Array.from({ length: q.len }, (_, k) => (tvSeq?.id === id && Math.random() < this.skill + 0.1 ? tvSeq.seq[k] : int(4))))
      case 'tug': {
        if (!q.go) return
        const loop = () => { if (this.s?.q?.id !== id || this.s.q.stage !== 'ask' || this.off) return; this.send({ t: 'tap', qid: id, n: Math.max(1, Math.round(0.15 * SPEED * rand(4, 9))) }); setTimeout(loop, 150) }
        return loop()
      }
      case 'potato':
        if (q.go && q.holder === s.me.id) {
          this.later(T(rand(600, 2500)), id, 'ask', () => { this.acted = ''; const to = this.s.players.filter(p => p.on && p.id !== s.me.id && q.subs.includes(p.id)); if (to.length) this.send({ t: 'pass', qid: id, to: pick(to).id }) })
        }
    }
  }
}
let tvSeq = null

// ───────── режимы ─────────
if (GUEST) {
  const room = { code: String(GUEST).toUpperCase(), pin: String(arg('pin', '')) }
  const bots = Array.from({ length: N }, (_, i) => new Bot(i, room))
  for (const b of bots) { b.open(); await wait(150) }
  console.log(`${N} ботов идут в комнату ${room.code}. Ctrl+C — уйти.`)
  const iv = setInterval(() => {
    const live = bots.filter(b => !b.dead)
    if (!live.length || (!KEEP && live[0].s?.phase === 'final')) { clearInterval(iv); bots.forEach(b => b.stop()); setTimeout(() => process.exit(problems.length || !live.length ? 1 : 0), 200) }
  }, 1000)
} else {
  const fail = msg => { bad(msg); finish() }
  const tv = new Tv()
  tv.open()
  for (let i = 0; i < 50 && !tv.s; i++) await wait(100)
  if (!tv.s) { console.error('Сервер не ответил:', URL_, tv.lastError ?? ''); process.exit(1) }
  const base = tv.onState.bind(tv)
  tv.onState = s => { if (s.q?.seq) tvSeq = { id: s.q.id, seq: s.q.seq }; base(s) }
  const bots = Array.from({ length: N }, (_, i) => new Bot(i, { code: tv.s.code, pin: tv.s.pin }))
  for (const b of bots) { b.open(); await wait(20) }
  const until = async (fn, ms, what) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) { bad('не дождался: ' + what); return finish() } await wait(20) } }
  await until(() => tv.s.players.length === N && tv.s.players.every(p => p.facts === 3 && p.track), 8000, 'все в лобби с анкетами')
  const host = () => bots.find(b => b.s?.me && tv.s.players.find(p => p.host)?.id === b.s.me.id && !b.off && b.ws.readyState === 1)
  await until(host, 3000, 'ведущий')
  host().send({ t: 'cmd', c: 'config', length: LENGTH })
  const iv = setInterval(() => {
    // Хаос: случайный бот отваливается и возвращается
    if (Math.random() < 0.5 && tv.s.phase !== 'lobby') {
      const b = pick(bots)
      if (!b.off) { b.drop(); setTimeout(() => { if (!b.dead) b.open() }, T(rand(1000, 9000))) }
    }
    if (Date.now() - tv.movedAt > T(75000) + 6000) fail(`зависание на экране [${tv.print}]`)
  }, T(4000))

  function finish() {
    clearInterval(iv)
    console.log(problems.length ? `ПЛОХО, нарушений: ${problems.length}` : 'ЧИСТО')
    if (KEEP && !problems.length) return
    for (const c of [tv, ...bots]) c.stop()
    setTimeout(() => process.exit(problems.length ? 1 : 0), 300)
    return new Promise(() => {})
  }

  for (let g = 1; g <= GAMES; g++) {
    tv.rounds.clear(); tv.kinds = {}; tv.errs = 0
    const t0 = Date.now(), before = tv.finals
    const want = tv.s.config.rounds.filter(r => N >= 3 || (r !== 'who' && r !== 'mytrack'))
    await until(host, T(60000) + 3000, 'ведущий для старта')
    const press = setInterval(() => { if (tv.s.phase === 'lobby') host()?.send({ t: 'cmd', c: 'start' }) }, 300)
    await until(() => tv.s.phase !== 'lobby', 5000, 'старт партии')
    clearInterval(press)
    let acted = ''
    while (tv.finals === before) {
      const h = host(), k = tv.print
      // Ведущий жмёт «Дальше» на таблице, иногда проматывает правила и результат
      const lazy = tv.s.phase === 'board' || Math.random() < 0.3
      if (h && acted !== k && (tv.s.phase === 'board' || tv.s.phase === 'intro' || tv.s.q?.stage === 'reveal')) {
        await wait(T(800))
        if (tv.print === k && lazy) h.send({ t: 'cmd', c: 'next' })
        if (tv.s.phase !== 'board') acted = k
      }
      await wait(15)
    }
    await wait(100)
    // Повторная партия: анкеты и песни уже сыграны, эти раунды вправе пропуститься
    const missed = want.filter(r => !tv.rounds.has(r) && !(g > 1 && (r === 'who' || r === 'mytrack')))
    if (missed.length) bad('не сыграны раунды: ' + missed.join(', '))
    if (!tv.s.players.some(p => p.score > 0)) bad('в финале у всех ноль')
    console.log(`Партия ${g}: ${N} ботов, ${LENGTH}, ${((Date.now() - t0) / 1000).toFixed(1)} с, раундов ${tv.rounds.size}/${want.length}, вопросов ${Object.values(tv.kinds).reduce((a, b) => a + b, 0)}`, JSON.stringify(tv.kinds), 'mediaerr:', tv.errs)
    console.log('Счёт:', [...tv.s.players].sort((a, b) => b.score - a.score).slice(0, 5).map(p => `${p.name} ${p.score}`).join(', '))
    if (g < GAMES) {
      await until(host, T(60000) + 3000, 'ведущий для повтора')
      const press = setInterval(() => host()?.send({ t: 'cmd', c: 'again' }), 500) // ведущий мог отвалиться ровно в момент нажатия
      await until(() => tv.s.phase === 'lobby' && tv.s.players.every(p => p.score === 0), 5000, 'сброс очков')
      clearInterval(press)
    }
  }
  await finish()
}
