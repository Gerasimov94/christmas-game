import fs from 'node:fs'
import * as C from '../content/content.js'

const str = x => typeof x === 'string' && x.trim() !== ''
function list(name, ok) {
  const src = Array.isArray(C[name]) ? C[name] : []
  const good = src.filter(x => { try { return ok(x) } catch { return false } })
  if (good.length < src.length || !good.length) console.warn(`[content] ${name}: годных ${good.length} из ${src.length}`)
  return good
}

export const FACT_PROMPTS = list('FACT_PROMPTS', str)
export const TRIVIA = list('TRIVIA', q => str(q[0]) && new Set([q[1], ...q[2]].map(String)).size === 4)
export const NUMBERS = list('NUMBERS', q => str(q[0]) && Number.isFinite(q[1]))
export const LIKELY = list('LIKELY', str)
export const QUIPS = list('QUIPS', str)
export const DRAWS = list('DRAWS', str)

let tracks = []
try { tracks = JSON.parse(fs.readFileSync(new URL('../content/tracks.json', import.meta.url), 'utf8')) } catch (e) { console.warn('[content] tracks.json:', e.message) }
export const TRACKS = (Array.isArray(tracks) ? tracks : []).filter(t => t && str(t.g) && str(t.artist) && str(t.title) && (str(t.audio) || str(t.yt)))

// kind + количество вопросов short/full; порядок = порядок по умолчанию
export const META = {
  music: ['choice', 20, 20], who: ['who', 5, 8], tug: ['tug', 1, 2], likely: ['likely', 4, 6],
  stopwatch: ['stopwatch', 2, 3], draw: ['draw', 1, 2], mytrack: ['who', 4, 8], trivia: ['choice', 10, 10],
  potato: ['potato', 2, 3], quip: ['quip', 1, 3], simon: ['simon', 1, 2], reaction: ['reaction', 2, 3], number: ['number', 3, 5],
}
const FALLBACK = {
  music: ['Угадай мелодию', 'Слушай и выбирай песню. Чем быстрее, тем больше очков.'],
  who: ['Кто это?', 'На экране факт из анкеты. Угадай, про кого он.'],
  tug: ['Битва за мандарин', 'Две команды тянут мандарин. Тапай как можно быстрее!'],
  likely: ['Кто из нас…', 'Голосуй, как большинство, и получишь очки.'],
  stopwatch: ['Чувство времени', 'Останови невидимый секундомер вовремя.'],
  draw: ['Рисовалка', 'Нарисуй тему за минуту, потом голосуем за лучший шедевр.'],
  mytrack: ['Чей трек?', 'Играет чья-то песня вечера. Угадай чья.'],
  trivia: ['Новогодний квиз', 'Четыре варианта, верный один. Быстрее — больше очков.'],
  potato: ['Горячий мандарин', 'Перебрось мандарин, пока не взорвался!'],
  quip: ['Отмазки', 'Придумай смешной ответ и голосуй за лучший.'],
  simon: ['Гирлянда', 'Запомни, как мигала гирлянда, и повтори.'],
  reaction: ['Реакция', 'Жди зелёный и жми. Раньше времени — ноль.'],
  number: ['Кто ближе', 'Назови число. Чем ближе, тем больше очков.'],
}
export const CATALOG = Object.keys(META).map(id => {
  const r = C.ROUNDS?.[id]
  return { id, title: str(r?.title) ? r.title : FALLBACK[id][0], how: str(r?.how) ? r.how : FALLBACK[id][1] }
})
