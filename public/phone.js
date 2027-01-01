// Телефон-пульт. Экран выбирается по state; один и тот же экран (key) не пересобирается,
// а только обновляется через upd(), поэтому частые state не сбивают ввод, фокус, холст и прокрутку.
import { esc, ball, SHAPES, ANSWER_COLORS, ANSWER_INK, ANSWER_NAMES, connect } from './shared.js';

const $ = (id) => document.getElementById(id);
const top = $('top'), app = $('app'), foot = $('foot'), sheetEl = $('sheet'), pauseEl = $('pause');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (n) => String(n).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const plural = (n, a, b, c) => { const d = Math.abs(n) % 100, e = d % 10; return d > 10 && d < 20 ? c : e === 1 ? a : e > 1 && e < 5 ? b : c; };
const sec = (ms) => (ms / 1000).toFixed(2).replace('.', ',') + ' с';
const buzz = (p) => { try { navigator.vibrate?.(p); } catch {} };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- хранилище: в приватном режиме localStorage может бросать ----------
const mem = {};
const store = {
  get(k) { for (const s of ['localStorage', 'sessionStorage']) try { const v = window[s].getItem(k); if (v != null) return JSON.parse(v); } catch {} return mem[k] ?? null; },
  set(k, v) { mem[k] = v; for (const s of ['localStorage', 'sessionStorage']) try { window[s].setItem(k, JSON.stringify(v)); return; } catch {} },
};
const tab = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
function uuid() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch {}
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.random() * 256; }
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
let pid = store.get('mo_pid');
if (typeof pid !== 'string' || pid.length < 30) { pid = uuid(); store.set('mo_pid', pid); }

// ---------- состояние приложения ----------
let S = null, C = null;
let creds = null, landCode = '', landMsg = '', status = '', slow = false, joining = false, fatal = null;
let ob = null;                 // анкета и песня сразу после входа: 'facts' | 'track' | null
let deadline = 0, frozen = null, stateAt = 0;
const sent = new Map();        // qid:stage → {v, at, tries}

const me = () => S?.players?.find((p) => p.id === S.me?.id) || null;
const byId = (id) => S?.players?.find((p) => p.id === id) || null;
const nameOf = (id) => byId(id)?.name || 'кто-то';
const place = (p) => 1 + S.players.filter((x) => x.score > p.score).length;
const isHost = () => !!me()?.host;
const inPlay = (q) => !q.subs || q.subs.includes(S.me.id);
const timeLeft = () => frozen != null ? frozen : deadline ? Math.max(0, deadline - performance.now()) : null;
const waiting = () => S.players.filter((p) => p.on && !p.done && (!S.q?.subs || S.q.subs.includes(p.id)));
const REAL = new Set(['tug', 'potato', 'reaction', 'simon', 'stopwatch']);

const skey = (q) => q.id + ':' + q.stage;
function submit(t, v) {
  const q = S.q, k = skey(q);
  if (sent.has(k)) return;
  const mine = { v, at: Date.now(), tries: 0 };
  sent.set(k, mine);
  C.send({ t, qid: q.id, v });
  buzz(18);
  const check = () => {
    const it = sent.get(k);
    if (!it || it !== mine || !S?.q || skey(S.q) !== k || confirmed(S.q)) return;
    if (status === 'open' && !S.paused) {
      if (it.tries++ < 2) C.send({ t, qid: q.id, v });
      else { sent.delete(k); toast('Ответ не дошёл. Нажми ещё раз'); render(); return; }
    }
    setTimeout(check, 2500);
  };
  setTimeout(check, 2500);
  render();
}
// Отменить можно, пока вопрос открыт. В играх на скорость отмены нет: вторая попытка была бы нечестной
function unsend() {
  const q = S?.q;
  if (!q || q.stage === 'reveal' || S.paused) return;
  if (!C.send({ t: 'undo', qid: q.id })) { toast('Нет связи. Попробуй ещё раз'); return; }
  sent.delete(skey(q));
  if (q.stage === 'vote') S.me.voted = null; else S.me.answer = null;
  buzz(12); render();
}
const undoBtn = () => (S.q && !REAL.has(S.q.kind) ? `<button class="undo" data-a="unsend">${S.q.stage === 'vote' ? 'Отменить голос' : 'Отменить ответ'}</button>` : '');
const confirmed = (q) => (q.stage === 'vote' ? S.me.voted : S.me.answer) != null && (q.stage === 'vote' ? S.me.voted : S.me.answer) !== false;
const answered = (q) => confirmed(q) || sent.has(skey(q));
const myValue = (q) => sent.get(skey(q))?.v ?? (q.stage === 'vote' ? S.me.voted : S.me.answer);

// ---------- рендер ----------
let cur = null, sheet = null, sheetCur = null;

function show(key, make) {
  if (cur?.key !== key) {
    try { cur?.off?.(); } catch {}
    cur = { ...make(), key, at: performance.now() };
    app.className = cur.cls || '';
    app.innerHTML = cur.html;
    app.scrollTop = 0;
    cur.init?.(app);
  }
  cur.upd?.(app);
}
function put(el, html) { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } }
// Список с ключами: меняются только изменившиеся элементы, нажатие на соседний не теряется
function sync(el, items) {
  const old = new Map([...el.children].map((c) => [c.dataset.k, c]));
  let prev = null;
  for (const { k, h } of items) {
    let n = old.get(String(k));
    old.delete(String(k));
    if (!n || n._h !== h) {
      const t = document.createElement('template');
      t.innerHTML = h.trim();
      const m = t.content.firstElementChild;
      m.dataset.k = k; m._h = h;
      if (n) n.replaceWith(m);
      n = m;
    }
    const ref = prev ? prev.nextSibling : el.firstChild;
    if (ref !== n) el.insertBefore(n, ref);
    prev = n;
  }
  for (const n of old.values()) n.remove();
}
function delegate(root, acts) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-a]');
    if (el && root.contains(el) && !el.disabled) (el.dataset.a === 'unsend' ? unsend : acts()?.[el.dataset.a])?.(el, e);
  });
}
delegate(app, () => cur?.acts);
delegate(sheetEl, () => sheetCur?.acts);

let toastT = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 3200);
}

function render() {
  const q = S?.q;
  const live = S?.me && !fatal;
  document.body.dataset.round = live && S.round && ['intro', 'play', 'board'].includes(S.phase) ? S.round.id : '';
  if (fatal) show('fatal:' + fatal, () => fatalScreen(fatal));
  else if (!creds) show('land', landing);
  else if (!S) show('conn', connecting);
  else if (!S.me) show('name', nameScreen);
  else if (ob === 'name' && S.phase === 'lobby') show('rename', nameScreen);
  else if (ob && S.phase === 'lobby') ob === 'facts' ? show('ob-facts', () => factWizard({ total: 3, done: () => { ob = 'track'; render(); } })) : show('ob-track', () => trackScreen(() => { ob = null; render(); }));
  else {
    if (ob) ob = null; // игра началась: анкета сохранила набранное в off()
    if (S.phase === 'lobby') show('lobby', lobby);
    else if (S.phase === 'intro') show('intro:' + S.round?.id + S.round?.index, intro);
    else if (S.phase === 'board') show('board:' + S.round?.id + S.round?.index, board);
    else if (S.phase === 'final') show('final', final);
    else if (q) play(q);
  }
  renderTop(live);
  renderFoot(live);
  renderPause(live);
  renderSheet(live);
  $('net').hidden = !(status === 'lost' && S);
  if (sheet && !live) closeSheet();
}

function play(q) {
  const k = 'q:' + skey(q);
  if (q.stage === 'reveal') return show(k, () => reveal(q));
  if (!inPlay(q)) return show(k + ':x', () => bystander(q));
  if (q.stage === 'vote') return show(k, () => vote(q));
  const keep = q.kind === 'choice' || q.kind === 'who' || q.kind === 'likely' || q.kind === 'tug' || q.kind === 'potato';
  if (!keep && answered(q)) return show(k + ':done', () => doneScreen(q));
  show(k, () => (ASK[q.kind] || unknown)(q));
}

// ---------- шапка и таймер ----------
function renderTop(live) {
  const m = live && me();
  const vis = !!m && !ob && S.phase !== 'lobby' && S.phase !== 'final';
  top.hidden = !vis;
  if (!vis) return;
  const q = S.q;
  const mid = S.pausePending && m.host ? 'Пауза после этого вопроса' : S.phase === 'play' && q ? `${esc(S.round?.title || '')}${q.of > 1 ? ` <i>${q.n}/${q.of}</i>` : ''}` : S.phase === 'board' ? 'Таблица' : 'Правила';
  if (!top._ready) {
    top._ready = true;
    top.innerHTML = '<div class="t-row"><span class="t-me"></span><span class="t-mid"></span><span class="t-time"></span><button class="t-host" data-a="host" aria-label="Меню ведущего">⚙️</button></div><div class="t-bar"><i></i></div>';
    top.addEventListener('click', (e) => { if (e.target.closest('[data-a=host]')) openSheet('host'); });
  }
  put(top.querySelector('.t-me'), `${ball({ ...m, on: true }, 34)}<b>${num(m.score)}</b>`);
  put(top.querySelector('.t-mid'), mid);
  top.querySelector('.t-host').hidden = !m.host;
  tickTimer();
}
function tickTimer() {
  if (top.hidden || !S) return;
  const l = timeLeft(), vis = l != null && S.total;
  const t = top.querySelector('.t-time'), bar = top.querySelector('.t-bar');
  bar.classList.toggle('off', !vis);
  const s = vis ? String(Math.ceil(l / 1000)) : '';
  if (t.textContent !== s) t.textContent = s;
  const hot = !!vis && l < 5500 && S.phase === 'play' && S.q?.stage !== 'reveal';
  t.classList.toggle('hot', hot); bar.classList.toggle('hot', hot);
  if (vis) bar.firstChild.style.transform = `scaleX(${clamp(l / S.total, 0, 1)})`;
}
setInterval(() => { tickTimer(); try { cur?.tick?.(timeLeft()); } catch {} }, 100);

