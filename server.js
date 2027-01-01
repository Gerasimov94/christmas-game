import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import QRCode from 'qrcode'
import { Room, images } from './lib/room.js'
import { remember } from './lib/questions.js'
import { pick, rnd, isObj, SPEED } from './lib/util.js'

const PORT = Number(process.env.PORT) || 3000
const PUBLIC = fileURLToPath(new URL('./public', import.meta.url))
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'
const HOUR = 3600e3
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
}

// Вечеринка важнее чистоты: неожиданная ошибка пишется в лог, игра продолжается
process.on('uncaughtException', e => { console.error('[uncaught]', e); if (e?.code === 'EADDRINUSE') process.exit(1) })
process.on('unhandledRejection', e => console.error('[unhandled]', e))

function lan() {
  const all = []
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue
      let w = /^192\.168\./.test(a.address) ? 3 : /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address) ? 2 : 0
      if (/^(en|eth|wl)/i.test(name)) w += 4
      if (/^(utun|tun|tap|bridge|docker|veth|vmnet|br-)/i.test(name)) w -= 4
      all.push([w, a.address])
    }
  }
  all.sort((a, b) => b[0] - a[0])
  return `http://${all[0]?.[1] ?? 'localhost'}:${PORT}`
}

// ───────── HTTP ─────────
const bigScreen = ua => /TV|BRAVIA|AFT[A-Z]|Tizen|Web0S|webOS/i.test(ua) || (/Mozilla/.test(ua) && !/Mobi|Android|iPhone|iPad/i.test(ua))
// Стили в разметке ставит сам клиент, поэтому unsafe-inline только для style. ws:/wss: явно: старые Safari и ТВ не считают их 'self'
const SECURITY = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self' https://www.youtube.com https://s.ytimg.com", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:", "media-src 'self' https:", "connect-src 'self' ws: wss: https://*.apple.com",
    'frame-src https://www.youtube.com https://www.youtube-nocookie.com', "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
}
const server = http.createServer(async (req, res) => {
  const send = (code, type, body, head = {}) => {
    res.writeHead(code, { 'Content-Type': type, ...SECURITY, 'Cache-Control': 'no-cache', ...head })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'method')
    const u = new URL(req.url, 'http://x')
    let p
    try { p = decodeURIComponent(u.pathname) } catch { return send(400, 'text/plain', 'bad path') }
    if (p === '/health') return send(200, 'text/plain', 'ok')
    // Адрес в домашней сети нужен только ТВ, открытому на том же компьютере, где работает сервер
    if (p === '/info' && LOCAL.test(address(req))) return send(200, MIME['.json'], JSON.stringify({ lan: lan() }))
    if (p === '/qr.svg') {
      const text = u.searchParams.get('u') ?? ''
      if (!text || text.length > 500) return send(400, 'text/plain', 'bad u')
      return send(200, MIME['.svg'], await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }))
    }
    if (p.startsWith('/img/')) {
      const b = images.get(p.slice(5))
      return b ? send(200, 'image/png', b, { 'Cache-Control': 'private, max-age=86400, immutable' }) : send(404, 'text/plain', 'no image')
    }
    // Главная на телевизоре и компьютере сразу открывает большой экран; телефоны и ссылки из QR (?r=) идут на вход для гостей
    if (p === '/' && !u.searchParams.has('r') && !u.searchParams.has('play') && bigScreen(req.headers['user-agent'] || '')) {
      res.writeHead(302, { Location: '/tv' + u.search, 'Cache-Control': 'no-store', Vary: 'User-Agent' })
      return res.end()
    }
    const file = path.resolve(PUBLIC, '.' + (p === '/' ? '/index.html' : p === '/tv' || p === '/tv/' ? '/tv.html' : p))
    if (!file.startsWith(PUBLIC + path.sep) || p.includes('\0')) return send(404, 'text/plain', 'not found')
    let body
    try { body = await fs.promises.readFile(file) } catch { return send(404, 'text/plain; charset=utf-8', 'Не найдено') }
    send(200, MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', body)
  } catch (e) {
    console.error('[http]', e)
    if (!res.headersSent) send(500, 'text/plain', 'error'); else res.end()
  }
})

// ───────── комнаты ─────────
const rooms = new Map()
function createRoom() {
  if (rooms.size >= 500) {
    const idle = [...rooms.values()].filter(r => !r.clients.size).sort((a, b) => a.active - b.active)[0]
    if (!idle) return null
    drop(idle)
  }
  let code
  do code = Array.from({ length: 4 }, () => pick(LETTERS)).join(''); while (rooms.has(code))
  const room = new Room(code, String(rnd(10000)).padStart(4, '0'))
  rooms.set(code, room)
  console.log(`[${code}] комната создана`)
  return room
}
function drop(room) { rooms.delete(room.code); room.destroy(); console.log(`[${room.code}] комната удалена`) }

// Лимиты на один IP. Вся компания сидит за одним роутером, поэтому с запасом: 16 телефонов, ТВ и переподключения
const MAX_CONN_IP = 80, MAX_CONN = 2000, MAX_ROOMS_MIN = 10
const conns = new Map() // ip → число открытых сокетов
const made = new Map() // ip → времена создания комнат
const recentRooms = ip => (made.get(ip) ?? []).filter(t => Date.now() - t < 60000)

const fails = new Map() // ip+код → времена неверных пинов
const recentFails = k => (fails.get(k) ?? []).filter(t => Date.now() - t < 60000)

