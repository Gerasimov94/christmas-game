import LOBBY from './lobby-tracks.js';
// Весь звук ТВ: синтез эффектов (WebAudio) и музыка вопросов (audio или YouTube).
let ctx = null, out = null, muted = false;
export const isMuted = () => muted;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    out = ctx.createGain(); out.gain.value = .5;
    out.connect(comp).connect(ctx.destination);
  }
  ctx.resume?.().catch(() => {});
}

function tone(f, at = 0, dur = .2, { type = 'triangle', v = .5, to = 0, att = .005 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + .05);
}
let noiseBuf = null;
function noise(at = 0, dur = .2, { f = 1000, to = 0, v = .4, q = .7, type = 'lowpass' } = {}) {
  if (!ctx || muted) return;
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t);
  if (to) b.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(b).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + dur + .05);
}
const chord = (fs, at, dur, o) => fs.forEach((f) => tone(f, at, dur, o));

export const sfx = {
  join(i = 0) { const f = [523, 587, 659, 784, 880][i % 5]; tone(f, 0, .5, { v: .35 }); tone(f * 2, .07, .6, { v: .25, type: 'sine' }); tone(f * 3, .14, .5, { v: .1, type: 'sine' }); },
  done() { tone(988, 0, .09, { v: .16, type: 'sine' }); tone(1319, .05, .12, { v: .13, type: 'sine' }); },
  tick(n) { tone(n <= 1 ? 1320 : 880, 0, .09, { v: .4, type: 'square' }); },
  page() { noise(0, .28, { f: 500, to: 4200, v: .22, type: 'bandpass' }); },
  drum(d = 1.1) { for (let t = 0; t < d; t += .055) noise(t, .07, { f: 900, v: .1 + .22 * t / d, type: 'bandpass' }); },
  reveal() { chord([523, 659, 784, 1047], 0, .9, { v: .2 }); tone(2093, .06, .7, { v: .1, type: 'sine' }); noise(0, .5, { f: 7000, v: .12, type: 'highpass' }); },
  boom() { noise(0, 1.6, { f: 1800, to: 50, v: 1 }); tone(130, 0, 1.1, { to: 28, v: .9, type: 'sine' }); noise(.05, .3, { f: 5000, v: .4, type: 'highpass' }); },
  pass() { tone(420, 0, .16, { to: 980, v: .3, type: 'sine' }); },
  fuse(k) { tone(500 + 500 * k, 0, .05, { v: .22, type: 'square' }); },
  go() { chord([784, 988, 1175], 0, .5, { v: .28, type: 'square' }); },
  bulb(i) { tone([330, 440, 554, 659][i], 0, .42, { v: .45 }); tone([330, 440, 554, 659][i] * 2, 0, .3, { v: .12, type: 'sine' }); },
  ready() { [784, 1047, 1319].forEach((f, i) => tone(f, i * .08, .35, { v: .24 })); },
  up() { tone(660, 0, .1, { to: 880, v: .16, type: 'sine' }); },
  fanfare() {
    [[392, 0, .16], [523, .17, .16], [659, .34, .16], [784, .51, .34], [659, .87, .16], [784, 1.04, 1.1]].forEach(([f, t, d]) => { tone(f, t, d + .12, { type: 'sawtooth', v: .17 }); tone(f / 2, t, d + .12, { type: 'triangle', v: .28 }); });
    chord([523, 659, 1047], 1.04, 1.4, { type: 'triangle', v: .18 }); noise(1.04, 1.2, { f: 6000, v: .14, type: 'highpass' });
  },
  bell(v = .5) { [[1, 1], [2.01, .5], [2.76, .35], [5.4, .12]].forEach(([k, a]) => tone(196 * k, 0, 2.6 / Math.sqrt(k), { type: 'sine', v: v * a })); },
  rocket() { noise(0, .7, { f: 700, to: 3000, v: .07, type: 'bandpass' }); noise(.72, .7, { f: 1400, to: 90, v: .4 }); },
};

// ——— музыка вопросов ———
const el = new Audio(); el.preload = 'auto'; el.loop = true;
let cur = null; // {qid, yt, ok, failed, paused, spent, since}
let report = () => {}, fadeT = 0, watchT = 0;
let yt = null, ytReady = null, ytList = null;

const LIMIT = 6000;
export const onMedia = (fn) => { report = fn; };
const mark = () => document.body.classList.toggle('sounding', !!cur && cur.ok && !cur.paused);

export function loadYT() {
  if (ytReady) return ytReady;
  ytReady = new Promise((res, rej) => {
    const fail = () => { ytReady = null; rej(new Error('yt api')); };
    const to = setTimeout(fail, 12000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(to); res(window.YT); };
    if (window.YT?.Player) return window.onYouTubeIframeAPIReady();
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(to); s.remove(); fail(); };
    document.head.append(s);
  });
  ytReady.catch(() => {});
  return ytReady;
}
const vars = { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, origin: location.origin };