// ---------- нижняя кнопка ведущего ----------
let nextLock = 0;
function cmd(c, extra) { C.send({ t: 'cmd', c, ...extra }); }
function renderFoot(live) {
  let label = '', quiet = false, c = 'next';
  if (live && isHost() && !ob) {
    const q = S.q;
    if (S.phase === 'intro') label = 'Погнали!';
    else if (S.phase === 'board') label = S.round?.index >= S.round?.count ? 'К финалу' : 'Следующий раунд';
    else if (S.phase === 'play' && q?.stage === 'reveal') label = 'Дальше';
    else if (S.phase === 'play' && q && !REAL.has(q.kind) && (answered(q) || !inPlay(q))) { label = 'Не ждать остальных'; quiet = true; }
    else if (S.phase === 'final') { label = 'Сыграть ещё'; c = 'again'; }
  }
  foot.hidden = !label;
  if (!label) return;
  put(foot, `<button class="btn ${quiet ? 'btn-quiet' : 'btn-main'}" data-c="${c}">${label}</button>`);
}
foot.addEventListener('click', (e) => {
  const b = e.target.closest('[data-c]');
  const now = performance.now();
  // экран только что сменился сам: палец целился в прошлую кнопку
  if (!b || now < nextLock || now - (cur?.at || 0) < 450) return;
  nextLock = now + 900;
  buzz(15);
  cmd(b.dataset.c);
});

// ---------- пауза ----------
function renderPause(live) {
  const on = !!(live && S.paused);
  if (on && pauseEl.hidden) document.activeElement?.blur?.();
  pauseEl.hidden = !on;
  if (on) put(pauseEl, `<div class="p-in"><div class="p-ico"><i></i><i></i></div><h1>Пауза</h1><p>Кто-то ушёл за салатом. Или смотри на телевизор: там важное.</p>${isHost() ? '<button class="btn btn-main" data-go>Продолжить</button>' : ''}</div>`);
}
pauseEl.addEventListener('click', (e) => { if (e.target.closest('[data-go]')) { buzz(15); cmd('pause', { on: false }); } });

// ---------- шторки ----------
function openSheet(name, arg, back) { $('toast').hidden = true; sheet = { name, arg, back }; render(); }
function closeSheet() { sheet = null; renderSheet(true); }
function goBack() { const b = sheet?.back; if (b) openSheet(b.name, b.arg, b.back); else closeSheet(); }
const HOST_SHEETS = new Set(['host', 'rounds', 'player', 'players', 'confirm']);
function renderSheet(live) {
  if (sheet && (!live || (HOST_SHEETS.has(sheet.name) && !isHost()) || (sheet.name === 'player' && !byId(sheet.arg)))) sheet = null;
  if (sheet && ['facts', 'factedit', 'track'].includes(sheet.name) && !['lobby', 'board'].includes(S.phase)) sheet = null;
  if (!sheet) {
    if (sheetCur) { const o = sheetCur; sheetCur = null; try { o.off?.(); } catch {} sheetEl.hidden = true; sheetEl.innerHTML = ''; }
    return;
  }
  if (sheetCur?.of !== sheet) {
    const o = sheetCur; sheetCur = null; try { o?.off?.(); } catch {}
    const d = SHEETS[sheet.name](sheet.arg);
    d.of = sheet;
    d.acts = { x: closeSheet, back: goBack, ...d.acts };
    sheetCur = d;
    sheetEl.hidden = false;
    sheetEl.innerHTML = `<div class="s-bg" data-a="x"></div><section class="s-box" role="dialog" aria-modal="true"><div class="s-head">${sheet.back ? '<button class="ico" data-a="back" aria-label="Назад">‹</button>' : ''}<h2>${d.title}</h2><button class="ico" data-a="x" aria-label="Закрыть">✕</button></div><div class="s-body">${d.html}</div></section>`;
    d.init?.(sheetEl);
  }
  sheetCur?.upd?.(sheetEl);
}
function confirmSheet(title, text, yes, fn, back = sheet) { openSheet('confirm', { title, text, yes, fn }, back); }

const SHEETS = {
  confirm: (a) => ({
    title: esc(a.title),
    html: `<p>${esc(a.text)}</p><div class="stack"><button class="btn danger" data-a="yes">${esc(a.yes)}</button><button class="btn btn-quiet" data-a="no">Отмена</button></div>`,
    acts: { yes() { a.fn(); closeSheet(); }, no: goBack },
  }),
  host: () => ({
    title: 'Ты ведущий',
    html: '<div class="stack h-acts"></div>',
    upd(r) {
      const q = S.q, ask = S.phase === 'play' && q && q.stage !== 'reveal';
      put(r.querySelector('.h-acts'),
        `<button class="btn btn-main" data-a="pause">${S.paused ? 'Продолжить' : S.pausePending ? 'Отменить паузу' : 'Пауза'}</button>` +
        (ask && !S.paused ? '<button class="btn" data-a="end">Завершить вопрос</button>' : '') +
        '<button class="btn" data-a="players">Игроки</button>' +
        (['intro', 'play'].includes(S.phase) ? '<button class="btn btn-quiet" data-a="skip">Пропустить раунд</button>' : ''));
    },
    acts: {
      pause() { const on = !(S.paused || S.pausePending); cmd('pause', { on }); if (on && S.q && REAL.has(S.q.kind) && S.q.stage === 'ask') toast('Пауза включится после этого вопроса'); closeSheet(); },
      end() { cmd('next'); closeSheet(); },
      players() { openSheet('players', null, sheet); },
      skip() { confirmSheet('Пропустить раунд?', `«${S.round?.title || 'Раунд'}» закончится прямо сейчас. Очки, которые уже заработали, останутся.`, 'Пропустить', () => cmd('skip')); },
    },
  }),
  players: () => ({
    title: 'Игроки',
    html: '<div class="plist"></div>',
    upd(r) { sync(r.querySelector('.plist'), S.players.map((p) => ({ k: p.id, h: `<button class="prow" data-a="p" data-id="${esc(p.id)}">${ball(p, 40)}<b>${esc(p.name)}</b><span>${p.host ? 'ведущий' : p.on ? '' : 'не в сети'}</span></button>` }))); },
    acts: { p(el) { openSheet('player', el.dataset.id, sheet); } },
  }),
  player: (id) => {
    const p = byId(id), self = id === S.me.id;
    return {
      title: esc(p?.name || 'Игрок'),
      html: `<div class="center">${ball(p, 84)}</div>` + (self ? '<p class="center">Это ты. Ведущий, красавец и опора праздника.</p>' : `<div class="stack"><button class="btn" data-a="host">Сделать ведущим</button><button class="btn danger" data-a="kick">Удалить из игры</button></div>`),
      acts: {
        host() { confirmSheet('Передать пульт?', `Ведущим станет ${p.name}. Забрать роль обратно сможет только новый ведущий или телевизор.`, 'Передать', () => cmd('host', { id })); },
        kick() { confirmSheet('Удалить игрока?', `${p.name} вылетит из комнаты вместе с очками.`, 'Удалить', () => cmd('kick', { id })); },
      },
    };
  },
  rounds: () => {
    let mine = null, at = 0; // выбор до подтверждения сервером
    const conf = () => (mine && Date.now() - at < 1500 ? mine : S.config);
    const save = (c) => { mine = c; at = Date.now(); buzz(10); cmd('config', c); render(); setTimeout(render, 1600); };
    return {
      title: 'Раунды',
      html: '<div class="seg"><button data-a="len" data-v="short">Короткая</button><button data-a="len" data-v="full">Полная</button></div><div class="rlist"></div>',
      upd(r) {
        const c = conf();
        for (const b of r.querySelectorAll('.seg button')) b.classList.toggle('on', b.dataset.v === c.length);
        sync(r.querySelector('.rlist'), S.catalog.map((x) => {
          const on = c.rounds.includes(x.id);
          const hint = roundHint(x.id);
          return { k: x.id, h: `<button class="rrow${on ? ' on' : ''}" data-a="tog" data-id="${esc(x.id)}"><span class="chk">${on ? '✓' : ''}</span><span><b>${esc(x.title)}</b><small>${esc(hint || x.how || '')}</small></span></button>` };
        }));
      },
      acts: {
        len(el) { save({ rounds: conf().rounds, length: el.dataset.v }); },
        tog(el) {
          const c = conf(), id = el.dataset.id;
          const set = new Set(c.rounds);
          if (set.has(id)) set.delete(id); else set.add(id);
          if (!set.size) return toast('Хотя бы один раунд оставь');
          save({ rounds: S.catalog.map((x) => x.id).filter((x) => set.has(x)), length: c.length });
        },
      },
    };
  },
  facts: () => ({
    title: 'Твоя анкета',
    html: '<p>Из этих ответов соберём раунд «Кто это?». Чем страннее, тем лучше.</p><div class="flist"></div><div class="stack"><button class="btn btn-main" data-a="add">Добавить ответ</button></div>',
    upd(r) {
      const f = S.myfacts || [];
      sync(r.querySelector('.flist'), f.map((x, i) => ({ k: i, h: `<div class="frow"><button data-a="edit" data-i="${i}"><small>${esc(x.q)}</small><b>${esc(x.a)}</b></button><button class="ico" data-a="del" data-i="${i}" aria-label="Удалить ответ">✕</button></div>` })));
      const b = r.querySelector('[data-a=add]');
      b.hidden = f.length >= 5;
    },
    acts: {
      add() { openSheet('factedit', null, sheet); },
      edit(el) { openSheet('factedit', +el.dataset.i, sheet); },
      del(el) { const f = [...S.myfacts]; f.splice(+el.dataset.i, 1); C.send({ t: 'facts', list: f }); },
    },
  }),
  factedit: (i) => ({ title: i == null ? 'Новый ответ' : 'Поправить ответ', ...factWizard({ total: 1, edit: i, done: () => openSheet('facts') }) }),
  track: () => ({ title: 'Песня вечера', ...trackScreen(() => closeSheet()) }),
};
function roundHint(id) {
  if (id === 'who') { const n = S.players.filter((p) => p.facts > 0).length; return n < 3 ? `Нужны анкеты хотя бы троих, пока ${n}` : ''; }
  if (id === 'mytrack') { const n = S.players.filter((p) => p.track).length; return n < 3 ? `Нужны песни хотя бы троих, пока ${n}` : ''; }
  return '';
}

