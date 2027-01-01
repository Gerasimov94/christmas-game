import { Timers } from './timers.js'
import { CATALOG, META, FACT_PROMPTS } from './content.js'
import { capacity, make } from './questions.js'
import { SPEED, T, rnd, rand, pick, uid, r10, isObj, shuffle, clean } from './util.js'

const REALTIME = new Set(['tug', 'potato', 'reaction', 'simon', 'stopwatch'])
const HAS_GO = new Set(['tug', 'potato', 'reaction', 'simon'])
const WORK = new Set(['quip', 'draw'])
const PLACES = [1000, 850, 700, 600, 500, 400, 300, 200]
const MAX_PLAYERS = 16, KICK = 180000 // мс, на сколько удалённому закрыт вход
const GRACE = 500 // мс форы после нуля: последние ответы и черновики ещё в пути
const INTRO = 9000, PREP = 3000, TUG = 15000

export const images = new Map() // id → Buffer, отдаётся по /img/:id
const okHost = (u, re) => {
  if (typeof u !== 'string' || u.length > 600) return null
  try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.port && re.test(x.hostname) ? x.href : null } catch { return null }
}
const AUDIO = /(^|\.)itunes\.apple\.com$|(^|\.)mzstatic\.com$/i

export class Room {
  constructor(code, pin) {
    this.code = code
    this.pin = pin
    this.key = uid(18)
    this.clients = new Set()
    this.players = new Map() // id → player
    this.byPid = new Map()
    this.host = null
    this.owner = null // настоящий ведущий: вернулся на связь — пульт снова у него
    this.phase = 'lobby'
    this.config = { rounds: CATALOG.map(r => r.id), length: 'short' }
    this.kicked = new Map() // pid → когда удалён
    this.used = { facts: new Set(), tracks: new Set() }
    this.imgs = []
    this.queue = []
    this.played = 0
    this.round = null
    this.q = null
    this.qn = 0
    this.paused = false
    this.pausePending = false
    this.main = null
    this.changed = 0
    this.active = Date.now()
    this.timers = new Timers(e => this.recover(e))
  }

  // ───────── рассылка ─────────
  push() {
    if (this.dirty || this.dead) return
    this.dirty = true
    setImmediate(() => {
      this.dirty = false
      for (const c of this.clients) {
        try { c.send(this.view(c)) } catch (e) { console.error('[view]', e) }
      }
    })
  }
  tick(msg) { for (const c of this.clients) c.send(msg) }

  view(c) {
    const tv = c.role === 'tv', p = c.player ?? null, host = !!p && p.id === this.host
    const board = this.phase === 'board', reveal = this.phase === 'play' && this.q?.stage === 'reveal'
    const s = {
      t: 'state', phase: this.phase, code: this.code,
      paused: this.paused, pausePending: this.pausePending,
      left: this.main && !this.main.hidden ? this.timers.left(this.main) : null,
      total: this.main && !this.main.hidden ? Math.round(this.main.total) : null,
      config: this.config, catalog: CATALOG,
      players: [...this.players.values()].map(x => ({
        id: x.id, name: x.name, emoji: x.emoji, hue: x.hue, score: x.score,
        delta: reveal ? x.delta : board ? x.roundDelta : 0,
        on: x.socks.size > 0, ready: x.ready, free: this.isFree(x), done: this.isDone(x), host: x.id === this.host, facts: x.facts.length, track: !!x.track,
      })),
      round: this.round && this.phase !== 'lobby' && this.phase !== 'final' ? {
        id: this.round.id, title: this.round.title, how: this.round.how, index: this.played,
        count: this.played + this.queue.filter(id => capacity(this, id) > 0).length,
      } : null,
      me: null,
      q: this.q && this.phase === 'play' ? this.viewQ(tv, p) : null,
    }
    if (tv) s.key = this.key
    if (tv || host) s.pin = this.pin
    if (!tv) {
      if (p) {
        s.me = { id: p.id, answer: null, voted: null, result: null }
        if (s.q) {
          const a = this.q.answers.get(p.id)
          s.me.answer = a === undefined ? null : this.q.kind === 'draw' ? true : a.v
          s.me.voted = this.q.votes.get(p.id) ?? null
          s.me.result = reveal ? this.q.results.get(p.id) ?? null : null
        }
        s.myfacts = p.facts
        s.mytrack = p.track
      }
      if (!p || this.phase === 'lobby' || board || this.phase === 'final') s.prompts = FACT_PROMPTS
    }
    return s
  }

