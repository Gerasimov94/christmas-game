/**
 * Все таймеры комнаты. clear() вызывается при каждой смене стадии, поэтому
 * таймер старого вопроса физически не может сработать на новом.
 * Таймер, созданный на паузе, рождается замороженным.
 */
export class Timers {
  constructor(onError) {
    this.set = new Set()
    this.paused = false
    this.onError = onError
  }
  after(ms, fn, extra = {}) {
    const t = { left: Math.max(0, ms), fn, h: null, at: 0, grace: 0, ...extra }
    t.total = t.left - t.grace
    this.set.add(t)
    if (!this.paused) this.arm(t)
    return t
  }
  arm(t) {
    t.at = performance.now()
    t.h = setTimeout(() => {
      if (!this.set.delete(t)) return
      try { t.fn() } catch (e) { this.onError(e) }
    }, t.left)
  }
  /** Сколько осталось игроку (без скрытой форы на доставку последних ответов) */
  left(t) {
    const l = t.h ? t.left - (performance.now() - t.at) : t.left
    return Math.max(0, Math.round(l - t.grace))
  }
  pause() {
    if (this.paused) return
    this.paused = true
    for (const t of this.set) {
      clearTimeout(t.h)
      if (t.h) t.left = Math.max(0, t.left - (performance.now() - t.at))
      t.h = null
    }
  }
  resume() {
    if (!this.paused) return
    this.paused = false
    for (const t of this.set) this.arm(t)
  }
  clear() {
    for (const t of this.set) clearTimeout(t.h)
    this.set.clear()
  }
}