// ---------- вход ----------
const CYR = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', Р: 'P', Т: 'T', Х: 'X', У: 'Y' };
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[А-Я]/g, (c) => CYR[c] || '').replace(/[^A-Z]/g, '').slice(0, 4);
const TREES = '<div class="trees" aria-hidden="true"></div>';

function landing() {
  const last = store.get('mo_last') || {};
  return {
    cls: 'land',
    html: `<div class="logo"><span class="mand">${SHAPES[3]}</span><h1>Мандариновый огонёк</h1><p>Новогодняя игра для всей комнаты. Наведи камеру на код с телевизора или введи его тут.</p></div>
      <form class="card join" novalidate><p class="errline" role="alert" hidden></p>
      <div class="two"><label>Код комнаты<input class="inp big" name="code" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="4" placeholder="ABCD" value="${esc(cleanCode(landCode || last.code))}"></label>
      <label>Пароль<input class="inp big" name="pin" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" placeholder="1234"></label></div>
      <button class="btn btn-main" type="submit">Войти</button></form>
      <a class="link" href="/tv">Открыть на телевизоре</a>${TREES}`,
    init(r) {
      const f = r.querySelector('form'), c = f.code, p = f.pin;
      c.addEventListener('input', () => { const v = cleanCode(c.value); if (v !== c.value) c.value = v; if (v.length === 4) p.focus(); });
      p.addEventListener('input', () => { p.value = p.value.replace(/\D/g, '').slice(0, 4); });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = cleanCode(c.value), pin = p.value;
        if (code.length < 4) { landMsg = 'В коде 4 буквы, они на телевизоре'; render(); c.focus(); return; }
        if (pin.length < 4 && !(last.code === code)) { landMsg = 'Пароль: 4 цифры под кодом'; render(); p.focus(); return; }
        document.activeElement?.blur?.();
        enter(code, pin || last.pin || '');
      });
    },
    upd(r) { const e = r.querySelector('.errline'); e.textContent = landMsg; e.hidden = !landMsg; },
  };
}
function enter(code, pin) {
  creds = { code, pin }; landMsg = ''; fatal = null; S = null; slow = false;
  clearTimeout(enter.t); enter.t = setTimeout(() => { slow = true; if (!S) render(); }, 4000);
  if (C) C.reconnect(); else start();
  render();
}
function leave(msg, code = '') {
  landCode = code;
  creds = null; S = null; fatal = null; ob = null; joining = false; landMsg = msg || '';
  C?.close();
  try { history.replaceState(null, '', '/'); } catch {}
  render();
}
const connecting = () => ({
  cls: 'mid',
  html: `<span class="mand spin">${SHAPES[3]}</span><h1>Захожу в ${esc(creds.code)}…</h1><p class="slow" hidden>Сервер не отвечает. Проверь, что телефон в той же сети Wi-Fi, что и телевизор.</p><button class="btn btn-quiet" data-a="x" hidden>Ввести другой код</button>`,
  upd(r) { r.querySelector('.slow').hidden = r.querySelector('[data-a=x]').hidden = !slow; },
  acts: { x: () => leave() },
});
const FATAL = {
  kicked: ['Тебя убрали из комнаты', 'Вернуться можно через 3 минуты. А пока договорись с ведущим: мандарины помогают.', 'Попробовать снова'],
  full: ['Мест больше нет', 'В комнате уже 16 игроков. Подсядь к кому-нибудь и играйте вдвоём.', 'Попробовать снова'],
  toomany: ['Слишком много попыток', 'Подожди минуту и посмотри пароль на телевизоре.', 'Попробовать снова'],
};
const fatalScreen = (e) => ({
  cls: 'mid',
  html: `<div class="card wide"><h1>${FATAL[e][0]}</h1><p>${FATAL[e][1]}</p><button class="btn btn-main" data-a="again">${FATAL[e][2]}</button></div><button class="link" data-a="x">Ввести другой код</button>`,
  acts: { again: () => (e === 'toomany' ? leave() : enter(creds.code, creds.pin)), x: () => leave() },
});

const EMOJI = ['🎅', '⛄', '🦌', '🐐', '🦊', '🐻', '🐧', '🐱', '🐶', '🦄', '🐸', '🐷', '🦖', '🐙', '🦉', '🐝', '🍊', '🍾', '🥂', '🍕', '🥒', '🌶️', '🎁', '🔥', '⭐', '👑', '🤖', '👽', '👻', '🤠', '😎', '🥳'];
function nameScreen() {
  const last = me() || store.get('mo_me') || {};
  let emo = EMOJI.includes(last.emoji) ? last.emoji : pick(EMOJI);
  const go = (r) => {
    const inp = r.querySelector('input'), name = inp.value.trim().replace(/\s+/g, ' ').slice(0, 14);
    if (!name) { toast('Напиши имя, а то шар ничей'); inp.focus(); return; }
    if (joining) return;
    if (S.me) { ob = null; } else { joining = true; ob = S.myfacts?.length ? null : 'facts'; }
    store.set('mo_me', { name, emoji: emo });
    inp.blur();
    C.send({ t: 'join', name, emoji: emo });
    setTimeout(() => { if (joining) { joining = false; render(); } }, 4000);
    render();
  };
  return {
    cls: 'name',
    html: `<h1>Кто ты сегодня?</h1><div class="again"></div><form novalidate><div class="who"><span class="myball">${ball({ emoji: emo, hue: last.hue ?? 1 }, 72)}</span><input class="inp big" maxlength="14" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="Имя" aria-label="Имя" value="${esc(last.name || '')}"></div></form>
      <div class="emos">${EMOJI.map((e) => `<button data-a="e" data-e="${e}" class="${e === emo ? 'on' : ''}">${e}</button>`).join('')}</div>
      <div class="dock"><button class="btn btn-main" data-a="go">Повесить мой шар</button></div>`,
    init(r) { r.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); go(r); }); },
    upd(r) {
      // Открыл в другом браузере: можно вернуться к своему шару вместо «Зоя 2» с нулём очков
      const free = S.me ? [] : S.players.filter((p) => p.free);
      put(r.querySelector('.again'), free.length ? `<p>Уже играл? Вернись к своим очкам:</p><div>${free.map((p) => `<button data-a="claim" data-id="${esc(p.id)}">${ball({ ...p, on: true }, 34)}<b>${esc(p.name)}</b><span>${num(p.score)}</span></button>`).join('')}</div>` : '');
      const b = r.querySelector('[data-a=go]'); b.disabled = joining; put(b, joining ? 'Вешаем…' : 'Повесить мой шар'); },
    acts: {
      e(el) { emo = el.dataset.e; buzz(8); for (const b of app.querySelectorAll('.emos button')) b.classList.toggle('on', b === el); app.querySelector('.myball').innerHTML = ball({ emoji: emo, hue: last.hue ?? 1 }, 72); },
      go() { go(app); },
      claim(el) { const p = byId(el.dataset.id); if (!p) return; ob = null; buzz(12); store.set('mo_me', { name: p.name, emoji: p.emoji }); C.send({ t: 'claim', id: p.id }); },
    },
  };
}