  viewQ(tv, p) {
    const q = this.q, asking = q.stage !== 'reveal'
    const o = { id: q.id, kind: q.kind, n: q.n, of: q.of, stage: q.stage, text: q.text }
    if (q.options) o.options = q.options
    // «Кто это?»: список без автора выдал бы автора. До reveal его видит только сам автор.
    o.subs = q.kind === 'who' && asking && p?.id !== q.correct ? [...this.players.keys()] : [...q.subs]
    if (HAS_GO.has(q.kind)) o.go = q.go || (tv && !!q.show)
    if (q.media) o.media = tv ? q.media : true
    if (q.unit !== undefined) o.unit = q.unit
    if (q.target) o.target = q.target
    if (q.teams) o.teams = Object.fromEntries(q.teams)
    if (q.kind === 'potato') o.holder = q.holder
    if (q.seq) { o.len = q.len; if (tv) o.seq = q.seq }
    if (q.stage === 'vote') o.entries = q.entries.map(e => ({ id: e.id, ...e.body, mine: !!p && e.by === p.id }))
    if (!asking) o.reveal = q.reveal
    if (!asking && tv && q.seen) o.seen = q.seen // ТВ запоминает сыгранное, чтобы не повторять в следующих запусках
    return o
  }

  isDone(p) {
    const q = this.q
    if (this.phase !== 'play' || !q || q.stage === 'reveal') return false
    if (q.stage === 'vote') return q.votes.has(p.id)
    if (q.kind === 'who' && p.id === q.correct) return q.authorDone
    return q.answers.has(p.id)
  }

  // ───────── игроки ─────────
  online() { return [...this.players.values()].filter(p => p.socks.size) }
  /** В игре или отвалился только что (телефон заснул) */
  near(p) { return p.socks.size > 0 || Date.now() - p.offAt < T(60000) }

  attach(c) {
    this.clients.add(c)
    this.active = Date.now()
    if (c.player) c.player.socks.add(c)
    this.hostCheck()
    this.push()
  }
  detach(c) {
    if (!this.clients.delete(c)) return
    const p = c.player
    if (p && p.socks.delete(c) && !p.socks.size) p.offAt = Date.now()
    this.checkDone()
    this.push()
  }

  join(c, m) {
    const name0 = clean(m.name, 14)
    if (!name0) return c.send({ t: 'err', e: 'name' })
    let p = c.player ?? this.byPid.get(c.pid)
    if (!p && this.players.size >= MAX_PLAYERS) return c.send({ t: 'err', e: 'full' })
    const taken = new Set([...this.players.values()].filter(x => x !== p).map(x => x.name.toLowerCase()))
    let name = name0
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = clean(name0, 14 - String(i).length - 1) + ' ' + i
    const emoji = clean(m.emoji, 8).slice(0, 24) || '🎄'
    if (p) { p.name = name; p.emoji = emoji } else {
      const hues = new Set([...this.players.values()].map(x => x.hue))
      p = {
        id: uid(6), pid: c.pid, name, emoji, hue: pick([...Array(16).keys()].filter(h => !hues.has(h))),
        score: 0, delta: 0, roundDelta: 0, ready: false, facts: [], track: null, trackBad: false, askedFacts: 0, askedTracks: 0, socks: new Set(), offAt: 0,
      }
      this.players.set(p.id, p)
      this.byPid.set(p.pid, p)
      const q = this.q
      if (this.phase === 'play' && q.stage === 'ask' && !REALTIME.has(q.kind)) q.subs.add(p.id)
      if (this.phase === 'play' && q.stage === 'vote') q.subs.add(p.id)
    }
    // Все вкладки этого же телефона становятся этим игроком
    for (const x of this.clients) if (x.role === 'phone' && this.byPid.get(x.pid) === p) { x.player = p; p.socks.add(x) }
    if (!this.host) this.host = this.owner = p.id
    this.hostCheck()
    this.push()
  }

  /** Никто не смотрит на экран этого игрока: телефон отключился или страница свёрнута */
  isFree(p) { return ![...p.socks].some(c => !c.away) }
  /** Тот же человек открыл игру в другом браузере (сканер QR, мессенджер): отдаём ему его шар и очки */
  claim(c, id) {
    const p = this.players.get(id)
    if (c.player || !p) return
    if (!this.isFree(p)) return c.send({ t: 'err', e: 'busy' })
    this.byPid.set(c.pid, p)
    for (const x of this.clients) if (x.role === 'phone' && x.pid === c.pid) { x.player = p; p.socks.add(x) }
    this.hostCheck()
    this.push()
  }

  hostCheck() {
    if (this.owner !== this.host && this.players.get(this.owner)?.socks.size) { this.host = this.owner; return this.push() }
    const h = this.players.get(this.host)
    if (h && (h.socks.size || Date.now() - h.offAt < T(30000))) return
    const n = this.online()[0]
    if (n && n.id !== this.host) { this.host = n.id; this.push() }
  }

