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
ny|Иванушки International|Снегири|Ivanushki
ny|Филипп Киркоров|Снег|Kirkorov
ny|Верка Сердючка|Ёлки|Verka Serduchka,Serduchka|Elki,Yolki
ny|Верка Сердючка|Новогодняя|Verka Serduchka,Serduchka
ny|Band Aid|Do They Know It's Christmas?
ny|Аида Ведищева|Песенка о медведях|Vedishcheva,Vedischeva|Где-то на белом свете
ny|Nat King Cole|The Christmas Song
ny|Bing Crosby|White Christmas
ny|Elvis Presley|Blue Christmas
ny|Gene Autry|Rudolph the Red-Nosed Reindeer
ny|Burl Ives|A Holly Jolly Christmas
ny|Slade|Merry Xmas Everybody
ny|Shakin' Stevens|Merry Christmas Everyone
ny|Wizzard|I Wish It Could Be Christmas Everyday
ny|The Pogues|Fairytale of New York
ny|Justin Bieber|Mistletoe
ny|Darlene Love|Christmas (Baby Please Come Home)
ny|The Ronettes|Sleigh Ride
ny|Elton John|Step Into Christmas
ny|East 17|Stay Another Day
ny|Coldplay|Christmas Lights
ny|Ed Sheeran|Merry Christmas
ny|Katy Perry|Cozy Little Christmas
ny|Trans-Siberian Orchestra|Christmas Eve / Sarajevo 12/24
ny|Boney M.|Feliz Navidad
ny|Boney M.|Little Drummer Boy
ny|Chuck Berry|Run Rudolph Run
ny|Britney Spears|My Only Wish (This Year)
ny|*NSYNC|Merry Christmas, Happy Holidays
ny|Destiny's Child|8 Days of Christmas
ny|Mariah Carey|Oh Santa!
ny|Mariah Carey|Christmas (Baby Please Come Home)
ny|Ariana Grande|December
ny|Ariana Grande|Last Christmas
ny|Sia|Candy Cane Lane
ny|Sia|Santa's Coming for Us
ny|Taylor Swift|Christmas Tree Farm
ny|Jonas Brothers|Like It's Christmas
ny|Gwen Stefani|You Make It Feel Like Christmas
ny|Lady Gaga|Christmas Tree
ny|Leona Lewis|One More Sleep
ny|Michael Bublé|Holly Jolly Christmas
ny|Michael Bublé|Santa Claus Is Coming to Town
ny|Michael Bublé|Have Yourself a Merry Little Christmas
ny|Donny Hathaway|This Christmas
ny|Chris Brown|This Christmas
ny|Stevie Wonder|What Christmas Means to Me
ny|Boyz II Men|Let It Snow
ny|TLC|Sleigh Ride
ny|Run-D.M.C.|Christmas in Hollis
ny|Whitney Houston|Do You Hear What I Hear?
ny|Backstreet Boys|Christmas Time
ny|Christina Aguilera|The Christmas Song
ny|Céline Dion|O Holy Night
ny|The Darkness|Christmas Time (Don't Let the Bells End)
ny|Pentatonix|Carol of the Bells
ny|Kylie Minogue|Santa Baby
ny|Madonna|Santa Baby
ny|John Legend|Bring Me Love
ny|Dan + Shay|Officially Christmas
ny|Meghan Trainor|My Kind of Present
ny|Cher|DJ Play a Christmas Song
ny|The Waitresses|Christmas Wrapping
ny|Queen|Thank God It's Christmas
ny|Bryan Adams|Christmas Time
ny|Dean Martin|Baby, It's Cold Outside
ny|Frank Sinatra|Santa Claus Is Comin' to Town
ny|U2|New Year's Day
ru|Руки Вверх|18 мне уже|Ruki Vverh
ru|Руки Вверх|Крошка моя|Ruki Vverh
ru|Руки Вверх|Он тебя целует|Ruki Vverh
ru|t.A.T.u.|Нас не догонят
ru|t.A.T.u.|Я сошла с ума
ru|Верка Сердючка|Всё будет хорошо|Verka Serduchka,Serduchka|Vse budet horosho,Хорошо
ru|Алла Пугачёва|Миллион алых роз|Alla Pugacheva
ru|Иванушки International|Тучи|Ivanushki
ru|Иванушки International|Тополиный пух|Ivanushki
ru|Hi-Fi|Не дано
ru|SEREBRO|Мало тебя
ru|Дима Билан|Невозможное возможно|Dima Bilan
ru|Quest Pistols|Я устал
ru|Zivert|Life
ru|Zivert|Beverly Hills
ru|Грибы|Тает лёд|Griby
ru|Артур Пирожков|Зацепила|Arthur Pirozhkov
ru|Комбинация|Бухгалтер|Kombinaciya
ru|Cream Soda|Плачу на техно
ru|Ёлка|Прованс|Yolka,Elka
ru|МакSим|Знаешь ли ты|Maksim,Максим
ru|Глюк'oZa|Невеста|Глюкоза,Gluk'oza,Glukoza
ru|Блестящие|Чао, бамбина|Blestyashchie,Blestyaschie
ru|Демо|Солнышко|Demo
ru|Наташа Королёва|Маленькая страна|Natasha Koroleva,Королева
ru|Руки Вверх|Алёшка|Ruki Vverh
ru|Дима Билан|Молния|Dima Bilan
ru|Дима Билан|Believe|Dima Bilan
ru|Алла Пугачёва|Позови меня с собой|Alla Pugacheva
ru|Алла Пугачёва|Айсберг|Alla Pugacheva
ru|Кристина Орбакайте|Перелётная птица|Orbakaite
ru|Валерий Меладзе|Салют, Вера|Meladze
ru|Валерий Меладзе|Сэра|Meladze
ru|Глюк'oZa|Танцуй, Россия|Глюкоза,Gluk'oza,Glukoza
ru|ВИА Гра|Попытка №5|VIA Gra,Nu Virgos|Попытка номер 5
ru|Градусы|Режиссёр|Gradusy
ru|Нюша|Выбирать чудо|Nyusha
ru|МакSим|Трудный возраст|Maksim,Максим
ru|Время и Стекло|Имя 505|Vremya i Steklo
ru|Ирина Аллегрова|Угонщица|Allegrova
ru|Дискотека Авария|Небо|Diskoteka Avariya
ru|Loboda|Твои глаза|LOBODA
ru|Quest Pistols|Белая стрекоза любви
ru|Фабрика|Про любовь|Fabrika
ru|Банд'Эрос|Коламбия Пикчерз не представляет|Band'Eros,Банд Эрос
ru|Отпетые мошенники|Люби меня, люби|Otpetye Moshenniki
ru|Little Big|Uno
world|a-ha|Take On Me
world|Eurythmics|Sweet Dreams
world|Backstreet Boys|Everybody
world|Britney Spears|Toxic
world|Daft Punk|Get Lucky
world|PSY|Gangnam Style
world|Luis Fonsi|Despacito
world|Eminem|Lose Yourself
world|Rick Astley|Never Gonna Give You Up
world|Bon Jovi|It's My Life
world|Gorillaz|Feel Good Inc.
world|Haddaway|What Is Love||What Is Love (7" Mix)
world|O-Zone|Dragostea Din Tei
world|Beyoncé|Crazy In Love
world|The Weeknd|Blinding Lights
world|Eiffel 65|Blue (Da Ba Dee)
world|Lady Gaga|Bad Romance
world|Modern Talking|You're My Heart, You're My Soul
world|Survivor|Eye of the Tiger
world|Spice Girls|Wannabe
world|Scorpions|Wind of Change
world|Queen|I Want to Break Free
world|Michael Jackson|Billie Jean
world|Michael Jackson|Beat It
world|Madonna|Hung Up
world|Madonna|La Isla Bonita
world|Madonna|Like a Prayer
world|Whitney Houston|I Will Always Love You
world|Whitney Houston|I Wanna Dance with Somebody
world|Celine Dion|My Heart Will Go On|Céline Dion
world|Britney Spears|...Baby One More Time
world|Britney Spears|Oops!... I Did It Again
world|Backstreet Boys|I Want It That Way
world|*NSYNC|Bye Bye Bye
world|Shakira|Hips Don't Lie
world|Shakira|Whenever, Wherever
world|Rihanna|Umbrella
world|Rihanna|Diamonds
world|Rihanna|Don't Stop the Music
world|Rihanna|We Found Love
world|Lady Gaga|Poker Face
world|Katy Perry|Firework
world|Katy Perry|I Kissed a Girl
world|Adele|Rolling in the Deep
world|Adele|Someone Like You
world|Ed Sheeran|Shape of You
world|Ed Sheeran|Perfect
world|Bruno Mars|Just the Way You Are
world|Mark Ronson|Uptown Funk
world|ROSÉ|APT.
world|Billie Eilish|bad guy
world|Dua Lipa|Levitating
world|Dua Lipa|New Rules
world|Miley Cyrus|Flowers
world|Pharrell Williams|Happy
world|Maroon 5|Sugar
world|Maroon 5|Moves Like Jagger
world|Coldplay|Viva la Vida
world|Imagine Dragons|Believer
world|Linkin Park|In the End
world|Europe|The Final Countdown
world|Los del Río|Macarena
world|Las Ketchup|The Ketchup Song
world|Aqua|Barbie Girl
world|Vengaboys|Boom, Boom, Boom, Boom!!
world|Ricky Martin|Livin' la Vida Loca
world|Gala|Freed from Desire
world|Avicii|Wake Me Up
world|David Guetta|Titanium
world|LMFAO|Party Rock Anthem
world|Cher|Believe
world|Tina Turner|The Best
world|Ray Parker Jr.|Ghostbusters
world|Måneskin|Beggin'
world|Tones And I|Dance Monkey
world|Lou Bega|Mambo No. 5
world|Usher|Yeah!
world|Alicia Keys|If I Ain't Got You
world|Alicia Keys|No One
world|Beyoncé|Halo
world|Beyoncé|Single Ladies
world|Destiny's Child|Say My Name
world|Destiny's Child|Survivor
world|TLC|No Scrubs
world|Mariah Carey|We Belong Together
world|Ne-Yo|So Sick
world|Black Eyed Peas|I Gotta Feeling
world|Black Eyed Peas|Where Is the Love?
world|Jennifer Lopez|Let's Get Loud
world|Jennifer Lopez|On the Floor
world|Justin Timberlake|Cry Me a River
world|Justin Timberlake|Can't Stop the Feeling!
world|Nelly Furtado|Say It Right
world|OutKast|Hey Ya!
world|50 Cent|In da Club
world|Chris Brown|Forever
world|Craig David|7 Days
world|Justin Bieber|Baby
world|Justin Bieber|Sorry
world|Taylor Swift|Shake It Off
world|Taylor Swift|Blank Space
world|Ariana Grande|7 rings
world|Ariana Grande|thank u, next
world|Sabrina Carpenter|Espresso
world|Harry Styles|As It Was
world|One Direction|What Makes You Beautiful
world|Carly Rae Jepsen|Call Me Maybe
world|Sia|Chandelier
world|Lewis Capaldi|Someone You Loved
world|Olivia Rodrigo|drivers license
world|SZA|Kill Bill
world|The Weeknd|Can't Feel My Face
world|George Michael|Careless Whisper
world|Wham!|Wake Me Up Before You Go-Go
world|Cyndi Lauper|Girls Just Want to Have Fun
world|Pet Shop Boys|It's a Sin
world|Depeche Mode|Enjoy the Silence
world|Ace of Base|All That She Wants
world|Robbie Williams|Feel
world|Kylie Minogue|Can't Get You Out of My Head
world|Enrique Iglesias|Bailando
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
  for (const c of g === 'ru' ? ['KZ', 'US'] : ['US', 'GB']) {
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