// ---------- анкета: один вопрос на экран ----------
function factWizard({ total, edit, done }) {
  let step = 0, root = null, seen = new Set(), closed = false;
  const list = () => S.myfacts || [];
  let local = [...list()];
  let q = edit != null ? list()[edit]?.q : null;
  const next = () => {
    const used = new Set([...local.map((f) => f.q), ...seen]);
    let pool = (S.prompts || []).filter((p) => !used.has(p));
    if (!pool.length) { seen = new Set(q ? [q] : []); pool = (S.prompts || []).filter((p) => p !== q && !local.some((f) => f.q === p)); }
    q = pick(pool) || q || 'Расскажи о себе что-нибудь неожиданное';
    seen.add(q);
  };
  if (!q) next();
  const save = () => {
    const a = root.querySelector('textarea').value.trim().replace(/\s+/g, ' ').slice(0, 90);
    if (!a) return false;
    if (edit != null) local[edit] = { q, a }; else local.push({ q, a });
    local = local.slice(-5);
    C.send({ t: 'facts', list: local });
    root.querySelector('textarea').value = '';
    return true;
  };
  const paint = () => {
    root.querySelector('.fq').textContent = q;
    root.querySelector('.dots')?.replaceChildren(...Array.from({ length: total }, (_, i) => Object.assign(document.createElement('i'), { className: i < step ? 'did' : i === step ? 'on' : '' })));
    btn();
  };
  const btn = () => { const t = root.querySelector('textarea'); root.querySelector('[data-a=ok]').disabled = !t.value.trim(); root.querySelector('.cnt').textContent = 90 - t.value.length; };
  const forward = () => { step++; if (step >= total) { closed = true; done(); } else { next(); paint(); root.querySelector('textarea').focus(); } };
  return {
    cls: 'wiz',
    html: `${total > 1 ? '<div class="dots"></div><p class="lead">Потом все будут гадать, кто это написал. Никто не узнает заранее.</p>' : ''}
      <div class="card fcard"><h2 class="fq"></h2><textarea class="inp" rows="3" maxlength="90" enterkeyhint="done" placeholder="Честно и коротко"></textarea><div class="frow2"><button class="link" data-a="swap" type="button">Другой вопрос</button><span class="cnt"></span></div></div>
      <button class="btn btn-main" data-a="ok">${total > 1 ? 'Дальше' : 'Сохранить'}</button>${total > 1 ? '<button class="link" data-a="skip">Пропустить анкету</button>' : ''}`,
    init(r) {
      root = r;
      const t = r.querySelector('textarea');
      if (edit != null) t.value = list()[edit]?.a || '';
      t.addEventListener('input', btn);
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (t.value.trim()) this.acts.ok(); } });
      if (total === 1) t.focus();
      paint();
    },
    off() { if (!closed && save()) toast('Ответ в анкету сохранён'); },
    acts: {
      swap() { next(); paint(); },
      ok() { if (save()) { buzz(12); forward(); } },
      skip() { closed = true; done(); },
    },
  };
}