  isKicked(pid) { return Date.now() - (this.kicked.get(pid) ?? -Infinity) < KICK }
  kick(id) {
    const p = this.players.get(id)
    if (!p) return
    const pids = [...this.byPid].filter(([, x]) => x === p).map(([pid]) => pid)
    for (const pid of pids) { this.kicked.set(pid, Date.now()); this.byPid.delete(pid) }
    this.players.delete(id)
    for (const c of [...p.socks]) {
      this.clients.delete(c)
      c.player = null; c.room = null
      c.send({ t: 'err', e: 'kicked' })
      c.close()
    }
    if (this.host === id) this.host = (this.online()[0] ?? [...this.players.values()][0])?.id ?? null
    if (this.owner === id) this.owner = this.host
    this.push()
    if (!this.players.size) return this.toLobby()
    if (this.phase === 'play') this.forget(id)
  }

  /** Вычищает удалённого из текущего вопроса; если без него вопрос теряет смысл, идём дальше */
  forget(id) {
    const q = this.q
    if (q.stage === 'reveal') {
      const r = q.reveal
      if (r.correct === id || r.loser === id) return this.nextQuestion()
      if (r.votes) for (const [k, v] of Object.entries(r.votes)) if (k === id || v === id) delete r.votes[k]
      if (r.ranks) r.ranks = r.ranks.filter(x => x.id !== id)
      if (r.leaders) r.leaders = r.leaders.filter(x => x !== id)
      if (r.entries) r.entries = r.entries.filter(e => e.by !== id).map(e => ({ ...e, votes: e.votes.filter(v => v !== id) }))
      if (r.mvp) r.mvp = r.mvp.map(x => (x === id ? null : x))
      if (q.teams) q.teams.delete(id)
      q.subs.delete(id)
      return
    }
    if (q.kind === 'who' && q.correct === id) return this.nextQuestion(true)
    q.subs.delete(id)
    q.answers.delete(id); q.votes.delete(id); q.drafts.delete(id)
    if (q.kind === 'likely') for (const [k, a] of q.answers) if (a.v === id) q.answers.delete(k)
    if (q.stage === 'vote') {
      const gone = new Set(q.entries.filter(e => e.by === id).map(e => e.id))
      q.entries = q.entries.filter(e => e.by !== id)
      for (const [k, v] of q.votes) if (gone.has(v)) q.votes.delete(k)
      for (const s of [...q.subs]) if (!q.entries.some(e => e.by !== s)) q.subs.delete(s)
      if (q.entries.length < 2) return this.reveal()
    }
    if (q.teams) {
      q.teams.delete(id)
      if (new Set(q.teams.values()).size < 2) return this.nextQuestion(true)
    }
    if (q.kind === 'potato') {
      if (q.subs.size < 2) return this.nextQuestion(true)
      if (q.holder === id) this.toss(this.potatoTargets()[0] ?? [...q.subs][0])
    }
    this.checkDone()
  }

  // ───────── ход игры ─────────
  /** Любая смена экрана проходит здесь: старые таймеры умирают */
  enter() {
    this.timers.clear()
    clearInterval(this.ticker)
    this.ticker = null
    this.main = null
    this.changed = performance.now()
    this.push()
  }
  timer(ms, fn, { grace = 0, hidden = false } = {}) {
    this.main = this.timers.after(T(ms + grace), fn, { grace: T(grace), hidden })
  }
  setPaused(on) {
    if (on && this.phase === 'play' && this.q.stage === 'ask' && REALTIME.has(this.q.kind) && !this.paused) {
      this.pausePending = true
      this.push()
    } else this.freeze(on)
  }
  freeze(on) {
    this.pausePending = false
    this.paused = on
    if (on) this.timers.pause(); else this.timers.resume()
    this.push()
  }
  recover(e) {
    console.error(`[${this.code}] сбой, перехожу дальше:`, e)
    try { this.endRound() } catch (e2) {
      console.error(e2)
      this.enter(); this.q = null; this.phase = 'board'
    }
  }
  /** Раз в секунду: роль ведущего и страховка от зависания */
  watch() {
    this.hostCheck()
    if ((this.phase === 'intro' || this.phase === 'play') && !this.timers.set.size) this.recover(new Error('нет активного таймера'))
  }

  toLobby() {
    this.enter()
    this.freeze(false)
    this.phase = 'lobby'
    this.round = this.q = null
    this.queue = []
    this.played = 0
    for (const p of this.players.values()) { p.score = p.delta = p.roundDelta = 0; p.ready = false }
  }

  start() {
    if (this.phase !== 'lobby' || !this.online().length) return
    const queue = this.config.rounds.filter(id => capacity(this, id) > 0)
    if (!queue.length) return
    this.toLobby()
    this.queue = [...this.config.rounds]
    this.nextRound()
  }

