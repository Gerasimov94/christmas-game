// Собирает content/tracks.json: превью из iTunes (LIST) + ролики YouTube (YT). Добавь строку и запусти `npm run tracks`.
// Уже найденное не ищется заново и не теряется. Перепроверить всё: `npm run tracks -- --fresh`.
// LIST: группа|артист|название|другие написания артиста|другие написания названия (через запятую)
import fs from 'fs'
const LIST = `
ny|ABBA|Happy New Year
ny|Wham!|Last Christmas
ny|Mariah Carey|All I Want for Christmas Is You
ny|Дискотека Авария|Новогодняя|Diskoteka Avariya
ny|Людмила Гурченко|Пять минут|Gurchenko|Pyat Minut,5 минут,Песенка о хорошем настроении
ny|Лариса Долина|Три белых коня|Dolina|Tri belykh konya,Tri Belyh Konya
ny|Bobby Helms|Jingle Bell Rock
ny|Dean Martin|Let It Snow
ny|José Feliciano|Feliz Navidad
ny|Brenda Lee|Rockin' Around the Christmas Tree
ny|Frank Sinatra|Jingle Bells
ny|Chris Rea|Driving Home for Christmas
ny|Michael Bublé|It's Beginning to Look a Lot Like Christmas
ny|John Lennon|Happy Xmas (War Is Over)
ny|Paul McCartney|Wonderful Christmastime
ny|Andy Williams|It's the Most Wonderful Time of the Year
ny|Ariana Grande|Santa Tell Me
ny|Sia|Snowman
ny|Kelly Clarkson|Underneath the Tree
ny|Boney M.|Mary's Boy Child
ny|Eartha Kitt|Santa Baby
ny|Melanie Thornton|Wonderful Dream (Holidays Are Coming)
ny|Майя Кристалинская|А снег идёт|Kristalinskaya|A sneg idet
ny|Нина Бродская|Звенит январская вьюга|Brodskaya|Zvenit yanvarskaya vyuga
ny|Валентина Толкунова|Кабы не было зимы|Tolkunova|Kaby ne bylo zimy
ny|Иванушки International|Снегири|Ivanushki
ny|Филипп Киркоров|Снег|Kirkorov
ny|Верка Сердючка|Ёлки|Verka Serduchka,Serduchka|Elki,Yolki
ny|Верка Сердючка|Новогодняя|Verka Serduchka,Serduchka
ny|Band Aid|Do They Know It's Christmas?
ny|Сергей Никитин|Никого не будет в доме|Nikitin|Nikogo ne budet v dome
ny|Аида Ведищева|Песенка о медведях|Vedishcheva,Vedischeva|Где-то на белом свете
ru|Руки Вверх|18 мне уже|Ruki Vverh
ru|Руки Вверх|Крошка моя|Ruki Vverh
ru|t.A.T.u.|Нас не догонят
ru|Звери|Районы-кварталы|Zveri
ru|Сплин|Выхода нет|Splean
ru|Земфира|Искала|Zemfira
ru|Мумий Тролль|Владивосток 2000|Mumiy Troll
ru|Кино|Группа крови|Kino
ru|Верка Сердючка|Всё будет хорошо|Verka Serduchka,Serduchka|Vse budet horosho,Хорошо
ru|Алла Пугачёва|Миллион алых роз|Alla Pugacheva
ru|Иванушки International|Тучи|Ivanushki
ru|Hi-Fi|Не дано
ru|SEREBRO|Мало тебя
ru|Макс Корж|Малиновый закат|Max Korzh
ru|Би-2|Полковнику никто не пишет|Bi-2
ru|Король и Шут|Кукла колдуна|Korol i Shut
ru|Дима Билан|Невозможное возможно|Dima Bilan
ru|Quest Pistols|Я устал
ru|Little Big|Skibidi
ru|Zivert|Life
ru|Грибы|Тает лёд|Griby
ru|Монеточка|Каждый раз|Monetochka
ru|Артур Пирожков|Зацепила|Arthur Pirozhkov
ru|Технология|Нажми на кнопку|Tehnologia
ru|Комбинация|Бухгалтер|Kombinaciya
world|Queen|Don't Stop Me Now
world|a-ha|Take On Me
world|Eurythmics|Sweet Dreams
world|Backstreet Boys|Everybody
world|Britney Spears|Toxic
world|Daft Punk|Get Lucky
world|PSY|Gangnam Style
world|Luis Fonsi|Despacito
world|Nirvana|Smells Like Teen Spirit
world|Eminem|Lose Yourself
world|Rick Astley|Never Gonna Give You Up
world|Bon Jovi|It's My Life
world|Gorillaz|Feel Good Inc.
world|Haddaway|What Is Love||What Is Love (7" Mix)
world|O-Zone|Dragostea Din Tei
world|Beyoncé|Crazy In Love
world|The Weeknd|Blinding Lights
world|Eiffel 65|Blue (Da Ba Dee)
world|Boney M.|Rasputin
world|Lady Gaga|Bad Romance
world|Modern Talking|You're My Heart, You're My Soul
world|Survivor|Eye of the Tiger
world|Spice Girls|Wannabe
world|Scorpions|Wind of Change
`.trim().split('\n').map(l => l.split('|'))
// YT: группа|артист|название|id видео|с какой секунды играть. Для песен, которых нет в iTunes
const YT = `
ny|Лариса Долина|Три белых коня|eRB45a3gCb4|28
ny|Ольга Рождественская|Песенка о снежинке|EaOu9c_WR7c|5
ny|Валентина Толкунова|Кабы не было зимы|SSDbxTteIVw|8
`.trim().split('\n').filter(Boolean).map(l => l.split('|'))