// ---------- песня вечера ----------
let audio = null, audioBtn = null;
function stopAudio() { if (audio) { audio.pause(); audio.removeAttribute('src'); audio = null; } if (audioBtn) { audioBtn.classList.remove('on'); audioBtn.textContent = '▶'; audioBtn = null; } }
function playAudio(url, btn) {
  const same = audioBtn === btn;
  stopAudio();
  if (same) return;
  audio = new Audio(url); audioBtn = btn;
  btn.classList.add('on'); btn.textContent = '❚❚';
  audio.onended = stopAudio;
  const a = audio;
  a.play().catch(() => { if (audio === a) { stopAudio(); toast('Не играет. Проверь звук и интернет'); } });
}
const okUrl = (u, re) => { try { const x = new URL(u); return x.protocol === 'https:' && re.test(x.hostname); } catch { return false; } };
const searchCache = new Map();
async function searchSongs(term, signal) {
  const k = term.toLowerCase();
  if (searchCache.has(k)) return searchCache.get(k);
  const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=8`, { signal });
  if (!r.ok) throw new Error(r.status);
  const j = await r.json();
  const list = (j.results || []).filter((x) => okUrl(x.previewUrl, /\.itunes\.apple\.com$/)).map((x) => ({
    title: String(x.trackName || '').slice(0, 100), artist: String(x.artistName || '').slice(0, 100), audio: x.previewUrl,
    cover: okUrl(x.artworkUrl100, /\.mzstatic\.com$/) ? x.artworkUrl100.replace('100x100', '300x300') : '',
  }));
  searchCache.set(k, list);
  return list;
}
function trackScreen(done) {
  let root, t = 0, ctl = null, res = [], state = '';
  const paint = () => {
    const box = root.querySelector('.res');
    stopAudio();
    if (state === 'busy') return put(box, '<p class="note">Ищу…</p>');
    if (state === 'err') return put(box, '<p class="note">Поиск не отвечает. Попробуй ещё раз чуть позже.</p><button class="btn btn-quiet" data-a="retry">Ещё раз</button>');
    if (state === 'none') return put(box, '<p class="note">Ничего не нашлось. Попробуй имя артиста.</p>');
    put(box, res.map((x, i) => `<div class="song"><button class="play" data-a="play" data-i="${i}" aria-label="Прослушать" style="${x.cover ? `background-image:url('${esc(encodeURI(x.cover))}')` : ''}"><span>▶</span></button><button class="sinfo" data-a="take" data-i="${i}"><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></button><button class="take" data-a="take" data-i="${i}">Беру</button></div>`).join(''));
  };
  const find = async () => {
    clearTimeout(t); ctl?.abort();
    const v = root.querySelector('input').value.trim();
    if (v.length < 2) { state = ''; res = []; return paint(); }
    const c = ctl = new AbortController();
    const slowT = setTimeout(() => c.abort('slow'), 9000);
    state = 'busy'; paint();
    try { res = await searchSongs(v, c.signal); state = res.length ? 'ok' : 'none'; } catch { if (ctl !== c) return; state = 'err'; } finally { clearTimeout(slowT); }
    if (ctl === c) paint();
  };
  return {
    cls: 'trk',
    html: `<h1 class="only-page">Твоя песня вечера</h1><p class="lead">Включим её на телевизоре, а все будут гадать, чья она.</p><div class="mine"></div>
      <form novalidate><input class="inp" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Песня или артист" aria-label="Песня или артист"></form>
      <div class="res"></div><button class="link" data-a="skip"></button>`,
    init(r) {
      root = r;
      const i = r.querySelector('input');
      i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(find, 550); });
      r.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); i.blur(); find(); });
    },
    upd(r) {
      const m = S.mytrack;
      put(r.querySelector('.mine'), m ? `<div class="song cur">${m.cover ? `<img src="${esc(m.cover)}" alt="">` : ''}<span class="sinfo"><small>Сейчас выбрана</small><b>${esc(m.title)}</b><small>${esc(m.artist)}</small></span><button class="ico" data-a="drop" aria-label="Убрать песню">✕</button></div>` : '');
      put(r.querySelector('[data-a=skip]'), m ? 'Оставить эту' : 'Обойдусь без песни');
    },
    off() { clearTimeout(t); const c = ctl; ctl = null; c?.abort(); stopAudio(); },
    acts: {
      play(el) { const x = res[+el.dataset.i]; if (x) playAudio(x.audio, el.firstElementChild); },
      take(el) { const x = res[+el.dataset.i]; if (!x) return; buzz(15); C.send({ t: 'track', track: x }); done(); },
      drop() { C.send({ t: 'track', track: null }); },
      retry: find,
      skip: () => done(),
    },
  };
}

// ---------- лобби ----------
const chip = (p, extra = '') => `<span class="chip${p.id === S.me.id ? ' self' : ''}">${ball(p, 44)}${p.ready && S.phase === 'lobby' ? '<i class="ok-b">✓</i>' : ''}<small>${esc(p.name)}</small>${extra}</span>`;
function lobby() {
  return {
    cls: 'lobby',
    html: `<div class="hang"><span class="bough"></span><button class="thread" data-a="swing" aria-label="Качнуть шар"></button></div><button class="hi" data-a="rename" aria-label="Изменить имя и шар"></button><p class="st"></p>
      <div class="tiles"><button class="tile" data-a="facts"></button><button class="tile" data-a="track"></button></div>
      <div class="hostbox"></div>
      <div class="plh"></div><div class="chips"></div><div class="dock ldock"></div>`,
    upd(r) {
      const m = me(), host = S.players.find((p) => p.host), on = S.players.filter((p) => p.on).length;
      if (!m) return;
      put(r.querySelector('.thread'), ball({ ...m, on: true }, 112));
      put(r.querySelector('.hi'), `<h1>${esc(m.name)}</h1><small>изменить</small>`);
      const live = S.players.filter((p) => p.on), wait = live.filter((p) => !p.ready);
      r.querySelector('.st').textContent = !m.ready ? 'Всё заполнил? Жми «Готов», и на ёлке загорится галочка' : on > 1 && wait.length ? `Готовы ${on - wait.length} из ${on}. Ждём: ${wait.slice(0, 3).map((p) => p.name).join(', ')}${wait.length > 3 ? ` и ещё ${wait.length - 3}` : ''}` : m.host ? (on > 1 ? 'Все готовы. Жми «Начать игру»!' : 'Ты ведущий. Ждём остальных') : host ? `Ждём, когда ${host.name} начнёт` : 'Ждём ведущего';
      const f = S.myfacts?.length || 0, tr = S.mytrack;
      put(r.querySelector('[data-a=facts]'), `<small>Анкета</small><b>${f ? `${f} ${plural(f, 'ответ', 'ответа', 'ответов')}` : 'Заполнить'}</b>`);
      put(r.querySelector('[data-a=track]'), `<small>Песня вечера</small><b>${tr ? esc(tr.title) : 'Выбрать'}</b>`);
      const n = S.config.rounds.length;
      put(r.querySelector('.hostbox'), m.host ? `<button class="tile wide" data-a="rounds"><small>Программа</small><b>${n} ${plural(n, 'раунд', 'раунда', 'раундов')}, ${S.config.length === 'full' ? 'полная' : 'короткая'}</b></button>` : '');
      put(r.querySelector('.plh'), `<b>На ёлке ${S.players.length}</b>${m.host && S.players.length > 1 ? '<span>нажми на игрока, чтобы передать роль или удалить</span>' : ''}`);
      sync(r.querySelector('.chips'), S.players.map((p) => ({ k: p.id, h: m.host ? `<button class="chip${p.id === m.id ? ' self' : ''}" data-a="p" data-id="${esc(p.id)}">${ball(p, 44)}${p.ready ? '<i class="ok-b">✓</i>' : ''}<small>${esc(p.name)}</small></button>` : chip(p) })));
      put(r.querySelector('.ldock'), `<button class="btn rdy ${m.ready ? 'on' : 'btn-main'}" data-a="ready" aria-pressed="${m.ready}">${m.ready ? '✓ Готов' : 'Готов'}</button>` + (m.host ? `<button class="btn ${m.ready ? 'btn-main' : 'btn-quiet'}" data-a="start" ${on < 2 ? 'disabled' : ''}>${on < 2 ? 'Нужен ещё хотя бы один игрок' : 'Начать игру'}</button>` : ''));
    },
    acts: {
      swing(el) { buzz(12); const b = el; b.classList.remove('sw'); void b.offsetWidth; b.classList.add('sw'); },
      ready() { const m = me(); if (!m) return; buzz(m.ready ? 10 : [20, 40, 30]); if (!C.send({ t: 'ready', on: !m.ready })) toast('Нет связи. Попробуй ещё раз'); },
      rename() { ob = 'name'; render(); },
      facts() { openSheet('facts'); }, track() { openSheet('track'); },
      rounds() { openSheet('rounds'); },
      p(el) { openSheet('player', el.dataset.id); },
      start(el) { if (performance.now() < nextLock) return; nextLock = performance.now() + 700; buzz([20, 40, 20]); cmd('start'); el.classList.add('wait'); setTimeout(() => { el.classList.remove('wait'); if (S?.phase === 'lobby' && status === 'open') toast('Не из чего играть: включи раунды в «Программе»'); }, 1500); },
    },
  };
}

// ---------- раунд: заставка ----------
const intro = () => ({
  cls: 'intro',
  html: `<p class="no">${S.round.count > 1 ? `Раунд ${S.round.index} из ${S.round.count}` : 'Раунд'}</p><h1>${esc(S.round.title)}</h1><p class="how">${esc(S.round.how)}</p>${TREES}`,
});

// ---------- вопросы ----------
const qhead = (q, sub = '') => `<div class="qh${(q.text || '').length > 80 ? ' long' : ''}"><h2>${esc(q.text || '')}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`;
const unknown = (q) => ({ cls: 'mid', html: `<h1>${esc(q.text || 'Смотри на телевизор')}</h1>` });
const waitLine = () => { const w = waiting().filter((p) => p.id !== S.me.id); return w.length ? `Ждём: ${w.slice(0, 3).map((p) => esc(p.name)).join(', ')}${w.length > 3 ? ` и ещё ${w.length - 3}` : ''}` : 'Все ответили'; };

function bystander(q) {
  return {
    cls: 'mid',
    // вне subs в «Кто это?» сервер ставит только автора; опоздавших он сразу берёт в вопрос
    html: q.kind === 'who' ? `<h1>Тсс. Это ${S.round?.id === 'mytrack' ? 'твоя песня' : 'про тебя'}</h1><p>Сделай лицо, как будто тоже думаешь. За каждого, кто ошибётся, получишь 80 очков.</p>` : '<h1>Почти успел</h1><p>Этот вопрос досмотри на телевизоре, в следующем уже играешь.</p>',
  };
}

function choice(q) {
  return {
    cls: 'ask choice',
    html: `${qhead(q, q.media ? 'Слушай телевизор' : '')}<div class="opts">${q.options.map((o, i) => `<button class="opt" data-a="o" data-i="${i}" style="--c:${ANSWER_COLORS[i]};--i:${ANSWER_INK[i]}"><span class="sh">${SHAPES[i]}</span><b class="${o.length > 38 ? 'xs' : o.length > 20 ? 'sm' : ''}">${esc(o)}</b></button>`).join('')}</div><p class="wait"></p>`,
    upd(r) { paintPicked(r, '.opt', (el) => +el.dataset.i, q); },
    acts: { o(el) { submit('ans', +el.dataset.i); } },
  };
}
function paintPicked(r, sel, val, q) {
  const a = answered(q), v = myValue(q);
  for (const el of r.querySelectorAll(sel)) { const on = a && String(val(el)) === String(v); el.classList.toggle('on', on); el.classList.toggle('dim', a && !on); el.disabled = a || el.hasAttribute('data-off'); }
  put(r.querySelector('.wait'), a ? waitLine() + undoBtn() : '');
}
const layGrid = (g, n) => { const c = n <= 4 ? 2 : n <= 9 ? 3 : 4; g.className = `pgrid g${c}`; g.style.setProperty('--r', Math.ceil(n / c)); };
const pbtn = (p, attr = '') => `<button class="pb" data-a="p" data-id="${esc(p.id)}" ${attr}>${ball(p, 'var(--bs)')}<b>${esc(p.name)}</b></button>`;

function people(q) {
  const who = q.kind === 'who';
  return {
    cls: 'ask people',
    html: `${qhead(q, q.media ? 'Слушай телевизор' : who ? 'Кто это написал?' : 'Голосуй. Себя тоже можно')}<div class="pgrid"></div><p class="wait"></p>`,
    upd(r) {
      const list = S.players.filter((p) => !who || p.id !== S.me.id), g = r.querySelector('.pgrid');
      layGrid(g, list.length);
      sync(g, list.map((p) => ({ k: p.id, h: pbtn(p) })));
      paintPicked(r, '.pb', (el) => el.dataset.id, q);
    },
    acts: { p(el) { submit('ans', el.dataset.id); } },
  };
}

function numberAsk(q) {
  let v = tab.get('n' + q.id) || '';
  const paint = () => { const o = app.querySelector('.nval'); o.innerHTML = v ? `<b>${num(v)}</b>${q.unit ? ` <small>${esc(q.unit)}</small>` : ''}` : `<span>${esc(q.unit || 'число')}</span>`; app.querySelector('[data-a=ok]').disabled = !v; tab.set('n' + q.id, v); };
  return {
    cls: 'ask number',
    html: `${qhead(q)}<div class="nval"></div><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-a="k" data-n="${n}">${n}</button>`).join('')}<button data-a="bs" aria-label="Стереть">⌫</button><button data-a="k" data-n="0">0</button><button class="ok" data-a="ok">Готово</button></div>`,
    init: paint,
    acts: {
      k(el) { if (v.length < 9) v = (v === '0' ? '' : v) + el.dataset.n; buzz(8); paint(); },
      bs() { v = v.slice(0, -1); buzz(8); paint(); },
      ok() { if (v) submit('ans', Number(v)); },
    },
  };
}

function quip(q) {
  let t = 0, last = '';
  const val = () => app.querySelector('textarea')?.value.trim().replace(/\s+/g, ' ').slice(0, 80) || '';
  const draft = () => { clearTimeout(t); t = 0; const v = val(); if (v !== last && !answered(q)) { last = v; C.send({ t: 'draft', qid: q.id, v }); } };
  const ok = () => { const v = val(); if (v) { clearTimeout(t); document.activeElement?.blur?.(); submit('ans', v); } };
  return {
    cls: 'ask quip',
    html: `${qhead(q)}<textarea class="inp" rows="3" maxlength="80" enterkeyhint="done" placeholder="Чем смешнее, тем больше голосов"></textarea><div class="frow2"><span class="lead">Не успеешь: возьмём, что набрано</span><span class="cnt"></span></div><button class="btn btn-main" data-a="ok">Готово</button>`,
    init(r) {
      const a = r.querySelector('textarea'), c = r.querySelector('.cnt'), b = r.querySelector('.btn');
      a.value = tab.get('t' + q.id) || '';
      const f = () => { c.textContent = 80 - a.value.length; b.disabled = !a.value.trim(); };
      a.addEventListener('input', () => { f(); tab.set('t' + q.id, a.value); clearTimeout(t); t = setTimeout(draft, 700); });
      a.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
      f(); if (a.value) draft();
    },
    tick(l) { if (l != null && l < 1200 && t) draft(); },
    off() { clearTimeout(t); },
    acts: { ok },
  };
}