  nextRound() {
    this.enter()
    this.freeze(false)
    this.q = null
    for (const p of this.players.values()) p.delta = p.roundDelta = 0
    while (this.queue.length) {
      const id = this.queue.shift(), of = capacity(this, id)
      if (!of) continue
      this.played++
      this.round = { ...CATALOG.find(r => r.id === id), kind: META[id][0], n: 0, of, done: 0, asked: 0, errors: 0, keys: new Set() }
      this.phase = 'intro'
      console.log(`[${this.code}] раунд ${id}, вопросов: ${of}, онлайн: ${this.online().length}`)
      this.timer(INTRO, () => this.nextQuestion())
      return
    }
    this.phase = 'final'
    this.round = null
  }

  endRound() {
    this.enter()
    this.q = null
    if (this.pausePending) this.freeze(false)
    if (!this.round?.done) return this.nextRound()
    this.phase = 'board'
  }

  /** replace: заменить текущий вопрос, не увеличивая номер */
  nextQuestion(replace = false) {
    this.enter()
    const r = this.round
    if (this.pausePending) this.freeze(true)
    if (!replace) r.n++
    this.lastKey = null
    const spec = r.n > r.of ? null : make(this, r.id)
    if (!spec) return this.endRound()
    for (const p of this.players.values()) p.delta = 0
    const q = this.q = {
      ...spec, seen: this.lastKey, id: 'q' + ++this.qn, kind: r.kind, n: r.n, of: r.of, stage: 'ask', go: false, authorDone: false,
      subs: new Set(this.players.keys()), answers: new Map(), votes: new Map(), drafts: new Map(), results: new Map(), reveal: null,
    }
    this.phase = 'play'
    const done = () => this.finishAsk()
    switch (q.kind) {
      case 'choice': case 'who':
        if (q.kind === 'who') {
          q.subs.delete(q.correct)
          // На общем экране автор «отвечает» вместе со всеми, чтобы не выдать себя
          this.timers.after(T(rand(3000, 9000)), () => { q.authorDone = true; this.push() })
        }
        if (q.media) q.wait = this.timers.after(T(6000), () => this.mediaReady())
        else this.timer(r.id === 'trivia' ? 20000 : 25000, done, { grace: GRACE })
        break
      case 'likely': this.timer(20000, done, { grace: GRACE }); break
      case 'number': this.timer(25000, done, { grace: GRACE }); break
      case 'quip': this.timer(50000, done, { grace: GRACE }); break
      case 'draw': this.timer(60000, done, { grace: GRACE }); break
      case 'stopwatch': this.timer(q.target + 15000, done, { hidden: true }); break
      case 'tug': case 'potato': {
        // Только что отвалившиеся тоже в игре: телефон мог заснуть на секунду. Онлайн-игроки первыми, чтобы команды были ровными
        const on = shuffle([...this.players.values()].filter(p => this.near(p))).sort((a, b) => (b.socks.size > 0) - (a.socks.size > 0)).map(p => p.id)
        if (on.length < 2) return this.endRound()
        q.subs = new Set(on)
        if (q.kind === 'tug') {
          q.teams = this.tugTeams(on)
          q.taps = new Map(on.map(id => [id, 0]))
          q.here = new Map(on.map(id => [id, 0])) // сколько тиков игрок был на связи: его вес в команде
          q.ticks = 0
          this.timer(PREP, () => this.go(() => {
            q.t0 = performance.now()
            this.timer(TUG, done, { grace: GRACE })
            this.ticker = setInterval(() => { try { q.ticks++; for (const id of q.here.keys()) if (this.players.get(id)?.socks.size) q.here.set(id, q.here.get(id) + 1); this.tick({ t: 'tick', ...this.tug() }) } catch (e) { console.error(e) } }, 125)
          }))
        } else {
          q.holder = on[0]
          this.timer(PREP, () => this.go(() => {
            q.passAt = performance.now()
            this.timer(rand(14000, 26000), done, { hidden: true })
            this.potatoWatch()
          }))
        }
        break
      }
      case 'reaction':
        this.timer(PREP + rand(2000, 6000), () => this.go(() => this.timer(5000, done, { hidden: true, grace: GRACE })), { hidden: true })
        break
      case 'simon': // ТВ получает go через 3 с и мигает, телефоны — когда показ закончился, иначе можно просто списывать с экрана
        this.timer(PREP, () => {
          q.show = true
          this.main = null
          this.changed = performance.now()
          this.timers.after(T(400 + q.len * (q.len > 6 ? 620 : 700)), () => this.go(() => this.timer(8000 + q.len * 1500, done, { grace: GRACE })))
          this.push()
        })
        break
      default: throw new Error('неизвестный kind ' + q.kind)
    }
  }