setInterval(() => {
  for (const r of rooms.values()) {
    try {
      r.watch()
      const idle = Date.now() - r.active
      // Пустая комната без игроков (обновили страницу ТВ) не нужна уже через 15 минут
      if (idle > 12 * HOUR || (!r.players.size && !r.clients.size && idle > HOUR / 4)) drop(r)
    } catch (e) { console.error('[watch]', e) }
  }
}, Math.max(100, 1000 / SPEED))
setInterval(() => { for (const k of fails.keys()) if (!recentFails(k).length) fails.delete(k); for (const k of made.keys()) if (!recentRooms(k).length) made.delete(k) }, 60000)

// ───────── WebSocket ─────────
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 300 * 1024 })
wss.on('error', e => { console.error('[ws]', e.message); if (e.code === 'EADDRINUSE') process.exit(1) })

const LOCAL = /^(::1|(::ffff:)?127\..*)$/
function address(req) {
  const ip = req.socket.remoteAddress ?? ''
  // За туннелем/прокси все приходят с одного адреса. Railway кладёт адрес клиента в X-Real-IP, остальные дописывают X-Forwarded-For
  const fwd = String(req.headers['x-real-ip'] ?? '').trim() || String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()
  return fwd && /^(::1$|(::ffff:)?(127|10|192\.168|172\.(1[6-9]|2\d|3[01])|100)\.)/.test(ip) ? fwd : ip
}

wss.on('connection', (ws, req) => {
  const c = {
    role: null, room: null, player: null, pid: null,
    send(m) {
      if (ws.readyState !== ws.OPEN) return
      // Захлебнувшийся клиент переподключится и получит свежий снимок
      if (ws.bufferedAmount > 4e6) return ws.terminate()
      ws.send(JSON.stringify(m))
    },
    close() { setTimeout(() => ws.close(), 50) },
  }
  const ip = c.ip = address(req)
  if (wss.clients.size > MAX_CONN || (conns.get(ip) ?? 0) >= MAX_CONN_IP) {
    ws.on('error', () => {})
    c.send({ t: 'err', e: 'toomany' })
    return ws.close(1013)
  }
  conns.set(ip, (conns.get(ip) ?? 0) + 1)
  let budget = 80, at = Date.now()
  ws.alive = true
  ws.on('pong', () => { ws.alive = true })
  ws.on('error', () => {})
  ws.on('close', () => { const n = conns.get(ip) - 1; if (n > 0) conns.set(ip, n); else conns.delete(ip); try { c.room?.detach(c) } catch (e) { console.error(e) } })
  ws.on('message', (data, binary) => {
    ws.alive = true
    const now = Date.now()
    budget = Math.min(80, budget + (now - at) * 0.04 * Math.max(1, SPEED)); at = now
    if (budget < 1 || binary) return
    budget--
    let m
    try { m = JSON.parse(data) } catch { return }
    if (!isObj(m) || typeof m.t !== 'string') return
    try {
      if (m.t === 'ping') c.send({ t: 'pong' }) // клиент проверяет, жив ли сокет
      else if (m.t === 'hello') hello(c, m, ip)
      else c.room?.handle(c, m)
    } catch (e) { console.error(`[${c.room?.code}] сообщение ${m.t.slice(0, 20)}:`, e) }
  })
})

function hello(c, m, ip) {
  const err = e => c.send({ t: 'err', e })
  const enter = room => {
    if (c.room && c.room !== room) c.room.detach(c)
    c.room = room
    room.attach(c)
  }
  const room = typeof m.code === 'string' ? rooms.get(m.code.trim().toUpperCase()) : null
  /** Пароль верный? Ошибку отправляет сам */
  const pinOk = () => {
    const k = ip + ' ' + room.code, f = recentFails(k)
    // Гости сидят за одним NAT с телевизором: чужие опечатки не должны закрыть дверь всей компании
    const home = [...room.clients].some(x => x.ip === ip)
    if (f.length >= (home ? 100 : 15)) { err('toomany'); return false }
    if (String(m.pin ?? '') !== room.pin) { fails.set(k, [...f, Date.now()]); err('badpin'); return false }
    return true
  }
  if (m.role === 'tv') {
    let r = room && m.key === room.key ? room : null
    // Другой браузер или другой телевизор: вернуться в идущую игру можно по коду и паролю
    if (!r && m.pin !== undefined) {
      if (!room) return err('noroom')
      if (!pinOk()) return
      r = room
    }
    if (!r) {
      const mine = recentRooms(ip)
      if (mine.length >= MAX_ROOMS_MIN || !(r = createRoom())) return err('toomany')
      made.set(ip, [...mine, Date.now()])
      remember(r, m.seen)
    }
    c.room?.detach(c)
    c.role = 'tv'; c.player = null
    return enter(r)
  }
  if (m.role !== 'phone' || typeof m.pid !== 'string' || !/^[\w-]{8,64}$/.test(m.pid)) return
  if (!room) return err('noroom')
  if (room.isKicked(m.pid)) return err('kicked')
  const known = room.byPid.get(m.pid)
  if (!known) {
    if (!pinOk()) return
    if (room.players.size >= 16) return err('full')
  }
  c.room?.detach(c)
  c.role = 'phone'; c.pid = m.pid; c.player = known ?? null
  enter(room)
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue }
    ws.alive = false
    ws.ping()
  }
}, 10000)

server.on('error', e => { console.error('[http]', e.message); process.exit(1) })
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Мандариновый огонёк запущен${SPEED !== 1 ? ` (SPEED=${SPEED})` : ''}\n  Телевизор: http://localhost:${PORT}/tv\n  В сети:    ${lan()}\n`)
})