// ---------- рисовалка ----------
const INKS = [['#1C1410', 'чёрный'], ['#CF1F48', 'красный'], ['#FF7A1A', 'оранжевый'], ['#FFC23C', 'жёлтый'], ['#168A57', 'зелёный'], ['#2A6BD6', 'синий']];
const WIDTHS = [6, 14, 34], PAPER = '#FFF9EC', SIDE = 640;
function drawAsk(q) {
  let strokes = tab.get('d' + q.id) || [], color = 0, w = 1, live = null, pidr = null, t = 0, dirty = false, sure = 0, cv, cx, rect;
  const seg = (c, s, i) => {
    c.strokeStyle = c.fillStyle = INKS[s.c][0]; c.lineWidth = WIDTHS[s.w]; c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    if (i < 2) { c.arc(s.p[0], s.p[1], WIDTHS[s.w] / 2, 0, 7); c.fill(); return; }
    c.moveTo(s.p[i - 2], s.p[i - 1]); c.lineTo(s.p[i], s.p[i + 1]); c.stroke();
  };
  const redraw = () => {
    cx.fillStyle = PAPER; cx.fillRect(0, 0, SIDE, SIDE);
    for (let k = strokes.map((s) => !!s.clear).lastIndexOf(true) + 1; k < strokes.length; k++) for (let i = 0; i < strokes[k].p.length; i += 2) seg(cx, strokes[k], i);
  };
  const empty = () => !strokes.length || !!strokes[strokes.length - 1].clear;
  const png = () => {
    let u = cv.toDataURL('image/png');
    for (const side of [480, 360, 240]) {
      if (u.length <= 195000) break;
      const c = document.createElement('canvas'); c.width = c.height = side;
      c.getContext('2d').drawImage(cv, 0, 0, side, side);
      u = c.toDataURL('image/png');
    }
    return u;
  };
  const draft = () => { clearTimeout(t); t = 0; dirty = false; if (!answered(q)) C.send({ t: 'draft', qid: q.id, v: empty() ? '' : png() }); };
  const changed = () => { dirty = true; clearTimeout(t); t = setTimeout(draft, 1000); tab.set('d' + q.id, strokes); buttons(); };
  const buttons = () => {
    app.querySelector('[data-a=undo]').disabled = !strokes.length;
    app.querySelector('[data-a=wipe]').disabled = empty();
    const b = app.querySelector('[data-a=ok]');
    b.disabled = empty(); put(b, sure ? 'Точно всё? Нажми ещё раз' : 'Готово');
  };
  const pt = (e) => [Math.round((e.clientX - rect.left) / rect.width * SIDE), Math.round((e.clientY - rect.top) / rect.height * SIDE)];
  const end = (e) => { if (e.pointerId !== pidr) return; pidr = null; if (live) { live = null; changed(); } };
  return {
    cls: 'ask draw',
    html: `${qhead(q)}<div class="paper"><canvas width="${SIDE}" height="${SIDE}" aria-label="Холст"></canvas></div>
      <div class="inks">${INKS.map(([c, n], i) => `<button data-a="ink" data-i="${i}" style="--c:${c}" aria-label="${n}"></button>`).join('')}</div>
      <div class="tools">${WIDTHS.map((_, i) => `<button data-a="w" data-i="${i}" aria-label="Толщина ${i + 1}"><i style="--d:${[6, 13, 24][i]}px"></i></button>`).join('')}<button class="tx" data-a="undo">Отмена</button><button class="tx" data-a="wipe">Очистить</button></div>
      <button class="btn btn-main" data-a="ok">Готово</button>`,
    init(r) {
      cv = r.querySelector('canvas'); cx = cv.getContext('2d');
      redraw();
      cv.addEventListener('pointerdown', (e) => {
        if (pidr != null || answered(q)) return;
        e.preventDefault();
        pidr = e.pointerId; try { cv.setPointerCapture(pidr); } catch {}
        rect = cv.getBoundingClientRect(); sure = 0;
        live = { c: color, w, p: pt(e) }; strokes.push(live); seg(cx, live, 0);
      });
      cv.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pidr || !live) return;
        const ev = e.getCoalescedEvents?.() || [];
        for (const x of ev.length ? ev : [e]) {
          const [a, b] = pt(x), n = live.p.length;
          if (Math.hypot(a - live.p[n - 2], b - live.p[n - 1]) < 2) continue;
          live.p.push(a, b); seg(cx, live, n);
        }
      });
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(n, end);
      this.pal(); buttons();
      if (!empty()) draft();
    },
    pal() { app.querySelectorAll('.inks button').forEach((b, i) => b.classList.toggle('on', i === color)); app.querySelectorAll('.tools [data-a=w]').forEach((b, i) => b.classList.toggle('on', i === w)); },
    tick(l) { if (l != null && l < 1300 && (dirty || live)) draft(); if (sure && performance.now() - sure > 3000) { sure = 0; buttons(); } },
    off() { clearTimeout(t); },
    acts: {
      ink(el) { color = +el.dataset.i; buzz(6); cur.pal(); },
      w(el) { w = +el.dataset.i; buzz(6); cur.pal(); },
      undo() { strokes.pop(); redraw(); changed(); },
      wipe() { strokes.push({ clear: true }); redraw(); changed(); },
      ok() { if (!sure) { sure = performance.now(); buttons(); return; } clearTimeout(t); submit('ans', png()); },
    },
  };
}

// ---------- тапалка ----------
const TEAMS = [['#CF1F48', 'Красные', '#fff'], ['#2A6BD6', 'Синие', '#fff']];
const ready = (l) => (l == null ? '' : l > 0 ? String(Math.max(1, Math.ceil(l / 1000))) : '');
function tug(q) {
  const team = q.teams?.[S.me.id] ?? 0;
  let n = 0, all = 0, t = 0;
  const flush = () => { t = 0; if (n) { C.send({ t: 'tap', qid: q.id, n }); n = 0; } };
  return {
    cls: 'ask tug',
    html: `<div class="tm" style="--c:${TEAMS[team][0]}">Ты за <b>${team ? 'синих, тяни вправо' : 'красных, тяни влево'}</b></div><div class="rope"><i class="r0"></i><i class="r1"></i><span class="mand">${SHAPES[3]}</span></div><button class="pad" style="--c:${TEAMS[team][0]}"><b></b><small></small></button>`,
    init(r) {
      const pad = r.querySelector('.pad');
      pad.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!S.q?.go || S.q.id !== q.id) return;
        n++; all++;
        pad.querySelector('b').textContent = all;
        pad.classList.toggle('hit'); buzz(6);
        if (!t) t = setTimeout(flush, 150);
      });
    },
    upd(r) {
      const go = S.q.go, pad = r.querySelector('.pad');
      if (go !== this.go) { this.go = go; pad.classList.toggle('go', !!go); pad.querySelector('small').textContent = go ? 'Жми! Можно двумя руками' : 'Приготовь пальцы'; pad.querySelector('b').textContent = go ? all || 'ЖМИ!' : ''; if (go) buzz(60); }
    },
    tick(l) { if (!S?.q?.go) app.querySelector('.pad b').textContent = ready(l) || '…'; },
    ontick(m) { const b = app.querySelector('.rope'); if (b) b.style.setProperty('--p', clamp(Number(m.pos) || 0, -100, 100)); },
    off() { clearTimeout(t); flush(); },
  };
}

// ---------- реакция ----------
function reaction(q) {
  let t0 = 0;
  const born = performance.now();
  return {
    cls: 'ask react',
    html: '<button class="full"><b></b><small></small></button>',
    init(r) {
      r.querySelector('.full').addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const now = performance.now();
        if (answered(q)) return;
        if (!S.q.go) { if (now - born > 1200) { buzz([40, 40, 40]); submit('ans', -1); } return; } // первые 1,2 с палец ещё с прошлого экрана
        submit('ans', Math.max(1, Math.round(now - t0)));
      });
    },
    upd(r) {
      const go = !!S.q.go;
      if (go === this.go) return;
      this.go = go;
      const b = r.querySelector('.full');
      b.classList.toggle('go', go);
      b.children[0].textContent = go ? 'ЖМИ!' : 'Жди…';
      b.children[1].textContent = go ? '' : 'Станет зелёным, сразу жми. Раньше нельзя';
      if (go) { t0 = performance.now(); requestAnimationFrame(() => { t0 = performance.now(); }); }
    },
  };
}