  go(fn) { this.q.go = true; this.changed = performance.now(); fn(); this.push(); this.checkDone() }

  mediaReady() {
    const q = this.q
    if (!q?.wait) return
    this.timers.set.delete(q.wait); clearTimeout(q.wait.h)
    q.wait = null
    this.timer(25000, () => this.finishAsk(), { grace: GRACE })
    this.push()
  }
  mediaError() {
    const q = this.q, r = this.round
    if (r.id === 'mytrack') { const p = this.players.get(q.correct); if (p) p.trackBad = true }
    if (++r.errors > 8) { console.warn(`[${this.code}] звук не играет, закрываю раунд`); return this.endRound() }
    this.nextQuestion(true)
  }

  // Если темп игроков уже известен по прошлой битве, делим так, чтобы средняя сила команд была ближе всего
  tugTeams(on) {
    const rate = on.map(id => this.players.get(id).tapRate).filter(x => x > 0), mid = rate.reduce((s, x) => s + x, 0) / rate.length
    let best, gap = Infinity
    for (let k = 0; k < (rate.length ? 300 : 1); k++) {
      const flip = Math.random() < .5 ? 1 : 0, side = shuffle(on.map((_, i) => (i + flip) % 2)), sum = [0, 0], n = [0, 0]
      on.forEach((id, i) => { sum[side[i]] += this.players.get(id).tapRate || mid; n[side[i]]++ })
      const g = rate.length ? Math.abs(sum[0] / n[0] - sum[1] / n[1]) : 0
      if (g < gap) { gap = g; best = side }
    }
    return new Map(on.map((id, i) => [id, best[i]]))
  }
  // Сила команды — тапы на одного играющего. Кто не нажал ни разу, не считается; кто отвалился, весит столько, сколько был на связи
  tug() {
    const q = this.q, avg = t => {
      let taps = 0, w = 0
      for (const [id, x] of q.teams) if (x === t && q.taps.get(id) > 0) { taps += q.taps.get(id); w += q.ticks ? Math.max(.1, q.here.get(id) / q.ticks) : 1 }
      return w ? taps / w : 0
    }
    const a = avg(0), b = avg(1)
    return { pos: Math.max(-100, Math.min(100, Math.round((b - a) * 2.5))), a: Math.round(a * 10) / 10, b: Math.round(b * 10) / 10 }
  }

  potatoTargets() { return shuffle([...this.q.subs].filter(id => id !== this.q.holder && this.players.get(id)?.socks.size)) }
  toss(to) { this.q.holder = to; this.q.passAt = performance.now(); this.push() }
  potatoWatch() {
    this.timers.after(T(250), () => {
      const q = this.q, h = this.players.get(q.holder)
      const held = Math.min(performance.now() - q.passAt, h && !h.socks.size ? Date.now() - h.offAt : 0)
      if (!h || held >= T(3000)) { const to = this.potatoTargets()[0]; if (to) this.toss(to) }
      this.potatoWatch()
    })
  }

  /** Все, кто онлайн, ответили — не ждём таймер */
  checkDone() {
    const q = this.q
    if (this.phase !== 'play' || q.stage === 'reveal' || q.closing || q.kind === 'tug' || q.kind === 'potato' || !this.allDone()) return
    q.closing = true
    // Пауза даёт последнему ответившему время нажать «Отменить». А ещё телефон мог моргнуть связью или проснуться после паузы: вернулся без ответа — вопрос продолжается
    this.timers.after(T(REALTIME.has(q.kind) ? 400 : 1200), () => { if (this.allDone()) this.finishStage(); else q.closing = false })
  }
  allDone() {
    const q = this.q, map = q.stage === 'vote' ? q.votes : q.answers
    const wait = [...q.subs].filter(id => this.players.get(id)?.socks.size)
    return wait.length > 0 && wait.every(id => map.has(id))
  }
  finishStage() { if (this.q.stage === 'vote') this.reveal(); else this.finishAsk() }

  finishAsk() {
    const q = this.q
    if (!WORK.has(q.kind)) return this.reveal()
    this.enter()
    for (const [id, v] of q.drafts) if (!q.answers.has(id) && this.players.has(id)) q.answers.set(id, { v })
    q.entries = shuffle([...q.answers].map(([by, a]) => ({ id: uid(5), by, body: q.kind === 'draw' ? { img: '/img/' + this.saveImage(a.v) } : { text: a.v } })))
    q.closing = false
    if (q.entries.length < 2) return this.reveal()
    q.stage = 'vote'
    q.subs = new Set([...this.players.keys()].filter(id => q.entries.some(e => e.by !== id)))
    this.timer(30000, () => this.reveal(), { grace: GRACE })
  }
  saveImage(buf) {
    const id = uid(12)
    images.set(id, buf)
    this.imgs.push(id)
    while (this.imgs.length > 96) images.delete(this.imgs.shift())
    return id
  }