const FILE = new URL('../content/tracks.json', import.meta.url)
const fresh = process.argv.includes('--fresh')
const norm = s => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zа-я0-9]/g, '')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const key = (artist, title) => norm(artist + title)
const bad = /karaoke|tribute|cover|remix|\blive\b|instrumental|made famous|in the style|караоке|ремикс|кавер|концерт|минус|\bmix\b|sped|slowed|nightcore|8-bit/i

const old = new Map()
try { for (const x of JSON.parse(fs.readFileSync(FILE, 'utf8'))) old.set(key(x.artist, x.title), x) } catch {}
const found = new Map(), miss = []
// Порядок как в LIST, затем YT. Не найденное сейчас, но бывшее в файле, остаётся
const save = () => {
  const out = [], used = new Set()
  for (const [g, artist, title] of [...LIST, ...YT]) {
    const k = key(artist, title)
    const x = found.get(k) || old.get(k)
    if (x && !used.has(k)) { used.add(k); out.push({ ...x, g, artist, title }) }
  }
  fs.writeFileSync(FILE, JSON.stringify(out, null, 1))
  return out
}
async function search(term, country) {
  for (let i = 0; i < 4; i++) {
    await sleep(3100) // лимит iTunes — около 20 запросов в минуту
    try {
      const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'song', limit: 50, country })}`, { signal: AbortSignal.timeout(15000) })
      if (res.ok) return (await res.json()).results.filter(x => x.previewUrl)
    } catch {}
    await sleep(15000 * (i + 1))
  }
  return []
}
for (const [g, artist, title, altA = '', altT = ''] of LIST) {
  const k = key(artist, title)
  if (!fresh && old.get(k)?.audio) continue
  const artists = [artist, ...altA.split(',')].filter(Boolean).map(norm)
  const titles = [title, ...altT.split(',')].filter(Boolean).map(norm)
  const ok = x => artists.some(a => norm(x.artistName).includes(a)) && titles.some(t => norm(x.trackName).startsWith(t)) &&
    // написание, явно указанное в LIST, фильтром ремиксов не режем
    (titles.slice(1).includes(norm(x.trackName)) || !bad.test(x.trackName + ' ' + x.collectionName))
  let hit
  for (const c of ['US', 'KZ', 'RU']) {
    const all = (await search(artist + ' ' + title, c)).filter(ok)
    // точное совпадение названия лучше, чем «(Naughty Version)» и подобное
    if ((hit = all.find(x => titles.includes(norm(x.trackName))) || all[0])) break
  }
  if (!hit) { miss.push(artist + ' — ' + title); console.log('НЕТ', artist, '—', title); continue }
  found.set(k, { g, artist, title, audio: hit.previewUrl, cover: hit.artworkUrl100.replace('100x100', '600x600') })
  console.log('ok ', artist, '—', title, ' <= ', hit.artistName, '—', hit.trackName, '|', hit.collectionName, (hit.releaseDate || '').slice(0, 4), Math.round(hit.trackTimeMillis / 1000) + 'с')
  save()
}
for (const [g, artist, title, id, start] of YT) {
  const k = key(artist, title), prev = found.get(k) || old.get(k) || {}
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`)
    if (!res.ok) { miss.push(`YouTube ${id}: ${res.status}`); if (prev.yt === id) { delete prev.yt; delete prev.start; if (!prev.audio) { old.delete(k); found.delete(k) } } continue }
    console.log('yt ', artist, '—', title, ' <= ', (await res.json()).title)
  } catch { continue } // нет сети — оставляем как было
  found.set(k, { ...prev, g, artist, title, yt: id, start: +start, cover: prev.cover || `https://i.ytimg.com/vi/${id}/hqdefault.jpg` })
}
const out = save()
const by = {}
for (const x of out) by[x.g] = (by[x.g] || 0) + 1
console.log(out.length, 'треков', by, 'нет:', miss)