// ---------- чувство времени ----------
function stopwatch(q) {
  let t0 = 0;
  const s = (q.target || 0) / 1000;
  return {
    cls: 'ask watch',
    html: `<div class="qh"><h2>Останови ровно на ${num(s)} ${plural(s, 'секунде', 'секундах', 'секундах')}</h2><p>Нажми «Старт», считай про себя, нажми «Стоп»</p></div><button class="round"><b>Старт</b></button>`,
    init(r) {
      const b = r.querySelector('.round');
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const now = performance.now();
        if (S.q.go === false || answered(q)) return;
        if (!t0) { t0 = now; b.classList.add('run'); b.firstChild.textContent = 'Стоп'; r.querySelector('p').textContent = 'Считай. Цифр не будет'; buzz(20); return; }
        if (now - t0 > 350) submit('ans', Math.round(now - t0));
      });
    },
  };
}

// ---------- гирлянда ----------
function simon(q) {
  let seq = [];
  const len = q.len || 6;
  return {
    cls: 'ask simon',
    html: `<div class="qh"><h2></h2></div><div class="leds">${'<i></i>'.repeat(len)}</div><div class="pads">${ANSWER_COLORS.map((c, i) => `<button data-i="${i}" style="--c:${c};--i:${ANSWER_INK[i]}" aria-label="${ANSWER_NAMES[i]}"><span>${SHAPES[i]}</span></button>`).join('')}</div>`,
    init(r) {
      r.querySelector('.pads').addEventListener('pointerdown', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        e.preventDefault();
        if (!S.q.go || seq.length >= len) return;
        const i = +b.dataset.i;
        seq.push(i); buzz(14);
        r.querySelectorAll('.leds i')[seq.length - 1].style.background = ANSWER_COLORS[i];
        b.classList.remove('fl'); void b.offsetWidth; b.classList.add('fl');
        if (seq.length === len) setTimeout(() => submit('ans', seq), 260);
      });
    },
    upd(r) {
      const go = !!S.q.go;
      if (go === this.go) return;
      this.go = go;
      r.querySelector('.pads').classList.toggle('go', go);
      r.querySelector('h2').textContent = go ? 'Повтори по порядку' : 'Смотри на телевизор и запоминай';
      if (go) buzz(40);
    },
    tick(l) { if (S?.q?.go && l != null && l < 700 && seq.length && seq.length < len) { const v = seq; seq = Array(len); submit('ans', v); } },
  };
}

// ---------- горячий мандарин ----------
function potato(q) {
  let thrown = 0, had = null, tm = 0, buzzT = 0;
  const toss = (id) => {
    if (S.q.holder !== S.me.id || (thrown && performance.now() - thrown < 550)) return;
    thrown = performance.now(); buzz(25);
    C.send({ t: 'pass', qid: q.id, to: id });
    clearTimeout(tm);
    tm = setTimeout(() => { if (S?.q?.id === q.id && S.q.stage === 'ask' && S.q.holder === S.me.id && byId(id)?.on) C.send({ t: 'pass', qid: q.id, to: id }); setTimeout(() => { thrown = 0; if (cur?.key === 'q:' + q.id + ':ask') cur.upd(app); }, 250); }, 560);
    cur.upd(app);
  };
  return {
    cls: 'ask potato',
    html: '<div class="hot"><h1></h1><p></p></div><div class="pgrid"></div>',
    upd(r) {
      const go = !!S.q.go, h = S.q.holder, mine = go && h === S.me.id;
      if (!mine) { thrown = 0; clearTimeout(tm); }
      if (mine && had !== h) buzz([120, 60, 120]);
      had = go ? h : null;
      if (mine && !buzzT) buzzT = setInterval(() => buzz(35), 900); else if (!mine && buzzT) { clearInterval(buzzT); buzzT = 0; }
      r.classList.toggle('mine', mine); r.classList.toggle('flying', !!thrown);
      put(r.querySelector('h1'), !go ? 'Приготовься' : mine ? (thrown ? 'Летит!' : 'БРОСАЙ!') : `Мандарин: ${esc(nameOf(h))}`);
      put(r.querySelector('p'), !go ? 'Получишь мандарин: сразу кидай другому' : mine ? 'Жми на того, кому не жалко' : 'Держи телефон наготове');
      const list = S.players.filter((p) => p.on && p.id !== S.me.id && (!q.subs || S.q.subs.includes(p.id))), g = r.querySelector('.pgrid');
      layGrid(g, list.length);
      sync(g, list.map((p) => ({ k: p.id, h: pbtn(p) })));
      for (const b of g.children) { b.disabled = !mine; b.classList.toggle('has', go && b.dataset.id === h); }
    },
    off() { clearInterval(buzzT); clearTimeout(tm); },
    // pointerdown, а не click: здесь важны доли секунды
    init(r) { r.querySelector('.pgrid').addEventListener('pointerdown', (e) => { const b = e.target.closest('.pb'); if (b && !b.disabled) { e.preventDefault(); toss(b.dataset.id); } }); },
  };
}

const ASK = { choice, who: people, likely: people, number: numberAsk, quip, draw: drawAsk, tug, reaction, stopwatch, simon, potato };

// ---------- ответ принят ----------
function doneScreen(q) {
  const v = myValue(q);
  const d = {
    number: () => `<b class="mega">${num(v)}</b>${q.unit ? `<p>${esc(q.unit)}</p>` : ''}`,
    quip: () => (typeof v === 'string' ? `<div class="card quote">${esc(v)}</div>` : ''),
    draw: () => (typeof v === 'string' && v.startsWith('data:image/png') ? `<img class="pic" src="${esc(v)}" alt="Твой рисунок">` : ''),
    reaction: () => (v === -1 ? '<b class="mega">Рано!</b><p>Фальстарт. В этот раз без очков.</p>' : `<b class="mega">${num(v)} мс</b>`),
    stopwatch: () => '<p>Сколько вышло, узнаем вместе</p>',
    simon: () => (Array.isArray(v) ? `<div class="leds done">${v.map((i) => `<i style="background:${ANSWER_COLORS[i]}"></i>`).join('')}</div>` : ''),
  }[q.kind];
  return { cls: 'mid done', html: `${q.kind === 'reaction' && v === -1 ? '' : '<h1>Принято!</h1>'}${(v != null && d?.()) || ''}<p class="wait"></p>`, upd(r) { put(r.querySelector('.wait'), waitLine() + undoBtn()); } };
}

// ---------- голосование ----------
function vote(q) {
  const img = q.kind === 'draw';
  return {
    cls: 'ask vote',
    html: `${qhead(q, img ? 'Выбери лучший рисунок' : 'Что смешнее?')}<div class="${img ? 'pics' : 'quips'}">${(q.entries || []).map((e) => `<button class="ent${e.mine ? ' mine' : ''}" data-a="v" data-id="${esc(e.id)}" ${e.mine ? 'data-off' : ''}>${img ? `<img src="${esc(e.img)}" alt="Рисунок">` : `<b>${esc(e.text)}</b>`}${e.mine ? '<small>твоё</small>' : ''}</button>`).join('')}</div><p class="wait"></p>`,
    upd(r) { paintPicked(r, '.ent', (el) => el.dataset.id, q); },
    acts: { v(el) { submit('vote', el.dataset.id); } },
  };
}