  // ───────── подсчёт ─────────
  reveal() {
    const q = this.q
    this.enter()
    if (this.pausePending) this.freeze(true)
    q.stage = 'reveal'
    q.closing = false
    q.wait = null
    q.reveal = this.score(q)
    if (q.note) q.reveal.note = q.note
    if (q.info) Object.assign(q.reveal, q.info)
    this.round.done++
    for (const p of this.players.values()) {
      const pts = q.results.get(p.id)?.pts ?? 0
      p.delta = pts
      p.score += pts
      p.roundDelta += pts
    }
    this.timer(WORK.has(q.kind) ? 14000 : 7000, () => this.nextQuestion())
  }

  score(q) {
    const res = (id, ok, pts, msg) => q.results.set(id, { ok, pts: r10(pts), msg })
    const votes = () => Object.fromEntries([...q.answers].map(([id, a]) => [id, a.v]))
    const late = () => { for (const id of q.subs) if (!q.results.has(id)) res(id, false, 0, 'Время вышло') }
    const ranked = (rows, by, bonus) => { // rows: [{id, v, d}]
      rows.sort((x, y) => x.d - y.d)
      return rows.map((x, i) => {
        const place = rows.findIndex(y => y.d === x.d)
        const pts = (PLACES[place] ?? 100) + (bonus && x.d === 0 ? 500 : 0)
        res(x.id, place === 0, pts, x.d === 0 && bonus ? 'В яблочко!' : place === 0 ? 'Лучше всех!' : `${place + 1}-е место`)
        return { id: x.id, v: x.v, pts }
      })
    }
    switch (q.kind) {
      case 'choice': case 'who': {
        let wrong = 0
        for (const [id, a] of q.answers) {
          const ok = a.v === q.correct
          if (!ok) wrong++
          res(id, ok, ok ? 500 + 500 * a.f : 0, ok ? pick(['Верно!', 'Точно!', 'В самую мандаринку!']) : pick(['Мимо', 'Не угадано', 'Почти. Но нет']))
        }
        late()
        if (q.kind === 'who') res(q.correct, null, wrong * 80, wrong ? `Тебя не узнали: ${wrong}` : 'Тебя раскусили')
        return { correct: q.correct, votes: votes() }
      }
      case 'likely': {
        const n = {}
        for (const a of q.answers.values()) n[a.v] = (n[a.v] ?? 0) + 1
        const max = Math.max(0, ...Object.values(n)), leaders = Object.keys(n).filter(k => n[k] === max)
        for (const [id, a] of q.answers) { const ok = leaders.includes(a.v); res(id, ok, ok ? 500 : 0, ok ? 'Ты с большинством' : 'Особое мнение') }
        late()
        return { votes: votes(), leaders }
      }
      case 'number': {
        const ranks = ranked([...q.answers].map(([id, a]) => ({ id, v: a.v, d: Math.abs(a.v - q.correct) })), 0, true)
        late()
        return { correct: q.correct, ranks }
      }
      case 'stopwatch': {
        const ranks = [...q.answers].map(([id, a]) => {
          const d = Math.abs(a.v - q.target), pts = r10(1000 * Math.max(0, 1 - d / 2000))
          res(id, pts > 0, pts, `Промах ${(d / 1000).toFixed(2).replace('.', ',')} с`)
          return { id, v: a.v, pts, d }
        }).sort((x, y) => x.d - y.d).map(({ d, ...x }) => x)
        late()
        return { ranks }
      }
      case 'reaction': {
        const all = [...q.answers].map(([id, a]) => ({ id, v: a.v, d: a.v }))
        const ranks = ranked(all.filter(x => x.v >= 0), 0, false)
        for (const x of all.filter(x => x.v < 0)) { res(x.id, false, 0, 'Фальстарт!'); ranks.push({ id: x.id, v: -1, pts: 0 }) }
        late()
        return { ranks }
      }
      case 'simon': {
        const ranks = [...q.answers].map(([id, a]) => {
          let n = 0
          while (n < q.len && a.v[n] === q.seq[n]) n++
          const pts = n * 150 + (n === q.len ? 300 : 0)
          res(id, n === q.len, pts, n === q.len ? 'Без единой ошибки!' : `Верных шагов: ${n}`)
          return { id, v: n, pts }
        }).sort((x, y) => y.pts - x.pts)
        late()
        return { correct: q.seq, ranks }
      }
      case 'tug': {
        const { a, b } = this.tug(), win = a === b ? null : a > b ? 0 : 1
        const mvp = [0, 1].map(t => {
          const best = [...q.teams].filter(([id, x]) => x === t && q.taps.get(id) > 0).sort((x, y) => q.taps.get(y[0]) - q.taps.get(x[0]))[0]
          return best ? best[0] : null
        })
        // Бонус лучшему зависит от размера команды: в меньшей стать лучшим проще
        const size = [0, 1].map(t => [...q.teams.values()].filter(x => x === t).length)
        const bonus = size.map(n => Math.round(30 * n / Math.max(...size)) * 10)
        for (const [id, t] of q.teams) {
          const m = mvp.includes(id), pl = this.players.get(id)
          if (pl && q.taps.get(id) > 0) pl.tapRate = q.taps.get(id) / Math.max(.1, q.here.get(id) / (q.ticks || 1))
          res(id, win === null ? null : t === win, (win === null ? 350 : t === win ? 700 : 0) + (m ? bonus[t] : 0), (win === null ? 'Ничья!' : t === win ? 'Мандарин ваш!' : 'Мандарин уплыл') + (m ? ' Ты лучший тапальщик команды' : ''))
        }
        return { win, a, b, mvp }
      }
      case 'potato':
        for (const id of q.subs) res(id, id !== q.holder, id === q.holder ? 0 : 300, id === q.holder ? 'Бабах! Ты весь в мандарине' : 'Пронесло!')
        return { loser: q.holder }
      case 'quip': case 'draw': {
        const rows = q.entries.map(e => ({ id: e.id, by: e.by, ...e.body, votes: [...q.votes].filter(([, v]) => v === e.id).map(([k]) => k) })).sort((x, y) => y.votes.length - x.votes.length)
        const max = rows[0]?.votes.length ?? 0, solo = rows.length === 1
        for (const e of rows) {
          const n = e.votes.length, win = solo || (n > 0 && n === max)
          res(e.by, win, n * 200 + (win ? 500 : 0) + (q.votes.has(e.by) ? 100 : 0), solo ? 'Победа без боя' : win ? 'Народ в восторге!' : n ? `Голосов: ${n}` : 'Недооценённый гений')
        }
        for (const id of this.players.keys()) if (!q.results.has(id)) res(id, null, 0, 'Без работы нет и очков')
        return { entries: rows }
      }
    }
    return {}
  }

