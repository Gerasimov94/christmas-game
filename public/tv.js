import { esc, ball, SHAPES, ANSWER_COLORS, ANSWER_INK, connect } from '/shared.js';
import * as art from '/tv-art.js';
import * as snd from '/tv-sound.js';
const { sfx } = snd;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'), hud = $('#hud'), chip = $('#chip'), timerEl = $('#timer'), roster = $('#roster'), foot = $('#foot'), bg = $('#bg');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const params = new URLSearchParams(location.search);

let S = null, net = null, started = false, base = location.origin, lost = false;

// ——— мелочи ———
const plural = (n, a, b, c) => { const m = Math.abs(n) % 100, d = m % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d > 1 && d < 5 ? b : c; };
const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');
const GHOST = { id: '', name: 'Кто-то', emoji: '👻', hue: 15, on: true, score: 0, delta: 0 };
const P = (id) => S.players.find((p) => p.id === id) || GHOST;
const byScore = (a, b) => b.score - a.score;
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? esc(u) : '');
const imgUrl = (v) => { v = String(v || ''); return esc(/^(\/|data:image\/|https:)/.test(v) ? v : `/img/${encodeURIComponent(v)}`); };
const sec = (ms) => (ms / 1000).toFixed(2).replace('.', ',');

// Стопка шаров, которая всегда влезает в width (в rem)
function pile(ids, size, width) {
  const n = ids.length; if (!n) return '';
  const step = n > 1 ? Math.min(size * 1.08, (width - size) / (n - 1)) : size;
  return `<span class="pile" style="--gap:${(step - size).toFixed(2)}rem">${ids.map((id, i) => `<span style="--i:${i}">${ball(P(id), `${size}rem`)}</span>`).join('')}</span>`;
}
// Подбор кегля: data-fit="max min" в rem, коробка ограничена в CSS
function fit(root = app) {
  for (const e of $$('[data-fit]', root)) {
    const [max, min] = e.dataset.fit.split(' ').map(Number);
    let z = max; e.style.fontSize = `${z}rem`;
    while (z > min && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)) { z -= .15; e.style.fontSize = `${z}rem`; }
  }
}
document.fonts?.ready.then(() => fit());
document.fonts?.addEventListener?.('loadingdone', () => fit());

// Таймеры текущего экрана: гасятся при смене
let jobs = [];
const later = (ms, fn) => { jobs.push(setTimeout(fn, ms)); };
const every = (ms, fn) => { jobs.push(setInterval(fn, ms)); };
const clearJobs = () => { jobs.forEach((j) => { clearTimeout(j); clearInterval(j); }); jobs = []; };

// ——— таймер-мандарин ———
const clock = { end: 0, left: null, total: null, frozen: false, last: -1 };
const SEG = 10;
timerEl.innerHTML = `<svg viewBox="-54 -54 108 108"><circle r="52" fill="#D85A06"/><circle r="48" fill="#FFF3DC"/>${Array.from({ length: SEG }, (_, i) => { const a = (i / SEG) * 2 * Math.PI - Math.PI / 2 + .05, b = ((i + 1) / SEG) * 2 * Math.PI - Math.PI / 2 - .05, r = 44; return `<path class="seg" stroke-linejoin="round" stroke-width="3" d="M${(8 * Math.cos((a + b) / 2)).toFixed(1)} ${(8 * Math.sin((a + b) / 2)).toFixed(1)}L${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}A${r} ${r} 0 0 1 ${(r * Math.cos(b)).toFixed(1)} ${(r * Math.sin(b)).toFixed(1)}z"/>`; }).join('')}<circle r="25" fill="#1C1410"/><text id="tnum" y="11" text-anchor="middle">0</text></svg>`;
const segs = $$('.seg', timerEl), tnum = $('#tnum');
function setClock(s) {
  clock.left = s.left; clock.total = s.total; clock.frozen = !!s.paused; clock.end = performance.now() + (s.left ?? 0);
}
const leftNow = () => (clock.left == null ? null : clock.frozen ? clock.left : Math.max(0, clock.end - performance.now()));
const timed = () => S?.phase === 'play' && S.q && S.q.stage !== 'reveal' && S.q.kind !== 'potato' && S.q.kind !== 'reaction' && S.q.kind !== 'stopwatch';
function drawClock() {
  if (!S) return;
  const l = leftNow(), show = timed() && l != null && (S.q.go !== false);
  timerEl.hidden = !show;
  if (S.phase === 'intro') { const b = $('.i-bar i'); if (b && clock.total) b.style.transform = `scaleX(${(l ?? 0) / clock.total})`; }
  if (!show) return;
  const n = Math.ceil(l / 1000), k = clock.total ? l / clock.total : 0;
  tnum.textContent = n;
  segs.forEach((e, i) => e.classList.toggle('out', i / SEG >= k));
  timerEl.classList.toggle('hot', n <= 5);
  if (n !== clock.last) { if (!clock.frozen && n <= 5 && n > 0) sfx.tick(n); clock.last = n; }
}
setInterval(drawClock, 100);

// ——— общие куски ———
const eq = `<div class="eq" aria-hidden="true">${'<i></i>'.repeat(14)}</div>`;
const waitDots = '<span class="dots"><i></i><i></i><i></i></span>';