// ---------- итог вопроса ----------
const GOOD = ['Точно!', 'Есть!', 'В яблочко!', 'Красиво!'], BAD = ['Мимо', 'Не в этот раз', 'Эх, почти', 'Бывает'];
function reveal(q) {
  const v = q.reveal || {}, r = S.me.result || {}, m = me(), my = S.me.id;
  const pts = r.pts ?? m?.delta ?? 0;
  const seed = String(q.id).length + (q.n || 0);
  const short = r.msg && r.msg.length <= 26; // короткую фразу сервера ставим заголовком
  const head = short ? r.msg : r.ok === true ? GOOD[seed % 4] : r.ok === false ? BAD[seed % 4] : pts > 0 ? 'Держи очки' : 'Смотри на экран';
  buzz(r.ok === true || pts > 0 ? [30, 50, 60] : 25);
  const rk = v.ranks?.findIndex((x) => x.id === my) ?? -1, mine = v.ranks?.[rk];
  const person = (id, sub) => (byId(id) ? `<div class="rp">${ball(byId(id), 52)}<span><b>${esc(nameOf(id))}</b>${sub ? `<small>${sub}</small>` : ''}</span></div>` : '');
  const fmt = (x) => (x == null ? '' : q.kind === 'stopwatch' ? sec(x) : q.kind === 'reaction' ? (x < 0 ? 'фальстарт' : `${num(x)} мс`) : q.kind === 'number' ? num(x) : '');
  const best = v.ranks?.[0], bestV = best && fmt(best.v);
  const line = (k, x) => `<div class="kv"><span>${k}</span><b>${x}</b></div>`;
  const B = {
    choice() {
      const o = q.options?.[v.correct];
      return `<div class="rc">${v.cover ? `<img src="${esc(v.cover)}" alt="">` : `<span class="sh" style="color:${ANSWER_COLORS[v.correct] || '#168A57'}">${SHAPES[v.correct] || ''}</span>`}<span><b>${esc(v.title || o || '')}</b>${v.title ? `<small>${esc(v.artist || '')}</small>` : ''}</span></div>`;
    },
    who: () => person(v.correct, esc(v.title ? `${v.artist || ''} — ${v.title}` : 'автор')),
    likely() {
      if (!v.votes) return ''; const c = {}; for (const x of Object.values(v.votes || {})) c[x] = (c[x] || 0) + 1;
      const mx = Math.max(0, ...Object.values(c)), w = v.leaders || Object.keys(c).filter((k) => c[k] === mx);
      return mx ? w.slice(0, 3).map((id) => person(id, `${mx} ${plural(mx, 'голос', 'голоса', 'голосов')}`)).join('') + (c[my] ? `<p>За тебя: ${c[my]}</p>` : '') : '<p>Никто не проголосовал</p>';
    },
    number: () => line('Правильно', `${num(v.correct)} ${esc(q.unit || '')}`) + (mine?.v != null ? line('У тебя', num(mine.v)) : '') + (best && best.id !== my ? line('Ближе всех', esc(nameOf(best.id))) : ''),
    stopwatch: () => line('Нужно', sec(q.target)) + (mine?.v != null ? line('У тебя', fmt(mine.v)) : '') + (best && best.id !== my && bestV ? line(esc(nameOf(best.id)), bestV) : ''),
    reaction: () => (mine?.v != null ? line('У тебя', fmt(mine.v)) : '') + (best && best.id !== my && bestV ? line(`Первый: ${esc(nameOf(best.id))}`, bestV) : ''),
    simon: () => { const s = Array.isArray(v.correct) ? v.correct : []; const a = Array.isArray(S.me.answer) ? S.me.answer : null; const row = (x) => `<span class="leds">${x.map((i, k) => `<i class="${a && x === a && i !== s[k] ? 'no' : ''}" style="background:${ANSWER_COLORS[i]}"></i>`).join('')}</span>`; return `<p>Было так</p>${row(s)}${a ? `<p>У тебя</p>${row(a)}` : ''}`; },
    quip: () => works(false), draw: () => works(true),
    tug: () => { return `<h2>${v.win == null ? 'Силы равны' : `Победили ${v.win ? 'синие' : 'красные'}`}</h2>` + (v.mvp || []).filter((x) => x && x !== my).map((id) => person(id, 'лучший в команде')).join(''); },
    potato: () => person(v.loser, v.loser === my ? 'отмывается от сока' : 'весь в мандарине'),
  };
  function works(img) {
    const e = v.entries || [], mw = e.find((x) => x.by === my), w = e[0];
    return (w ? `<p>Лучшее: ${esc(w.by === my ? 'твоё!' : nameOf(w.by))}</p>${img ? `<img class="pic" src="${esc(w.img)}" alt="Лучший рисунок">` : `<div class="qt">${esc(w.text)}</div>`}` : '<p>Работ не было</p>') + (mw && !/^Голосов/.test(r.msg || '') ? line('Голосов у тебя', (mw.votes || []).length) : '');
  }
  const pos = m ? place(m) : 0;
  return {
    cls: 'mid rev ' + (r.ok === true ? 'good' : ''),
    html: `<h1>${esc(head)}</h1>${pts > 0 ? `<div class="pts">+${num(pts)}</div>` : ''}${r.msg && !short ? `<p class="msg">${esc(r.msg)}</p>` : ''}<div class="card wide rcard">${B[q.kind]?.() || ''}${v.note ? `<p class="nt">${esc(v.note)}</p>` : ''}</div>${m?.score > 0 ? `<p>Ты на ${pos}-м месте</p>` : ''}`,
  };
}

// ---------- таблица и финал ----------
const sorted = () => [...S.players].sort((a, b) => b.score - a.score);
const row = (p) => `<div class="lrow${p.id === S.me.id ? ' self' : ''}"><i>${place(p)}</i>${ball(p, 34)}<b>${esc(p.name)}</b><span>${num(p.score)}</span></div>`;
function board() {
  return {
    cls: 'board',
    html: '<div class="mypos"></div><div class="ltable"></div><button class="btn btn-quiet" data-a="facts"></button>',
    upd(r) {
      const m = me(); if (!m) return;
      const pos = place(m), up = sorted().filter((p) => p.score > m.score).pop();
      put(r.querySelector('.mypos'), `${ball({ ...m, on: true }, 76)}<div><h1>${m.score > 0 ? `${pos}-е место` : 'Пока без очков'}</h1><p>${m.delta ? `+${num(m.delta)} за раунд. ` : ''}${up ? `${esc(up.name)} впереди на ${num(up.score - m.score)}` : m.score > 0 && S.players.length > 1 ? 'Выше только звезда' : ''}</p></div>`);
      sync(r.querySelector('.ltable'), sorted().map((p) => ({ k: p.id, h: row(p) })));
      const f = S.myfacts?.length || 0, b = r.querySelector('[data-a=facts]');
      b.hidden = f >= 5; put(b, f ? 'Дополнить анкету' : 'Заполнить анкету');
    },
    acts: { facts() { openSheet('facts'); } },
  };
}
function final() {
  buzz([60, 60, 60, 60, 200]);
  return {
    cls: 'mid final',
    html: '<div class="fin"></div><div class="ltable"></div>',
    upd(r) {
      const m = me(); if (!m) return;
      const pos = place(m), n = S.players.length;
      const t = pos === 1 ? ['Главный мандарин вечера', 'Корону можно слепить из фольги от шоколадки'] : pos === 2 ? ['Серебряный дождик', 'До мандарина не хватило одной дольки'] : pos === 3 ? ['Бронзовая шишка', 'Подиум есть подиум'] : pos === n ? ['Хранитель оливье', 'Зато ты ни разу не отвлёкся от стола'] : ['Крепкий бенгальский огонёк', 'Искрил весь вечер'];
      put(r.querySelector('.fin'), `${ball({ ...m, on: true }, 112)}<p class="no">${pos}-е место, ${num(m.score)}</p><h1>${t[0]}</h1><p>${t[1]}</p>`);
      sync(r.querySelector('.ltable'), sorted().map((p) => ({ k: p.id, h: row(p) })));
    },
  };
}

// ---------- соединение ----------
function start() {
  C = connect({
    hello: () => creds && { t: 'hello', role: 'phone', code: creds.code, pin: creds.pin, pid },
    onState(s) {
      stateAt = performance.now();
      S = s; joining = joining && !s.me;
      frozen = s.paused && s.left != null ? s.left : null;
      deadline = s.left != null && !s.paused ? stateAt + s.left : 0;
      if (s.me && creds) { const l = store.get('mo_last'); if (l?.code !== creds.code || l?.pin !== creds.pin) store.set('mo_last', { code: creds.code, pin: creds.pin, at: Date.now() }); }
      if (sent.size > 40) sent.delete(sent.keys().next().value);
      render();
    },
    onTick(m) { cur?.ontick?.(m); },
    onStatus(s) { status = s; if (S) $('net').hidden = s !== 'lost'; else if (s === 'lost') { slow = true; render(); } },
    onErr(e) {
      joining = false;
      if (e === 'busy') { toast('Этот игрок сейчас на связи с другого телефона'); return; }
      if (e === 'name') { ob = null; toast('Такое имя не подходит. Попробуй другое'); render(); return; }
      if (e === 'noroom') { const auto = creds?.auto; store.set('mo_last', null); leave(auto ? 'Прошлая комната уже закрыта' : 'Такой комнаты нет. Сверь код с телевизором'); }
      else if (e === 'badpin') leave('Пароль не подошёл. Он под кодом на телевизоре', creds?.code);
      else if (FATAL[e]) { fatal = e; S = null; sheet = null; if (e === 'kicked') store.set('mo_last', null); render(); }
    },
  });
}

// ---------- мелочи браузера ----------
for (const n of ['gesturestart', 'contextmenu']) document.addEventListener(n, (e) => { if (n !== 'contextmenu' || !e.target.closest?.('input,textarea,a')) e.preventDefault(); }, { passive: false });
// iOS: быстрые тапы по игровым поверхностям не должны зумить и выделять
document.addEventListener('touchstart', (e) => { if (e.target.closest?.('.pad,.full,.round,.pads,canvas')) e.preventDefault(); }, { passive: false });
let lock = null;
async function wake() { if (lock || document.hidden) return; try { lock = await navigator.wakeLock?.request('screen') || null; lock?.addEventListener('release', () => { lock = null; }); } catch { lock = null; } }
document.addEventListener('pointerup', wake);
document.addEventListener('visibilitychange', () => { C?.send({ t: 'away', on: document.hidden }); if (!document.hidden) wake(); else stopAudio(); });

const url = new URLSearchParams(location.search);
const qr = cleanCode(url.get('r')), last = store.get('mo_last');
if (qr.length === 4) enter(qr, String(url.get('p') || (last?.code === qr ? last.pin : '')).replace(/\D/g, '').slice(0, 4));
else if (last?.code && Date.now() - last.at < 12 * 3600e3) { enter(last.code, last.pin); creds.auto = true; }
else render();