  // ───────── входящие ─────────
  handle(c, m) {
    this.active = Date.now()
    const p = c.player, tv = c.role === 'tv'
    switch (m.t) {
      case 'join': if (!tv) this.join(c, m); return
      case 'cmd': if (tv || (p && p.id === this.host)) this.cmd(m, tv); return

      case 'mediaok': if (tv && this.asks(m) && this.q.media) this.mediaReady(); return
      case 'mediaerr': if (tv && this.asks(m) && this.q.media) this.mediaError(); return
    }
    if (m.t === 'away') { c.away = !!m.on; return this.push() }
    if (m.t === 'claim' && !tv) return this.claim(c, m.id)
    if (!p) return
    switch (m.t) {
      case 'ready': if (this.phase === 'lobby') { p.ready = !!m.on; this.push() } return
      case 'undo': {
        const q = this.q
        if (this.paused || this.phase !== 'play' || m.qid !== q.id || q.stage === 'reveal' || REALTIME.has(q.kind)) return
        if ((q.stage === 'vote' ? q.votes : q.answers).delete(p.id)) this.push()
        return
      }
      case 'facts':
        if (!Array.isArray(m.list)) return
        p.facts = m.list.slice(0, 5).filter(isObj).map(f => ({ q: clean(f.q, 120), a: clean(f.a, 90) })).filter(f => f.q && f.a)
        return this.push()
      case 'track': {
        if (m.track === null) p.track = null
        else if (isObj(m.track)) {
          const audio = okHost(m.track.audio, AUDIO), title = clean(m.track.title, 100), artist = clean(m.track.artist, 100)
          if (!audio || !title) return
          p.track = { title, artist, audio, cover: okHost(m.track.cover, AUDIO) }
        } else return
        p.trackBad = false
        return this.push()
      }
      case 'ans': return this.answer(p, m)
      case 'draft': {
        if (!this.asks(m) || !WORK.has(this.q.kind) || this.q.answers.has(p.id)) return
        const v = this.parse(p, m.v)
        if (v !== undefined) this.q.drafts.set(p.id, v)
        else if (m.v === '') this.q.drafts.delete(p.id)
        return
      }
      case 'vote': {
        const q = this.q
        if (this.paused || this.phase !== 'play' || q.stage !== 'vote' || m.qid !== q.id || q.votes.has(p.id)) return
        const e = q.entries.find(e => e.id === m.v)
        if (!e || e.by === p.id) return
        q.votes.set(p.id, e.id)
        this.push()
        return this.checkDone()
      }
      case 'tap': {
        const q = this.q
        if (!this.asks(m) || q.kind !== 'tug' || !q.go || !q.taps.has(p.id) || !Number.isFinite(m.n) || m.n <= 0) return
        const cap = Math.ceil(Math.min(TUG, (performance.now() - q.t0) * SPEED) / 1000 * 25) + 5
        q.taps.set(p.id, Math.max(q.taps.get(p.id), Math.min(cap, q.taps.get(p.id) + Math.floor(Math.min(m.n, 100)))))
        return
      }
      case 'pass': {
        const q = this.q
        if (!this.asks(m) || q.kind !== 'potato' || !q.go || q.holder !== p.id || m.to === p.id || typeof m.to !== 'string') return
        if (!q.subs.has(m.to) || !this.players.get(m.to)?.socks.size || performance.now() - q.passAt < T(500)) return
        return this.toss(m.to)
      }
    }
  }
  asks(m) { return this.phase === 'play' && this.q.stage === 'ask' && m.qid === this.q.id }