function rankList(ranks, show, extra, stack) {
  const two = ranks.length > 8;
  return `<ol class="ranks${two ? ' two' : ''}${stack ? ' stk' : ''}" style="--rows:${two ? Math.ceil(ranks.length / 2) : ranks.length}">${ranks.map((r, i) => {
    const p = P(r.id), place = 1 + ranks.findIndex((x) => x.pts === r.pts);
    return `<li class="${place === 1 && r.pts ? 'top' : ''}${r.pts ? '' : ' zero'}" style="--d:${(ranks.length - 1 - i) * .06}s">${extra ? extra(r) : ''}<em>${r.pts ? place : '·'}</em>${ball(p, '3.1rem')}<b>${esc(p.name)}</b><span class="rv"><span class="val">${show(r)}</span><u>${r.pts ? `+${fmt(r.pts)}` : '0'}</u></span></li>`;
  }).join('')}</ol>`;
}
const winnersOf = (list) => { const m = Math.max(0, ...list.map((e) => e.votes?.length || 0)); return m ? list.filter((e) => e.votes.length === m) : []; };
const tally = (votes) => { const m = new Map(); for (const [pid, v] of Object.entries(votes || {})) { if (v == null) continue; if (!m.has(v)) m.set(v, []); m.get(v).push(pid); } return [...m].sort((a, b) => b[1].length - a[1].length); };
addEventListener('error', (e) => { if (e.target.matches?.('.cover img')) e.target.remove(); }, true); // битая обложка → остаётся пластинка
const cover = (r) => `<div class="cover">${safeUrl(r.cover) ? `<img src="${safeUrl(r.cover)}" alt="">` : ''}<span class="cover-ph">${art.vinyl()}</span></div>`;
// На reveal клип выезжает из-под фона ровно в вырез .hole; до этого плеер целиком закрыт фоном
function showYT() {
  later(750, () => { const h = $('.hole'), b = $('#ytbox'); if (!h) return; const r = h.getBoundingClientRect(); b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`; document.body.classList.add('ytshow'); });
}
const isYT = (q) => !!q.media?.yt;

// ——— экраны ———
// у каждого: html(s,q) один раз на ключ, update(s,q,old) на каждый state; live = не пересоздавать на reveal
const V = {};

const TREE_POS = [[50, 23], [31, 47], [69, 47], [50, 58.5], [38, 35], [62, 35], [14, 70], [86, 70], [37.5, 81.5], [62.5, 81.5], [24, 58.5], [76, 58.5], [38, 70], [62, 70], [12.5, 81.5], [87.5, 81.5]];
V.lobby = {
  key: () => 'lobby',
  html: () => `<section class="lobby">
    <div class="l-join">
      <h1>Мандариновый<br>огонёк</h1>
      <div class="ticket">
        <div class="qr"><img id="qr" alt="QR-код для входа"></div>
        <p class="t-hint">Наведи камеру телефона</p>
        <p class="t-url" id="turl"></p>
        <div class="t-codes"><div><small>Комната</small><b id="tcode"></b></div><div><small>Пароль</small><b id="tpin"></b></div></div>
      </div>
    </div>
    <div class="l-tree"><div class="tree">${art.tree}</div><div class="tree-star">${art.treeStar}</div><div id="balls"></div><p id="lstat"></p></div>
    <button id="mus" class="mus"></button><div class="l-side"><div id="ny" class="ny"></div><div class="prog card"><h2>В программе</h2><ol id="prog"></ol><p id="plen"></p></div></div>
  </section>`,
  mount() { paintQR(); const b = $('#mus'), t = () => { b.textContent = snd.lobbyOn() ? '♫ Музыка играет' : '♫ Музыка выключена'; b.classList.toggle('off', !snd.lobbyOn()); }; t(); b.onclick = () => { snd.toggleLobby(); t(); b.blur(); }; },
  update(s) {
    $('#tcode').textContent = s.code; $('#tpin').textContent = s.pin ?? '';
    const box = $('#balls'), have = new Map($$('.hang', box).map((e) => [e.dataset.id, e]));
    const used = new Set([...have.values()].map((e) => +e.dataset.slot));
    for (const [id, e] of have) if (!s.players.some((p) => p.id === id)) { used.delete(+e.dataset.slot); e.remove(); }
    for (const p of s.players) {
      let e = have.get(p.id);
      if (!e) {
        let slot = 0; while (used.has(slot)) slot++; used.add(slot);
        const [x, y] = TREE_POS[slot % 16];
        e = document.createElement('button'); e.className = 'hang'; e.dataset.id = p.id; e.dataset.slot = slot;
        e.style.cssText = `left:${x}%;top:${y}%;--sw:${(slot % 5) * -.7}s`;
        box.append(e);
      }
      const h = `${ball(p, '4.3rem')}${p.host ? `<i class="h-crown">${art.crown}</i>` : ''}${p.ready ? '<i class="h-ok"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.6 4.6L19 7.5" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg></i>' : ''}<b>${esc(p.name)}</b>`;
      e.classList.toggle('ready', !!p.ready);
      if (e._h !== h) { e.innerHTML = h; e._h = h; }
    }
    const n = s.players.length, on = s.players.filter((p) => p.on), idle = on.filter((p) => !p.ready), rd = on.length - idle.length;
    $('#lstat').innerHTML = !n ? 'Первый, кто войдёт, станет ведущим' : `${rd && n > 1 ? '' : `На ёлке ${n} из 16. `}${n < 2 ? 'Ждём ещё хотя бы одного' : rd && idle.length ? `Готовы ${rd} из ${on.length}, ждём: <b>${idle.slice(0, 2).map((p) => esc(p.name)).join(', ')}${idle.length > 2 ? ` и ещё ${idle.length - 2}` : ''}</b>` : rd ? `Все готовы! Жми «Начать», <b>${esc((s.players.find((p) => p.host) || GHOST).name)}</b>` : `Начинает ведущий: <b>${esc((s.players.find((p) => p.host) || GHOST).name)}</b>`}`;
    const prog = s.config.rounds.map((id) => s.catalog.find((c) => c.id === id)).filter(Boolean);
    const ph = prog.map((c) => `<li><i>${art.emblem(c.id)}</i><span>${esc(c.title)}</span></li>`).join('');
    const pe = $('#prog'); if (pe._h !== ph) { pe.innerHTML = ph; pe._h = ph; pe.style.setProperty('--n', Math.max(9, prog.length)); }
    $('#plen').textContent = `${prog.length} ${plural(prog.length, 'раунд', 'раунда', 'раундов')}, ${s.config.length === 'full' ? 'полная версия' : 'короткая версия'}`;
  },
};

V.intro = {
  key: (s) => `intro${s.round?.index}${s.round?.id}`,
  html: (s) => `<section class="intro">
    <div class="i-em"><div class="i-saw"></div><div class="i-disc">${art.emblem(s.round.id)}</div></div>
    <div class="i-tx"><p class="i-n">Раунд ${s.round.index} из ${s.round.count}</p><h1 data-fit="8 4">${esc(s.round.title)}</h1><p class="i-how">${esc(s.round.how)}</p><div class="i-bar"><i></i></div></div>
  </section>`,
  mount() { sfx.fanfare(); },
};

function optionsHtml(q) {
  return q.options.map((o, i) => `<div class="opt" data-i="${i}" style="--oc:${ANSWER_COLORS[i]};--oi:${ANSWER_INK[i]};--i:${i}"><i class="ic">${SHAPES[i]}</i><span class="otx" data-fit="2.7 1.5">${esc(o)}</span><div class="ovotes"></div></div>`).join('');
}
function revealOptions(q, after) {
  const r = q.reveal, box = $('.opts');
  box.classList.add('think'); sfx.drum(1.2);
  later(1250, () => {
    box.classList.remove('think'); box.classList.add('shown'); sfx.reveal();
    $$('.opt', box).forEach((e, i) => e.classList.add(i === r.correct ? 'right' : 'wrong'));
    after?.();
  });
  later(1750, () => {
    const g = new Map(tally(r.votes));
    $$('.opt', box).forEach((e, i) => { $('.ovotes', e).innerHTML = pile(g.get(i) || [], 2.9, box.classList.contains('col') ? 42 : 36); });
    sfx.up();
  });
}
const revealOnce = (q, fn) => { const v = $('.view'); if (q.stage === 'reveal' && !v._rev) { v._rev = true; v.classList.add('rev'); fn(q.reveal || {}); } };

const songChoice = {
  live: true,
  html: (s, q) => {
    const set = s.round?.id === 'ytmusic';
    return `<section class="view song ${set ? 'is-tv' : 'is-disc'}">
      <div class="player">${set ? `<div class="set">${art.tvset}<div class="screen">${eq}<b>?</b></div></div>` : `<div class="disc">${art.vinyl()}</div><div class="arm">${art.tonearm}</div>`}
        <div class="sleeve"></div></div>
      <div class="s-right"><h2 data-fit="2.6 2">${esc(q.text)}</h2><div class="opts col">${optionsHtml(q)}</div></div></section>`;
  },
  update(s, q) {
    revealOnce(q, (r) => {
      const yt = isYT(q);
      revealOptions(q, () => {
        const tv = !!$('.screen'); if (yt && tv) $('.screen').classList.add('hole');
        $('.sleeve').innerHTML = `${tv ? '' : yt ? '<div class="cover hole"></div>' : cover(r)}<p class="s-title" data-fit="2.5 1.5">${esc(r.title)}</p><p class="s-artist">${esc(r.artist)}</p>`;
        $('.view').classList.add('told'); fit($('.sleeve'));
        if (yt) showYT();
      });
    });
  },
};
const quizChoice = {
  live: true,
  html: (s, q) => `<section class="view quiz"><div class="qcard card"><h2 data-fit="4.4 2.2">${esc(q.text)}</h2><p class="qnote" data-fit="2 1.5"></p></div><div class="opts grid">${optionsHtml(q)}</div></section>`,
  update(s, q) {
    revealOnce(q, (r) => revealOptions(q, () => { if (r.note) { $('.qnote').textContent = r.note; $('.qcard').classList.add('noted'); $('.qcard h2').dataset.fit = '3 1.5'; fit($('.qcard')); } }));
  },
};
V.choice = { live: true, html: (s, q) => (s.round?.id === 'music' || s.round?.id === 'ytmusic' || q.media ? songChoice : quizChoice).html(s, q), update: (s, q, o) => ($('.view.song') ? songChoice : quizChoice).update(s, q, o) };

const splitFact = (t) => { const m = /^([\s\S]*?):\s*«([\s\S]*)»\s*$/.exec(t || ''); return m ? [m[1], m[2]] : ['', t || '']; };
V.who = {
  html(s, q) {
    const song = s.round?.id === 'mytrack' || !!q.media;
    if (q.stage !== 'reveal') {
      if (song) return `<section class="view mine"><h2>${esc(q.text)}</h2><div class="tape">${art.cassette}<b>Песня вечера. Сторона А</b></div>${eq}<p class="hint">Слушай и выбирай хозяина на телефоне</p></section>`;
      const [a, b] = splitFact(q.text);
      return `<section class="view who"><div class="lamp"><i></i><div class="mystery">?</div></div><div class="sheet"><p class="sh-q">${esc(a)}</p><p class="sh-a" data-fit="5.4 2.4">${esc(b)}</p></div></section>`;
    }
    const r = q.reveal || {}, [a, b] = splitFact(q.text);
    const groups = tally(r.votes); // верная строка первой
    groups.sort((x, y) => (y[0] === r.correct) - (x[0] === r.correct) || y[1].length - x[1].length);
    if (!groups.some((g) => g[0] === r.correct)) groups.unshift([r.correct, []]);
    const two = groups.length > 8;
    return `<section class="view told-who${song ? ' song' : ''}">
      <div class="author"><div class="a-ball" id="aball">${ball(P(r.correct), '17rem')}</div><h2 id="aname" data-fit="4.6 1.8">?</h2>
      ${song ? `<div class="a-song">${isYT(q) ? '<div class="cover hole"></div>' : cover(r)}<div><b>${esc(r.title)}</b><span>${esc(r.artist)}</span></div></div>` : `<p class="a-fact" data-fit="2.1 1.5">${esc(a)}: «${esc(b)}»</p>`}</div>
      <div class="guess"><h3>Кто на кого подумал</h3><ul class="${two ? 'two' : ''}">${groups.slice(0, 16).map(([id, who], i) => `<li class="${id === r.correct ? 'yes' : ''}" style="--i:${i}">${ball(P(id), '3.1rem')}<b>${esc(P(id).name)}</b>${who.length ? pile(who, 2.6, two ? 7 : 21) : '<s>никто</s>'}</li>`).join('')}</ul></div></section>`;
  },
  mount(s, q) {
    if (q.stage !== 'reveal') return;
    const r = q.reveal || {}, pool = s.players.length ? s.players : [GHOST], el = $('#aball'), v = $('.view');
    v.classList.add('think'); sfx.drum(1.5);
    let i = Math.floor(Math.random() * pool.length);
    const spin = () => { i = (i + 1) % pool.length; el.innerHTML = ball(pool[i], '17rem'); };
    spin(); [110, 220, 330, 450, 580, 730, 900, 1100, 1330].forEach((t) => later(t, spin));
    later(1600, () => { const p = P(r.correct); el.innerHTML = ball(p, '17rem'); $('#aname').textContent = p.name; v.classList.remove('think'); v.classList.add('shown'); fit(v); sfx.reveal(); if (isYT(q)) showYT(); });
  },
};

V.likely = {
  html(s, q) {
    const t = String(q.text || ''), m = /^(Кто из нас)\s+([\s\S]*)$/i.exec(t);
    if (q.stage !== 'reveal') return `<section class="view likely"><div class="l-crown">${art.crown}</div><p class="l-lead">${m ? 'Кто из нас' : ''}</p><h2 data-fit="5.4 3">${esc(m ? m[2] : t)}</h2><p class="hint">Очки получат те, кто угадает большинство</p></section>`;
    const r = q.reveal || {}, g = tally(r.votes), max = g[0]?.[1].length || 0;
    return `<section class="view likely-r think"><h2 data-fit="3 2">${esc(t)}</h2>${g.length ? `<div class="towers" style="--n:${g.length}">${g.map(([id, who], i) => {
      const lead = r.leaders ? r.leaders.includes(id) : who.length === max, cols = max > 10 ? 3 : max > 4 ? 2 : 1, rows = Math.ceil(max / cols), z = Math.min(cols === 3 ? 2.8 : g.length > 8 ? 3 : 4.1, 19 / rows);
      return `<div class="tw${lead ? ' lead' : ''}" style="--i:${i};--z:${z}rem;--cols:${cols}"><i class="tw-crown">${art.crown}</i>${ball(P(id), g.length > 10 ? '4.2rem' : '5.2rem')}<b>${esc(P(id).name)}</b><div class="stack">${who.map((w, k) => `<span style="--k:${k}">${ball(P(w), `${(z * .9).toFixed(2)}rem`)}</span>`).join('')}</div><em>${who.length}</em></div>`;
    }).join('')}</div>` : '<p class="none">Все промолчали. Подозрительно.</p>'}</section>`;
  },
  mount(s, q) { if (q.stage === 'reveal') { sfx.drum(1.2); later(1300, () => { $('.view').classList.remove('think'); $('.view').classList.add('shown'); sfx.reveal(); }); } },
};

V.stopwatch = {
  html(s, q) {
    const t = q.target / 1000;
    if (q.stage !== 'reveal') return `<section class="view watch"><div class="dial">${art.dial}<i class="hand crazy"></i><i class="cap"></i></div><div class="w-tx"><p>Останови ровно на</p><b>${esc(t)}</b><p>${plural(t, 'секунде', 'секундах', 'секундах')}</p><p class="hint">Считай про себя. Стрелке не верь, она выпила.</p></div></section>`;
    const list = (q.reveal?.ranks || []), lv = [];
    const dots = [...list].filter((r) => Number.isFinite(r.v)).map((r) => ({ r, a: Math.max(-165, Math.min(165, (r.v - q.target) / 3000 * 165)) })).sort((x, y) => x.a - y.a).map((d) => {
      let k = 0; while (lv[k] != null && d.a - lv[k] < 15 + k * 5) k++; k = Math.min(k, 3); lv[k] = d.a; return `<span class="dot" style="--a:${d.a.toFixed(1)}deg;--r:${-13.6 + k * 3.1}rem">${ball(P(d.r.id), '2.9rem')}</span>`;
    }).join('');
    return `<section class="view watch-r"><div class="dial">${art.dial}<i class="mark"></i><div class="d-mid"><b>${esc(t)}</b><small>сек</small></div>${dots}</div>${rankList(list, (r) => (Number.isFinite(r.v) ? `${sec(r.v)} с` : 'не нажал'), null, true)}</section>`;
  },
  mount(s, q) { if (q.stage === 'reveal') { sfx.drum(.9); later(900, sfx.reveal); } },
};

const gridFor = (n) => (n <= 3 ? n : n === 4 ? 4 : n <= 6 ? 3 : n <= 8 ? 4 : n <= 10 ? 5 : n <= 12 ? 6 : n <= 14 ? 7 : 8);
V.draw = {
  html(s, q) {
    if (q.stage === 'ask') return `<section class="view easel"><div class="canvas"><small>Рисуем</small><h2 data-fit="6.4 3">${esc(q.text)}</h2></div><div class="pencils">${[0, 1, 2, 3].map((i) => `<i style="--c:${ANSWER_COLORS[i]};--i:${i}"></i>`).join('')}</div></section>`;
    if (q.stage === 'vote') {
      const n = q.entries?.length || 0, c = gridFor(n), rows = Math.ceil(n / c) || 1, z = Math.min((92 - c * 1.6) / c, (33 - rows * 3.4) / rows);
      return `<section class="view expo"><h2 data-fit="3 1.8">${esc(q.text)}</h2><div class="frames" style="--c:${c};--z:${z.toFixed(2)}rem">${(q.entries || []).map((e, i) => `<figure style="--i:${i}"><img src="${imgUrl(e.img)}" alt=""></figure>`).join('')}</div></section>`;
    }
    const list = q.reveal?.entries || [], win = winnersOf(list).slice(0, 2), rest = list.filter((e) => !win.includes(e));
    const n = rest.length, c = n <= 2 ? Math.max(1, n) : n <= 6 ? 3 : n <= 8 ? 4 : 5, rows = Math.ceil(n / c) || 1, w = win.length > 1 ? 42 : 56, z = Math.min((w - c * 1.8) / c, (44 - rows * 4.4) / rows);
    const by = (e) => `<figcaption>${ball(P(e.by), '2.2rem')}<b>${esc(P(e.by).name)}</b>${e.votes?.length ? `<u>${e.votes.length}</u>` : ''}</figcaption>`;
    if (!list.length) return '<section class="view"><p class="none">Никто ничего не нарисовал. Минимализм.</p></section>';
    return `<section class="view expo-r think"><div class="best n${win.length}">${win.map((e) => `<figure><i class="b-crown">${art.crown}</i><img src="${imgUrl(e.img)}" alt=""><figcaption>${ball(P(e.by), '3.6rem')}<b>${esc(P(e.by).name)}</b></figcaption><div class="b-v">${pile(e.votes, 2.5, 22)}</div></figure>`).join('')}</div>
      <div class="frames" style="--c:${c};--z:${z.toFixed(2)}rem">${rest.map((e, i) => `<figure style="--i:${i}"><img src="${imgUrl(e.img)}" alt="">${by(e)}</figure>`).join('')}</div></section>`;
  },
  mount(s, q) { if (q.stage === 'reveal' && $('.think')) voteReveal(); },
};
function voteReveal() { sfx.drum(1.4); later(1500, () => { $('.view').classList.remove('think'); $('.view').classList.add('shown'); sfx.reveal(); }); }

V.quip = {
  html(s, q) {
    if (q.stage === 'ask') return `<section class="view excuse"><div class="note-sheet"><small>Объяснительная</small><h2 data-fit="5 2.6">${esc(q.text)}</h2><div class="scrib"><i></i><i></i><i></i></div></div><p class="hint">Пиши на телефоне. Смешное важнее правды.</p></section>`;
    if (q.stage === 'vote') {
      const n = q.entries?.length || 0, c = n <= 3 ? 1 : n <= 8 ? 2 : n <= 12 ? 3 : 4, rows = Math.ceil(n / c) || 1;
      return `<section class="view talk"><h2 data-fit="3 1.9">${esc(q.text)}</h2><div class="bubs" style="--c:${c};--r:${rows}">${(q.entries || []).map((e, i) => `<div class="bub" style="--i:${i}"><p data-fit="${n <= 4 ? 3.4 : n <= 8 ? 2.6 : 1.9} 1.2">${esc(e.text)}</p></div>`).join('')}</div></section>`;
    }
    const list = q.reveal?.entries || [], win = winnersOf(list).slice(0, 2), rest = list.filter((e) => !win.includes(e));
    if (!list.length) return '<section class="view"><p class="none">Отмазок нет. Все во всём сознались.</p></section>';
    return `<section class="view talk-r think"><h2 data-fit="2.3 1.7">${esc(q.text)}</h2><div class="tops n${win.length}">${win.map((e) => `<div class="top-b"><div class="bub"><i class="b-crown">${art.crown}</i><p data-fit="3.8 1.7">${esc(e.text)}</p></div><div class="t-by">${ball(P(e.by), '3.6rem')}<b>${esc(P(e.by).name)}</b>${pile(e.votes, 2.6, win.length > 1 ? 18 : 40)}</div></div>`).join('')}</div>
      <ul class="others" style="--c:${rest.length > 7 ? 2 : 1};--r:${Math.max(5, Math.ceil(rest.length / (rest.length > 7 ? 2 : 1)))}">${rest.map((e, i) => `<li style="--i:${i}">${ball(P(e.by), '2.3rem')}<p>${esc(e.text)}</p><u>${e.votes?.length || 0}</u></li>`).join('')}</ul></section>`;
  },
  mount(s, q) { if (q.stage === 'reveal' && $('.think')) voteReveal(); },
};

// ——— битва: канат едет от тиков, DOM живёт весь вопрос ———
const teamOf = (q, k) => Object.keys(q.teams || {}).filter((id) => q.teams[id] === k);
V.tug = {
  live: true,
  html(s, q) {
    const side = (k) => teamOf(q, k).map((id, i) => `<span class="pull" style="--x:${8.4 + Math.floor(i / 2) * 5.1 + (i % 2) * 1.4}rem;--y:${i % 2 ? 1.2 : -4.6}rem;--i:${i}">${ball(P(id), '4.6rem')}</span>`).join('');
    const list = (k) => teamOf(q, k).map((id) => `<li data-id="${esc(id)}">${ball(P(id), '2.4rem')}<b>${esc(P(id).name)}</b></li>`).join('');
    return `<section class="view tug"><h2 class="g-title">Приготовились…</h2>
      <div class="field"><i class="flag f0"></i><i class="flag f1"></i><i class="mid"></i>
        <div class="rope" id="rope"><div class="cord"></div><div class="side s0">${side(0)}</div><div class="side s1">${side(1)}</div><div class="prize">${art.bigMandarin}</div></div></div>
      <div class="teams"><div class="team t0"><h3>Красные</h3><ul>${list(0)}</ul></div><div class="team t1"><h3>Синие</h3><ul>${list(1)}</ul></div></div></section>`;
  },
  update(s, q, old) {
    const v = $('.view'), t = $('.g-title');
    if (q.go && q.stage === 'ask' && !v._go) { v._go = true; v.classList.add('go'); t.textContent = 'Тапай! Тапай! Тапай!'; sfx.go(); }
    revealOnce(q, (r) => {
      v.classList.remove('go'); t.textContent = 'И победили…'; sfx.drum(1);
      later(1100, () => {
        t.textContent = r.win === 0 ? 'Мандарин у красных!' : r.win === 1 ? 'Мандарин у синих!' : 'Ничья. Мандарин пополам!';
        v.classList.add(r.win == null ? 'draw' : `w${r.win}`);
        $('#rope').style.setProperty('--pos', r.win === 0 ? -100 : r.win === 1 ? 100 : 0);
        for (const id of r.mvp || []) { const li = id && $$('.team li').find((e) => e.dataset.id === id); if (li) li.classList.add('mvp'); }
        sfx.fanfare(); if (r.win != null) confetti(90);
      });
    });
  },
  tick(m) { const r = $('#rope'); if (r && !$('.view')._rev) r.style.setProperty('--pos', Math.max(-100, Math.min(100, Number(m.pos) || 0))); },
};

// ——— горячий мандарин ———
// угол, при котором соседи по овалу стоят на равных расстояниях
const arc = (() => { const N = 720, L = [0]; const pt = (i) => { const a = i / N * 2 * Math.PI - Math.PI / 2; return [41 * Math.cos(a), 17.8 * Math.sin(a)]; }; for (let i = 1; i <= N; i++) { const [a, b] = pt(i - 1), [c, d] = pt(i); L.push(L[i - 1] + Math.hypot(c - a, d - b)); } return (k) => { const t = k * L[N]; let i = 0; while (L[i] < t) i++; return i / N * 2 * Math.PI - Math.PI / 2; }; })();
V.potato = {
  live: true,
  html(s, q) {
    const ids = q.subs?.length ? q.subs : s.players.filter((p) => p.on).map((p) => p.id), n = ids.length;
    return `<section class="view hot"><div class="h-mid"><h2>Приготовились…</h2></div>${ids.map((id, i) => {
      const a = arc(i / n), x = 50 + 41 * Math.cos(a), y = 29.2 + 17.8 * Math.sin(a);
      return `<div class="seat" data-id="${esc(id)}" data-x="${x}" data-y="${y}" style="left:${x.toFixed(2)}rem;top:${y.toFixed(2)}rem">${ball(P(id), n > 10 ? '4.8rem' : '5.8rem')}<b>${esc(P(id).name)}</b></div>`;
    }).join('')}<div class="bomb" id="bomb"><div>${art.bomb}</div></div></section>`;
  },
  update(s, q, old) {
    const v = $('.view'), b = $('#bomb'), mid = $('.h-mid h2');
    const seat = (id) => $$('.seat').find((e) => e.dataset.id === id);
    const h = seat(q.holder);
    if (h && v._holder !== q.holder) {
      if (v._holder && q.stage === 'ask') sfx.pass();
      v._holder = q.holder; $$('.seat').forEach((e) => e.classList.toggle('has', e === h));
      const x = +h.dataset.x, y = +h.dataset.y, dx = 50 - x, dy = 29.2 - y, d = Math.hypot(dx, dy) || 1, k = 7.4;
      b.style.left = `${x + dx / d * k}rem`; b.style.top = `${y + dy / d * k}rem`; b.classList.add('on');
    }
    if (q.go && q.stage === 'ask' && !v._go) {
      v._go = Date.now(); v.classList.add('go'); mid.textContent = 'Перебрасывай!'; sfx.go();
      const beat = () => { if (v._rev) return; const e = Math.min(1, (Date.now() - v._go) / 24000); if (!S.paused) { sfx.fuse(e); v.style.setProperty('--heat', e.toFixed(2)); } later(620 - 420 * e, beat); };
      beat();
    }
    revealOnce(q, (r) => {
      v.classList.remove('go'); const l = seat(r.loser);
      sfx.boom(); flash('#FFF3DC'); v.classList.add('boom'); mid.innerHTML = 'Бабах!';
      if (l) l.classList.add('burnt');
      later(1300, () => { v.classList.add('after'); $('.h-mid').innerHTML = `<div class="loser">${ball(P(r.loser), "10rem")}</div><h2 class="one" data-fit="4.4 1.8">${esc(P(r.loser).name)}</h2><p>весь в мандарине. Остальным +300</p>`; fit($('.h-mid')); });
    });
  },
};

// ——— гирлянда ———
V.simon = {
  html(s, q) {
    if (q.stage !== 'reveal') return `<section class="view lights"><h2 id="slab">Запоминай порядок</h2><svg class="wire" viewBox="0 0 1000 200" preserveAspectRatio="none"><path d="M0 20C250 150 750 150 1000 20" fill="none" stroke="#1C1410" stroke-width="9"/></svg><div class="bulbs">${ANSWER_COLORS.map((c, i) => `<div class="blb" style="--c:${c};--i:${i}">${art.bulb}<i>${SHAPES[i]}</i></div>`).join('')}</div><div class="s-dots">${'<i></i>'.repeat(q.len || q.seq?.length || 6)}</div></section>`;
    const seq = Array.isArray(q.reveal?.correct) ? q.reveal.correct : q.seq || [];
    const mini = (c, i, d) => `<i class="mb" style="--c:${ANSWER_COLORS[c] || '#555'};--i:${i}">${d || ''}</i>`;
    const steps = (v) => { if (Array.isArray(v)) { let k = 0; while (k < seq.length && v[k] === seq[k]) k++; return k; } return Number(v) || 0; };
    return `<section class="view lights-r"><div class="s-seq"><h2>Правильно было так</h2><div>${seq.map((c, i) => `<span class="mini" style="--c:${ANSWER_COLORS[c]};--i:${i}">${SHAPES[c]}</span>`).join('')}</div></div>${rankList(q.reveal?.ranks || [], (r) => { const k = steps(r.v); return `<span class="lamps">${seq.map((c, i) => mini(i < k ? c : -1, i)).join('')}</span>`; })}</section>`;
  },
  mount(s, q) { if (q.stage === 'reveal') { sfx.drum(.7); later(700, sfx.reveal); } },
  update(s, q) {
    const v = $('.view'); if (q.stage === 'reveal' || !q.go || v._go || !q.seq?.length) return;
    v._go = true; const lab = $('#slab'), dots = $$('.s-dots i'), bl = $$('.blb');
    let t = 300; const step = q.seq.length > 6 ? 620 : 700;
    q.seq.forEach((c, i) => { later(t, () => { bl[c].classList.add('on'); dots[i]?.classList.add('on'); sfx.bulb(c); }); later(t + step * .68, () => bl[c].classList.remove('on')); t += step; });
    later(t + 100, () => { lab.textContent = 'Повтори на телефоне!'; v.classList.add('repeat'); sfx.go(); });
  },
};

V.reaction = {
  html(s, q) {
    if (q.stage !== 'reveal') return `<section class="view react"><div class="r-big"><b>Ждём…</b><p>Нажмёшь раньше времени — получишь ноль</p></div></section>`;
    const list = q.reveal?.ranks || [], good = list.filter((r) => r.v > 0), max = Math.max(1, ...good.map((r) => r.v));
    return `<section class="view react-r"><h2>${good.length ? `Быстрее всех: ${esc(P(good[0].id).name)}` : 'Все поспешили. Дружно.'}</h2>${rankList(list, (r) => (r.v > 0 ? `${fmt(Math.round(r.v))} мс` : r.v === -1 ? 'фальстарт' : 'проспал'), (r) => `<i class="lane" style="--w:${r.v > 0 ? (r.v / max * 100).toFixed(1) : 0}%"></i>`)}</section>`;
  },
  mount(s, q) { if (q.stage === 'reveal') sfx.reveal(); },
  update(s, q) { const v = $('.view'); if (q.stage === 'ask' && q.go && !v._go) { v._go = true; v.classList.add('go'); document.body.classList.add('green'); $('.r-big b').textContent = 'Жми!'; $('.r-big p').textContent = 'Быстрее, быстрее!'; sfx.go(); } },
};

V.number = {
  html(s, q) {
    if (q.stage !== 'reveal') return `<section class="view guessn"><div class="n-q card"><h2 data-fit="5.4 2.6">${esc(q.text)}</h2></div><div class="n-reel"><i>?</i><i>?</i><i>?</i><i>?</i>${q.unit ? `<b>${esc(q.unit)}</b>` : ''}</div></section>`;
    const r = q.reveal || {}, big = fmt(r.correct);
    return `<section class="view guessn-r"><div class="n-left"><p class="n-t" data-fit="2.3 1.5">${esc(q.text)}</p><div class="n-tag"><small>Правильный ответ</small><b id="nval" style="font-size:${Math.min(8.5, 38 / Math.max(3, big.length)).toFixed(2)}rem">0</b><span>${esc(q.unit || '')}</span></div><p class="n-note" data-fit="1.9 1.4">${esc(r.note || '')}</p></div>${rankList(r.ranks || [], (x) => (x.v == null ? 'молчал' : esc(fmt(x.v))), null, true)}</section>`;
  },
  mount(s, q) {
    if (q.stage !== 'reveal') return;
    const to = Number(q.reveal?.correct) || 0, e = $('#nval'), t0 = performance.now(), whole = Number.isInteger(to); sfx.drum(1.2);
    const step = () => { const k = calm.matches ? 1 : Math.min(1, (performance.now() - t0) / 1300), v = to * (1 - (1 - k) ** 3); e.textContent = fmt(k < 1 ? (whole ? Math.round(v) : +v.toFixed(1)) : to); if (k >= 1) { $('.view')?.classList.add('shown'); sfx.reveal(); } else later(30, step); };
    step();
  },
};

// ——— таблица и финал ———
V.board = {
  key: (s) => `board${s.round?.index}`,
  html(s) {
    const n = s.players.length, two = n > 8, rows = two ? Math.ceil(n / 2) : n;
    return `<section class="board${two ? ' two' : ''}" style="--rows:${Math.max(rows, 5)}"><h1>Таблица</h1><div id="ny" class="ny"></div><p class="b-sub">${s.round ? `После раунда «${esc(s.round.title)}»` : ''}</p><div class="b-list"></div></section>`;
  },
  update(s, _q, old) {
    const box = $('.b-list'), v = $('.board'), two = s.players.length > 8, half = Math.ceil(s.players.length / 2);
    v.classList.toggle('two', two); v.style.setProperty('--rows', Math.max(two ? half : s.players.length, 5));
    const place = (order) => order.forEach((p, i) => { const e = $$('.row', box).find((x) => x.dataset.id === p.id); if (!e) return; e.style.setProperty('--cx', two && i >= half ? 1 : 0); e.style.setProperty('--ry', two && i >= half ? i - half : i); $('em', e).textContent = 1 + order.findIndex((q) => (v._final ? q.score === p.score : q.score - q.delta === p.score - p.delta)); });
    for (const e of $$('.row', box)) if (!s.players.some((p) => p.id === e.dataset.id)) e.remove();
    for (const p of s.players) {
      let e = $$('.row', box).find((x) => x.dataset.id === p.id);
      if (!e) { e = document.createElement('div'); e.className = 'row'; e.dataset.id = p.id; e.innerHTML = `<em></em><span class="rb"></span><b></b><i></i><u></u>`; $('u', e).textContent = fmt(v._final ? p.score : p.score - (p.delta || 0)); box.append(e); }
      const b = ball(p, '3.5rem'); if (e._b !== b) { $('.rb', e).innerHTML = b; e._b = b; }
      $('b', e).textContent = p.name; $('i', e).textContent = p.delta > 0 ? `+${fmt(p.delta)}` : '';
    }
    if (!v._mounted) {
      v._mounted = true; place([...s.players].sort((a, b) => (b.score - b.delta) - (a.score - a.delta)));
      later(900, () => {
        v.classList.add('count'); sfx.drum(.9); const t0 = performance.now();
        const run = () => { const k = calm.matches ? 1 : Math.min(1, (performance.now() - t0) / 900); for (const p of S.players) { const e = $$('.row', box).find((x) => x.dataset.id === p.id); if (e) $('u', e).textContent = fmt(k < 1 ? Math.round((p.score - p.delta + p.delta * k) / 10) * 10 : p.score); } if (k < 1) later(30, run); };
        run();
      });
      later(2000, () => { v._final = true; v.classList.add('moved'); place([...S.players].sort(byScore)); sfx.reveal(); });
    } else if (v._final) { for (const p of s.players) { const e = $$('.row', box).find((x) => x.dataset.id === p.id); $('u', e).textContent = fmt(p.score); } place([...s.players].sort(byScore)); }
  },
};
V.final = {
  key: (s) => `final${s.players.length}`,
  html(s) {
    const l = [...s.players].sort(byScore), rest = l.slice(3), step = (i) => (l[i] ? `<div class="pod p${i + 1}"><div class="pb">${i ? '' : `<i class="p-crown">${art.crown}</i>`}${ball(l[i], i ? '8.4rem' : '11rem')}</div><b>${esc(l[i].name)}</b><div class="block"><em>${i + 1}</em><u>${fmt(l[i].score)}</u></div></div>` : '');
    return `<section class="final${rest.length ? '' : ' solo'}"><div class="f-main"><h1>Главный мандарин вечера</h1><div class="podium">${step(1)}${step(0)}${step(2)}</div></div>${rest.length ? `<div class="f-side"><div id="ny" class="ny"></div><ol style="--n:${Math.max(rest.length, 7)}">${rest.map((p, i) => `<li><em>${i + 4}</em>${ball(p, '2.3rem')}<b>${esc(p.name)}</b><u>${fmt(p.score)}</u></li>`).join('')}</ol></div>` : '<div id="ny" class="ny"></div>'}</section>`;
  },
  mount(s) {
    const f = $('.final'), again = f && this._seen === s.code + s.round?.index; this._seen = s.code + s.round?.index;
    if (again) return f.classList.add('s3', 's2', 's1');
    sfx.drum(.8); later(900, () => { f.classList.add('s3'); sfx.reveal(); }); later(2600, () => { f.classList.add('s2'); sfx.reveal(); }); later(3500, () => sfx.drum(1.4));
    later(5000, () => { f.classList.add('s1'); sfx.fanfare(); confetti(220); later(1500, () => confetti(140)); });
  },
};

// ——— низ экрана: шары игроков ———
function drawRoster(s) {
  const q = s.q, hide = s.phase !== 'play' || !q || q.kind === 'tug' || q.kind === 'potato' || (q.stage === 'reveal' && !(q.kind === 'choice'));
  roster.hidden = hide; if (hide) return;
  const rev = q.stage === 'reveal', key = `${q.id}`;
  if (roster._q !== key) { roster._q = key; roster._told = false; }
  if (rev && !roster._told && !roster._t) { roster._t = setTimeout(() => { roster._t = 0; roster._told = true; if (S?.q?.id === q.id) drawRoster(S); }, 1900); }
  const have = new Map([...roster.children].map((e) => [e.dataset.id, e]));
  for (const [id, e] of have) if (!s.players.some((p) => p.id === id)) e.remove();
  let n = 0;
  for (const p of s.players) {
    let e = have.get(p.id);
    if (!e) { e = document.createElement('div'); e.className = 'rp'; e.dataset.id = p.id; e.innerHTML = '<span class="rb"></span><b></b>'; roster.append(e); }
    const b = ball(p, '3.7rem'); if (e._b !== b) { $('.rb', e).innerHTML = b; e._b = b; }
    const inn = !q.subs?.length || q.subs.includes(p.id), told = rev && roster._told;
    if (p.done && inn && !rev) n++;
    const cls = `rp${p.done && inn && !rev ? ' done' : ''}${inn ? '' : ' aside'}${told ? (p.delta > 0 ? ' plus' : ' nil') : ''}`;
    if (e.className !== cls) e.className = cls;
    const t = told ? (p.delta > 0 ? `+${fmt(p.delta)}` : '0') : p.name; const lb = $('b', e); if (lb.textContent !== t) lb.textContent = t;
  }
  if (roster._k === q.id + q.stage && n > roster._n) sfx.done();
  roster._k = q.id + q.stage; roster._n = n;
}

function drawHud(s) {
  const r = s.round, q = s.q; hud.hidden = s.phase !== 'play' || !r;
  if (!hud.hidden) { const h = `<i>${art.emblem(r.id)}</i><b>${esc(r.title)}</b>${q && q.of > 1 ? `<span>${q.n} из ${q.of}</span>` : ''}`; if (chip._h !== h) { chip.innerHTML = h; chip._h = h; } }
  foot.hidden = !(s.phase === 'board' || s.phase === 'final');
  if (!foot.hidden) { const h = `<span>${s.phase === 'final' ? 'Ведущий может запустить ещё одну игру' : 'Дальше запускает ведущий'}</span><span>Опоздал? Комната <b>${esc(s.code)}</b>, пароль <b>${esc(s.pin ?? '')}</b></span>`; if (foot._h !== h) { foot.innerHTML = h; foot._h = h; } }
}

// ——— рендер ———
let key = '', sceneId = '';
function pick(s) {
  if (s.phase !== 'play') return V[s.phase] || null;
  return s.q ? V[s.q.kind] : null;
}
function keyOf(s, v) { return v.key ? v.key(s) : `${s.q.id}:${v.live ? '' : s.q.stage}`; }
function setScene(id) {
  if (sceneId === id) return; sceneId = id;
  if (id === 'home') delete document.body.dataset.round; else document.body.dataset.round = id;
  bg.innerHTML = art.scene(id);
}
function render(old) {
  const s = S, v = pick(s); if (!v) return;
  drawHud(s); drawRoster(s); // раньше экрана: от них зависит его высота
  const k = keyOf(s, v);
  if (k !== key) {
    key = k; clearJobs(); if (!fwOn) bits = []; document.body.classList.remove('green', 'ytshow');
    document.body.dataset.screen = s.phase; document.body.dataset.stage = s.q?.stage || '';
    setScene((s.phase === 'play' || s.phase === 'intro') && s.round ? s.round.id : 'home');
    if (s.phase === 'play' && s.q.stage !== 'reveal') sfx.page();
    app.innerHTML = v.html(s, s.q); v.mount?.(s, s.q); v.update?.(s, s.q, old); fit(); drawNY(true);
  } else { document.body.dataset.stage = s.q?.stage || ''; v.update?.(s, s.q, old); }
  drawClock();
}

function syncMedia(s) {
  const q = s.phase === 'play' ? s.q : null;
  if (q?.media && typeof q.media === 'object' && (q.stage === 'ask' || q.stage === 'reveal')) {
    if (q.stage === 'ask' || syncMedia.qid === q.id) { syncMedia.qid = q.id; snd.play(q.id, q.media, s.paused || nyOn()); }
  } else { syncMedia.qid = null; snd.stop(600); }
}

const mem = { get() { try { return JSON.parse(localStorage.getItem('mo-room') || 'null'); } catch { return null; } }, set(v) { try { v ? localStorage.setItem('mo-room', JSON.stringify(v)) : localStorage.removeItem('mo-room'); } catch {} } };
// Что уже показывали на этом телевизоре: { колода: [ключи, от старых к новым] }
const seen = { all: (() => { try { return JSON.parse(localStorage.getItem('mo-seen')) || {}; } catch { return {}; } })(),
  add([deck, key]) { const l = this.all[deck] || []; if (l.at(-1) === key) return; this.all[deck] = [...l.filter((k) => k !== key), key].slice(-400); try { localStorage.setItem('mo-seen', JSON.stringify(this.all)); } catch {} } };
let room = mem.get(); if (room && !(Date.now() - room.at < 12 * 3600e3)) room = null;

function onState(s) {
  const old = S; S = s; back = null; setClock(s);
  if (s.code && s.key && (room?.code !== s.code || room?.key !== s.key || Date.now() - room.at > 60e3)) { room = { code: s.code, key: s.key, at: Date.now() }; mem.set(room); if (old && old.code !== s.code) key = ''; }
  if (Array.isArray(s.q?.seen)) seen.add(s.q.seen);
  if (old && s.phase === 'lobby') s.players.forEach((p, i) => { if (!old.players.some((o) => o.id === p.id)) sfx.join(i); else if (p.ready && !old.players.some((o) => o.id === p.id && o.ready)) sfx.ready(); });
  if (menuId && (s.phase !== 'lobby' || !s.players.some((p) => p.id === menuId))) closeMenu();
  try { render(old); } catch (e) { console.error('render', e); }
  syncMedia(s); holdPause();
  snd.lobby(s.phase === 'lobby' && !nyOn());
  drawPause();
}

const pauseEl = $('#pause'), lostEl = $('#lost');
pauseEl.innerHTML = `<div class="p-in"><div class="p-em">${art.emblem('trivia')}</div><h1>Пауза</h1><p>Самое время за салатом.<br>Жми «Продолжить» на телефоне ведущего или <kbd>P</kbd> на ноутбуке</p></div>`;
lostEl.innerHTML = `<div class="bars">${['#FFF3DC', '#FFC23C', '#BFE3EA', '#168A57', '#F25FA6', '#CF1F48', '#2A6BD6', '#1C1410'].map((c) => `<i style="background:${c}"></i>`).join('')}</div><div class="lost-in"><h1>Нет сигнала</h1><p>Сервер молчит. Переподключаюсь сам, очки на месте.</p></div>`;
function drawPause() { pauseEl.hidden = !(S?.paused && !lost); $('#soon').hidden = !(S?.pausePending && !S.paused && !lost); }

// ——— QR ———
async function findBase() {
  if (/^(localhost|127\.|\[?::1)/.test(location.hostname)) { try { const j = await (await fetch('/info')).json(); if (/^https?:\/\//.test(j.lan)) base = j.lan; } catch {} }
  paintQR();
}
function paintQR() {
  const i = $('#qr'); if (!i || !S) return;
  const u = `${base}/?r=${encodeURIComponent(S.code)}&p=${encodeURIComponent(S.pin ?? '')}`, src = `/qr.svg?u=${encodeURIComponent(u)}`;
  if (i.getAttribute('src') !== src) i.src = src;
  $('#turl').textContent = base.replace(/^https?:\/\//, '');
}

// ——— полночь ———
const nyTest = Number(params.get('midnight'));
const boot = Date.now();
const nyAt = params.has('midnight') && nyTest >= 0 ? boot + nyTest * 1000 : +new Date(new Date().getFullYear() + 1, 0, 1);
const nyYear = params.has('midnight') ? new Date(boot + 40 * 864e5).getFullYear() : new Date(nyAt).getFullYear();
const mid = $('#midnight'); let nyState = 'wait', nySec = -1, heldAt = 0;
const nyOn = () => nyState === 'count' || nyState === 'party';
// Пока идут куранты и салют, игра стоит, даже если ведущий случайно нажал «Дальше»
function holdPause() {
  if (!nyOn() || !S || !['intro', 'play', 'board'].includes(S.phase) || S.paused || S.pausePending || Date.now() - heldAt < 1000) return;
  heldAt = Date.now(); net.send({ t: 'cmd', c: 'pause', on: true });
}
function drawNY(force) {
  const l = nyAt - Date.now(), e = $('#ny'); if (!e) return;
  if (l <= 0 || l > 30 * 864e5) { if (e.dataset.m !== 'hi') { e.dataset.m = 'hi'; e.innerHTML = '<b class="hny">С Новым годом!</b>'; } return; }
  const t = Math.floor(l / 1000), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), p = (x) => String(x).padStart(2, '0');
  e.innerHTML = `<small>До Нового года</small><b>${d ? `${d} ${plural(d, 'день', 'дня', 'дней')}` : `${h ? `${h}:` : ''}${h ? p(Math.floor(t % 3600 / 60)) : Math.floor(t / 60)}:${p(t % 60)}`}</b>`;
}
function tickNY() {
  drawNY(); if (!started || nyState === 'off') return;
  const l = nyAt - Date.now();
  if (l > 60000) return;
  if (nyState === 'wait') {
    if (l < -5000) { nyState = 'off'; return; }
    nyState = 'count'; mid.hidden = false; mid.innerHTML = `<div class="m-clock">${art.chimes()}</div><div class="m-num"><small>До Нового года</small><b id="mn"></b><p id="mt">Наливай и загадывай желание</p></div>`;
    snd.pause(true);
  }
  holdPause();
  if (nyState === 'count') {
    const n = Math.ceil(l / 1000), k = Math.max(0, l / 60000);
    $('#mh').style.transform = `rotate(${-k * 60}deg)`; $('#hh').style.transform = `rotate(${-k * 14}deg)`;
    if (n !== nySec && n > 0) { nySec = n; const b = $('#mn'); b.textContent = n; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); if (n <= 12) sfx.bell(.55); else sfx.tick(9); if (n <= 10) $('#mt').textContent = 'Все хором!'; }
    if (l <= 0) {
      nyState = 'party'; nySec = -1; mid.classList.add('party');
      mid.innerHTML = `<div class="m-hny"><p>С Новым</p><h1>${nyYear}</h1><p>годом!</p></div><p class="m-key">Нажми любую клавишу, чтобы продолжить игру</p>`;
      sfx.fanfare(); setTimeout(() => sfx.bell(.5), 1800); fireworks(true); party = Date.now();
    }
  }
}
let party = 0;
function endParty() {
  if (nyState !== 'party' || Date.now() - party < 1500) return;
  nyState = 'off'; mid.hidden = true; fireworks(false);
  if (S) syncMedia(S); // игра остаётся на паузе, продолжает ведущий
}
setInterval(tickNY, 200);

// ——— конфетти и салют на одном холсте ———
const fx = $('#fx'), cx = fx.getContext('2d'); let bits = [], fwOn = false, raf = 0, nextR = 0, lastT = 0;
const size = () => { fx.width = innerWidth; fx.height = innerHeight; }; size(); addEventListener('resize', () => { size(); fit(); });
const COL = ['#FF7A1A', '#FFC23C', '#CF1F48', '#2A6BD6', '#168A57', '#FFF3DC', '#BFE3EA', '#F25FA6'];
const rnd = (a, b) => a + Math.random() * (b - a);
function confetti(n) {
  if (calm.matches) return;
  for (let i = 0; i < n; i++) bits.push({ k: 'c', x: rnd(0, fx.width), y: rnd(-fx.height * .5, 0), vx: rnd(-40, 40), vy: rnd(.22, .42) * fx.height, r: rnd(.006, .012) * fx.width, a: rnd(0, 6), va: rnd(-5, 5), c: COL[i % 8], life: 6 });
  go();
}
function burst(x, y) {
  const c = COL[Math.floor(rnd(0, 8))], c2 = COL[Math.floor(rnd(0, 8))], n = 64, v = rnd(.16, .3) * fx.width;
  for (let i = 0; i < n; i++) { const a = i / n * 6.283, s = v * (i % 2 ? 1 : .6); bits.push({ k: 's', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: fx.width * (i % 2 ? .0034 : .005), c: i % 2 ? c : c2, life: rnd(1.3, 2), max: 2 }); }
}
function frame(t) {
  const dt = Math.min(.05, (t - lastT) / 1000 || .016); lastT = t; cx.clearRect(0, 0, fx.width, fx.height);
  if (fwOn && t > nextR) { nextR = t + rnd(260, 620); bits.push({ k: 'r', x: rnd(.08, .92) * fx.width, y: fx.height, vx: 0, vy: -fx.height * rnd(.85, 1.15), c: '#FFF3DC', r: fx.width * .003, life: .75 }); sfx.rocket(); }
  const next = [];
  for (const b of bits) {
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.k === 'c') { b.a += b.va * dt; cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.fillStyle = b.c; cx.fillRect(-b.r, -b.r * .5 * Math.cos(b.a * 2), b.r * 2, b.r * Math.cos(b.a * 2)); cx.restore(); if (b.y < fx.height + 20 && b.life > 0) next.push(b); continue; }
    if (b.k === 's') { const f = .12 ** dt; b.vx *= f; b.vy = b.vy * f + fx.height * .12 * dt; cx.globalAlpha = Math.max(0, Math.min(1, b.life / .7)); }
    cx.fillStyle = b.c; cx.beginPath(); cx.arc(b.x, b.y, b.r, 0, 7); cx.fill(); cx.globalAlpha = 1;
    if (b.life > 0) next.push(b); else if (b.k === 'r') { const l = bits; bits = next; burst(b.x, b.y); bits = l; }
  }
  bits = next; if (bits.length || fwOn) raf = requestAnimationFrame(frame); else raf = 0;
}
function go() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(frame); } }
function fireworks(on) { fwOn = on && !calm.matches; document.body.classList.toggle('fw', on); if (on) go(); else bits = []; }
function flash(c) { const f = $('#flash'); f.style.background = c; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }

let toastT = 0;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 3500); }

// ——— меню игрока в лобби ———
const menu = $('#menu'); let menuId = null;
function closeMenu() { menuId = null; menu.hidden = true; }
app.addEventListener('click', (e) => {
  const h = e.target.closest('.hang'); if (!h) return;
  const p = P(h.dataset.id); if (!p.id) return; menuId = p.id;
  menu.innerHTML = `<div class="card m-card">${ball(p, '7rem')}<h2>${esc(p.name)}</h2>${p.host ? '<p>Уже ведущий</p>' : '<button class="btn" data-c="host">Сделать ведущим</button>'}<button class="btn btn-main" data-c="kick">Удалить из игры</button><button class="btn btn-quiet" data-c="">Отмена</button></div>`;
  menu.hidden = false; $('button', menu).focus();
});
menu.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b?.dataset.c) net.send({ t: 'cmd', c: b.dataset.c, id: menuId }); if (b || e.target === menu) closeMenu(); });

// ——— клавиши ———
const cmd = (c, x) => net?.send({ t: 'cmd', c, ...x });
let lastCmd = 0;
document.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!started) { if (e.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); begin(true); } return; }
  if (nyState === 'party') { e.preventDefault(); endParty(); return; }
  if (e.code === 'KeyM') { snd.setMuted(!snd.isMuted()); toast(snd.isMuted() ? 'Звук выключен' : 'Звук включён'); return; }
  if (e.code === 'KeyF') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); return; }
  if (!menu.hidden) { if (e.key === 'Escape') closeMenu(); return; }
  if (nyState === 'count' || !S || e.repeat || Date.now() - lastCmd < 250) return;
  const next = e.code === 'Space' || e.code === 'ArrowRight';
  if (next || e.code === 'KeyP' || e.code === 'KeyS') { e.preventDefault(); lastCmd = Date.now(); }
  if (next) { if (S.phase === 'lobby') { S.players.length ? cmd('start') : toast('Сначала пусть кто-нибудь войдёт'); } else cmd(S.phase === 'final' ? 'again' : 'next'); }
  else if (e.code === 'KeyP') cmd('pause'); else if (e.code === 'KeyS') cmd('skip');
});
mid.addEventListener('click', endParty);

// ——— экран не спит ———
let lock = null;
async function awake() { if (!started || document.hidden || lock) return; try { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch {} }
document.addEventListener('visibilitychange', awake); setInterval(awake, 30000);

// ——— старт ———
let back = null; // вход в идущую игру с другого браузера: код и пароль
function begin(keep) {
  if (started) return; started = true; if (!keep) { room = null; mem.set(null); }
  snd.unlock(); sfx.fanfare(); snd.lobby(true); awake();
  document.documentElement.requestFullscreen?.().catch(() => {});
  app.innerHTML = '<section class="tune"><h1>Настраиваем антенну…</h1></section>'; document.body.dataset.screen = 'tune';
  snd.onMedia((t, qid) => net.send({ t, qid }));
  net = connect({
    hello: () => ({ t: 'hello', role: 'tv', seen: seen.all, ...(back || (room ? { code: room.code, key: room.key } : {})) }),
    onState,
    onTick: (m) => { if (S?.q?.kind === 'tug') V.tug.tick(m); },
    onErr: (e) => { console.warn('server err', e); if (back) { toast(e === 'noroom' ? 'Такой комнаты нет' : e === 'badpin' ? 'Пароль не подошёл' : 'Слишком много попыток, подожди минуту'); setTimeout(() => location.reload(), 2500); } else if (e === 'noroom' || e === 'badpin') { room = null; mem.set(null); setTimeout(() => net.reconnect(), 500); } else if (e === 'toomany') { toast('Сервер занят. Попробую ещё раз через 20 секунд'); setTimeout(() => net.reconnect(), 20000); } },
    onStatus: (st) => { lost = st === 'lost'; lostEl.hidden = !lost; if (lost) snd.pause(true); drawPause(); },
  });
  findBase();
}
$('#snow').innerHTML = Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37.7) % 100}%;--z:${.5 + (i % 5) * .22}rem;--t:${9 + (i * 5) % 11}s;--d:${-(i * 3.7) % 20}s"></i>`).join('');
setScene('home');
app.innerHTML = `<section class="start"><div class="bigset">${art.tvset}<div class="bs-screen"><h1>Мандариновый<br>огонёк</h1><p>Новогодняя игра на всю компанию</p></div></div>
  <div class="st-side"><button class="btn btn-main" id="on">Включить</button>${room ? `<button class="btn btn-quiet" id="fresh">Новая комната</button><p>«Включить» вернёт в комнату ${esc(room.code)}</p>` : '<p>Подключи ноутбук к телевизору и сделай звук погромче</p>'}<a href="/?play">Я игрок, открыть на телефоне</a><ul><li><kbd>Пробел</kbd>дальше</li><li><kbd>P</kbd>пауза</li><li><kbd>S</kbd>пропустить раунд</li><li><kbd>M</kbd>звук</li><li><kbd>F</kbd>весь экран</li></ul><details class="st-back"><summary>Вернуться в идущую игру</summary><form><input name="code" maxlength="4" placeholder="Код" autocomplete="off" aria-label="Код комнаты"><input name="pin" maxlength="4" inputmode="numeric" placeholder="Пароль" autocomplete="off" aria-label="Пароль"><button class="btn">Войти</button></form></details></div></section>`;
$('.st-back form').addEventListener('submit', (e) => { e.preventDefault(); const code = e.target.code.value.trim().toUpperCase(), pin = e.target.pin.value.trim(); if (code.length === 4 && pin.length === 4) { back = { code, pin }; begin(true); } else toast('Код: 4 буквы, пароль: 4 цифры'); });
$('#on').onclick = () => begin(true); $('#fresh')?.addEventListener('click', () => begin(false)); $('#on').focus();