let playerP = null;
function player() {
  return playerP ||= loadYT().then((YT) => new Promise((res) => {
    const p = new YT.Player('ytplayer', { width: 640, height: 360, playerVars: vars, events: {
      onReady: () => { yt = p; if (muted) p.mute(); res(p); },
      onStateChange: (e) => {
        if (!cur?.yt) { if (e.data === 1) p.stopVideo(); return; }
        if (e.data === 1) { if (cur.paused) p.pauseVideo(); else ok(); }
      },
      onError: () => { if (cur?.yt) bad(); },
    } });
  })).catch((e) => { playerP = null; throw e; });
}

function ok() { if (cur && !cur.ok && !cur.failed) { cur.ok = true; clearTimeout(watchT); report('mediaok', cur.qid); } mark(); }
function bad() { if (cur && !cur.failed) { cur.failed = true; clearTimeout(watchT); report('mediaerr', cur.qid); } }
function watch() { clearTimeout(watchT); if (cur && !cur.ok) { cur.since = Date.now(); watchT = setTimeout(bad, Math.max(300, LIMIT - cur.spent)); } }

el.addEventListener('playing', () => { if (cur && !cur.yt) ok(); });
el.addEventListener('error', () => { if (cur && !cur.yt && el.getAttribute('src')) bad(); });

export function play(qid, m, paused) {
  if (cur?.qid === qid) { pause(paused); return; }
  stop(0);
  cur = { qid, yt: m.yt || null, ok: false, failed: false, paused: !!paused, spent: 0, since: 0 };
  const c = cur;
  if (m.audio) {
    clearInterval(fadeT); el.muted = muted; el.volume = 1; el.src = m.audio;
    if (m.start) el.currentTime = m.start;
    if (!paused) el.play().catch((e) => { if (cur === c && e.name !== 'AbortError') bad(); });
  } else if (m.yt) {
    player().then((p) => {
      if (cur !== c) return;
      p.setVolume(100);
      const v = { videoId: m.yt, startSeconds: m.start || 0 };
      if (c.paused) { c.cued = true; p.cueVideoById(v); } else p.loadVideoById(v);
    }).catch(() => { if (cur === c) bad(); });
  } else return bad();
  if (!paused) watch();
}
export function pause(on) {
  if (!cur || cur.paused === !!on) return;
  cur.paused = !!on;
  if (on) {
    clearTimeout(watchT); if (cur.since) cur.spent += Date.now() - cur.since;
    if (cur.yt) yt?.pauseVideo?.(); else el.pause();
  } else {
    if (cur.yt) yt?.playVideo?.(); else el.play().catch((e) => { if (e.name !== 'AbortError') bad(); });
    watch();
  }
  mark();
}
export function stop(fade = 500) {
  clearTimeout(watchT); clearInterval(fadeT);
  const c = cur; cur = null; mark();
  if (!c) return;
  if (c.yt) { try { yt?.stopVideo(); } catch {} return; }
  if (!fade) { el.pause(); el.removeAttribute('src'); return; }
  const v0 = el.volume, t0 = Date.now();
  fadeT = setInterval(() => { const k = (Date.now() - t0) / fade; if (k >= 1) { clearInterval(fadeT); el.pause(); } else el.volume = v0 * (1 - k); }, 30);
}
export function setMuted(m) {
  muted = m; el.muted = m; bg.muted = m;
  try { m ? yt?.mute() : yt?.unMute(); } catch {}
  if (out) out.gain.value = m ? 0 : .5;
}

// ——— фон в лобби ———
const bg = new Audio(); bg.preload = 'auto';
const BG_VOL = .38;
let bgOn = false, bgWant = false, bgFade = 0, bgBad = 0, bgList = [];
try { bgOn = localStorage.getItem('mo-lobby-music') !== 'off'; } catch { bgOn = true; }
export const lobbyOn = () => bgOn;
function bgNext() {
  if (!bgList.length) bgList = [...LOBBY].sort(() => Math.random() - .5);
  bg.src = bgList.pop(); bg.volume = bgWant && bgOn ? BG_VOL : 0;
  bg.play().catch(() => {});
}
function bgTo(v, ms) {
  clearInterval(bgFade);
  const a = bg.volume, t0 = Date.now();
  bgFade = setInterval(() => { const k = Math.min(1, (Date.now() - t0) / ms); bg.volume = a + (v - a) * k; if (k === 1) { clearInterval(bgFade); if (!v) bg.pause(); } }, 40);
}
bg.addEventListener('playing', () => { bgBad = 0; });
bg.addEventListener('ended', () => { if (bgWant && bgOn) bgNext(); });
bg.addEventListener('error', () => { if (bgWant && bgOn && ++bgBad < 6) setTimeout(() => { if (bgWant && bgOn) bgNext(); }, 800); });
/** want — сейчас на экране лобби. Вызывается на каждый state, повторный вызов ничего не меняет */
export function lobby(want) {
  if (want === bgWant) return;
  bgWant = want;
  if (want && bgOn) { if (!bg.src) bgNext(); else { bg.volume = 0; bg.play().catch(() => {}); } bgTo(BG_VOL, 1500); } else if (bg.src) bgTo(0, 900);
}
export function toggleLobby() {
  const w = bgWant; lobby(false); bgOn = !bgOn;
  try { localStorage.setItem('mo-lobby-music', bgOn ? 'on' : 'off'); } catch {}
  lobby(w);
  return bgOn;
}