  answer(p, m) {
    const q = this.q
    if (this.paused || !this.asks(m) || !q.subs.has(p.id) || q.answers.has(p.id)) return
    const v = this.parse(p, m.v)
    if (v === undefined) return
    const f = this.main && q.kind !== 'reaction' ? Math.min(1, this.timers.left(this.main) / this.main.total) : 1
    q.answers.set(p.id, { v, f })
    this.push()
    this.checkDone()
  }

  /** Проверенное значение ответа или undefined */
  parse(p, v) {
    const q = this.q, num = Number.isFinite(v)
    switch (q.kind) {
      case 'choice': return Number.isInteger(v) && v >= 0 && v < 4 ? v : undefined
      case 'who': case 'likely': return typeof v === 'string' && this.players.has(v) ? v : undefined
      case 'number': {
        const n = typeof v === 'string' && v.length < 30 && v.trim() ? Number(v.replace(/\s/g, '').replace(',', '.')) : v
        return Number.isFinite(n) && Math.abs(n) <= 1e12 ? n : undefined
      }
      case 'quip': return clean(v, 80) || undefined
      case 'draw': {
        if (typeof v !== 'string' || v.length > 280000 || !v.startsWith('data:image/png;base64,')) return
        const b = Buffer.from(v.slice(22), 'base64')
        return b.length > 60 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a ? b : undefined
      }
      case 'stopwatch': return num && v >= 0 && v <= 120000 ? Math.round(v) : undefined
      case 'reaction': return v === -1 ? -1 : num && q.go && v >= 0 && v <= 20000 ? Math.round(v) : undefined
      case 'simon': return q.go && Array.isArray(v) && v.length <= 20 && v.every(x => Number.isInteger(x) && x >= 0 && x < 4) ? v.slice(0, q.len) : undefined
    }
  }

  cmd(m, tv) {
    // Двойной тап или ведущий и ТВ одновременно: второе нажатие не должно проскочить экран
    const bounce = performance.now() - this.changed < T(400)
    switch (m.c) {
      case 'start': return this.start()
      case 'pause': {
        if (this.phase === 'lobby' || this.phase === 'final') return
        return this.setPaused(typeof m.on === 'boolean' ? m.on : !(this.paused || this.pausePending))
      }
      case 'again': if (this.phase === 'final') this.toLobby(); return
      case 'next':
        if (bounce) return
        if (this.phase === 'play' && this.q.stage !== 'reveal') return this.paused ? this.setPaused(false) : this.finishStage()
        if (this.phase === 'board') { if (this.online().length) this.nextRound(); return }
        if (this.paused) this.setPaused(false)
        if (this.phase === 'intro' || this.phase === 'play') this.nextQuestion()
        return
      case 'skip':
        if (bounce) return
        if (this.phase === 'intro') return this.nextRound()
        if (this.phase === 'play') { this.pausePending = false; if (this.paused) this.setPaused(false); return this.endRound() }
        return
      case 'config': {
        if (Array.isArray(m.rounds)) {
          let r = [...new Set(m.rounds.filter(x => typeof x === 'string' && Object.hasOwn(META, x)))]
          if (r.length) this.config = { ...this.config, rounds: r }
        }
        if (m.length === 'short' || m.length === 'full') this.config = { ...this.config, length: m.length }
        return this.push()
      }
      case 'kick': if (typeof m.id === 'string' && (tv || m.id !== this.host)) this.kick(m.id); return
      case 'host': if (typeof m.id === 'string' && this.players.has(m.id)) { this.host = this.owner = m.id; this.push() } return
    }
  }


  destroy() {
    this.dead = true
    this.timers.clear()
    clearInterval(this.ticker)
    for (const id of this.imgs) images.delete(id)
    for (const c of [...this.clients]) c.close()
    this.clients.clear()
  }
}
