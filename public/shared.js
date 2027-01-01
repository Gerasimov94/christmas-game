// Общее для ТВ и телефона. Контракт — SPEC.md, раздел «Дизайн».
export const HUES = [
  '#E5323B', '#FF7A1A', '#FFC23C', '#B4CF2E', '#3BA54A', '#0E7C66', '#2FC4B2', '#5BB8F2',
  '#2B63D9', '#1B2C78', '#7B4FD0', '#C08FF0', '#F25FA6', '#93103F', '#8A5A34', '#8C99A5',
];

// Ответы и цвета гирлянды: 0 звезда, 1 шар, 2 ёлка, 3 мандарин
export const ANSWER_COLORS = ['#CF1F48', '#2A6BD6', '#168A57', '#FF9420'];
export const ANSWER_INK = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#1C1410']; // цвет текста поверх ANSWER_COLORS
export const ANSWER_NAMES = ['звезда', 'шар', 'ёлка', 'мандарин'];

// Рисуются через currentColor, размер задаёт контейнер (width/height 100%)
const svg = (body) => `<svg class="shape" viewBox="0 0 100 100" aria-hidden="true" fill="currentColor">${body}</svg>`;
export const SHAPES = [
  svg('<path d="M50 5l13.2 29.6 32.2 3.4-24.1 21.6 6.8 31.7L50 75.1 21.9 91.3l6.8-31.7L4.6 38l32.2-3.4z"/>'),
  svg('<rect x="40" y="5" width="20" height="17" rx="4"/><circle cx="50" cy="59" r="37"/><path d="M27 57a24 24 0 0 1 20-22" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="7" stroke-linecap="round"/>'),
  svg('<path d="M50 4l23 29H62l19 25H67l23 27H57v11H43V85H10l23-27H19l19-25H27z"/>'),
  svg('<ellipse cx="50" cy="59" rx="42" ry="36"/><path d="M50 25C49 10 60 3 78 5c0 13-11 21-28 20z"/><path d="M50 25C46 17 40 14 31 15" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><circle cx="30" cy="54" r="4" fill="#fff" fill-opacity=".55"/><circle cx="42" cy="45" r="3" fill="#fff" fill-opacity=".55"/>'),
];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Ёлочный шар игрока. size: число (px) или строка с единицами ('4rem'). */
export function ball(player, size = 48) {
  const p = player || {};
  const hue = ((Number(p.hue) || 0) % 16 + 16) % 16;
  const s = typeof size === 'number' ? `${size}px` : esc(size);
  return `<span class="ball${hue % 2 ? ' ball-band' : ''}${p.on === false ? ' ball-off' : ''}" style="--c:${HUES[hue]};--s:${s}" aria-hidden="true"><span class="ball-e">${esc(p.emoji || '🎄')}</span></span>`;
}

const FATAL = new Set(['noroom', 'badpin', 'kicked', 'toomany', 'full']);
const QUEUED = new Set(['join', 'facts', 'track', 'ans', 'draft', 'vote']);

/**
 * Сокет с автопереподключением.
 * hello    — объект или функция → объект (вызывается при каждом подключении; null = пока не подключаться)
 * onStatus — 'open' | 'lost' ('lost' приходит, только если связи нет дольше 0,8 с)
 * После err noroom/badpin/kicked/toomany/full само не переподключается: вызови reconnect().
 * → { send(msg) → bool, reconnect(), close() }
 */
export function connect({ hello, onState, onTick, onErr, onStatus }) {
  let ws = null, tries = 0, stopped = false, status = '', retryT = 0, lostT = 0, openT = 0, hiddenAt = 0, heardAt = 0, pingAt = 0, beatAt = Date.now(), queue = [];

  const setStatus = (s) => { if (s !== status) { status = s; onStatus?.(s); } };
  const down = () => { if (!lostT) lostT = setTimeout(() => setStatus('lost'), 800); };

  function drop() {
    clearTimeout(retryT); clearTimeout(openT);
    const old = ws; ws = null;
    if (old) { old.onopen = old.onmessage = old.onclose = old.onerror = null; try { old.close(); } catch {} }
  }

  function retry() {
    drop();
    if (stopped) return;
    down();
    retryT = setTimeout(open, Math.min(4000, 250 * 2 ** tries++) + Math.random() * 250);
  }

  function open() {
    drop();
    const first = typeof hello === 'function' ? hello() : hello;
    if (!first) return;
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); } catch { return retry(); }
    pingAt = 0;
    openT = setTimeout(retry, 6000); // рукопожатие зависло
    ws.onopen = () => {
      // Таймер openT продолжает идти: соединение могло открыться и тут же заглохнуть
      heardAt = Date.now(); pingAt = 0;
      ws.send(JSON.stringify(first));
      const now = Date.now();
      const list = queue; queue = [];
      for (const it of list) if (now - it.at < 15000) ws.send(it.m);
    };
    ws.onmessage = (e) => {
      clearTimeout(openT); heardAt = Date.now(); pingAt = 0;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'state') {
        tries = 0; clearTimeout(lostT); lostT = 0; setStatus('open');
        onState?.(m);
      } else if (m.t === 'tick') onTick?.(m);
      else if (m.t === 'err') {
        clearTimeout(lostT); lostT = 0;
        if (FATAL.has(m.e)) { stopped = true; drop(); queue = []; }
        onErr?.(m.e);
      }
    };
    ws.onclose = ws.onerror = retry;
  }

  function reconnect() { stopped = false; tries = 0; open(); }

  // Уснувший телефон держит мёртвый сокет, не зная об этом: после сна подключаемся заново
  const wake = () => { if (!stopped) { tries = 0; down(); open(); } };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (ws?.readyState !== 1 || Date.now() - hiddenAt > 3000) wake();
    else probe();
  });
  addEventListener('online', wake);
  addEventListener('pageshow', (e) => { if (e.persisted) wake(); });

  // Браузер не всегда сообщает, что страница проснулась, а мёртвый сокет может часами выглядеть открытым.
  // Поэтому сами спрашиваем сервер «ты тут?» и переподключаемся, если он молчит
  const ping = () => { if (ws?.readyState === 1 && !pingAt) { pingAt = Date.now(); ws.send('{"t":"ping"}'); } };
  function probe() { if (!stopped && Date.now() - heardAt > 1000) ping(); }
  setInterval(() => {
    const now = Date.now(), slept = now - beatAt > 5000; // таймеры стояли: телефон спал
    beatAt = now;
    if (stopped || document.hidden || !ws) return;
    if (slept || (pingAt && now - pingAt > 3000)) return wake();
    if (now - heardAt > 4000) ping();
  }, 1000);
  for (const n of ['focus', 'pageshow', 'pointerdown']) addEventListener(n, probe, { passive: true });
  document.addEventListener('resume', wake);

  open();
  return {
    send(msg) {
      const m = JSON.stringify(msg);
      if (ws?.readyState === 1) { ws.send(m); return true; }
      if (QUEUED.has(msg.t) && !stopped) {
        queue = queue.filter((q) => q.t !== msg.t);
        queue.push({ t: msg.t, m, at: Date.now() });
      }
      return false;
    },
    reconnect,
    close() { stopped = true; clearTimeout(lostT); lostT = 0; drop(); },
  };
}
