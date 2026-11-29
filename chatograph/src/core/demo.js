// A deterministic, entirely invented group chat for the demo and the tests.
// Five friends with distinct habits, so every statistic has something to show.

import { localEpoch, parts, DAY, HOUR, MIN, SEC } from './time.js';

/** mulberry32: tiny seeded PRNG, same sequence everywhere. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Habits, in the order of TEXT[lang].names.
const PERSONAS = [
  // the night owl: writes most, starts most, loves stickers
  { w: 40, start: 42, reply: 70, burst: 0.3, nb: 2.3, night: 7, morning: 0.25, sticker: 0.1, voice: 0.004, round: 0.004, photo: 0.02, link: 0.01, emoji: 0.32, laugh: 0.1, own: 0.16, long: 0, edit: 0.01, fwd: 0.005, caps: 0.012, emojis: ['😂', '❤️', '🥲', '😴', '🫠'] },
  // the voice-message guy: bursts of short lines, laughs a lot
  { w: 22, start: 20, reply: 130, burst: 0.36, night: 0.7, morning: 0.6, sticker: 0.03, voice: 0.085, round: 0.012, photo: 0.015, link: 0.012, emoji: 0.1, laugh: 0.22, own: 0.18, long: 0, edit: 0.005, fwd: 0.035, caps: 0.02, emojis: ['💀', '🔥', '😂', '🤝'] },
  // the fastest reply in the chat, emoji on everything
  { w: 20, start: 18, reply: 32, burst: 0.2, night: 0.4, morning: 1, sticker: 0.04, voice: 0.006, round: 0.03, photo: 0.03, link: 0.008, emoji: 0.62, laugh: 0.08, own: 0.15, long: 0, edit: 0.01, fwd: 0.004, caps: 0.006, emojis: ['🥹', '✨', '💅', '😭', '🫶', '❤️'] },
  // the essayist: long messages, links, edits
  { w: 14, start: 12, reply: 380, burst: 0.08, night: 0.45, morning: 0.9, sticker: 0.005, voice: 0.002, round: 0, photo: 0.01, link: 0.11, emoji: 0.04, laugh: 0.03, own: 0.2, long: 0.2, edit: 0.09, fwd: 0.01, caps: 0, emojis: ['🤔', '👆', '📎'] },
  // the early bird: rare, short, sends photos, answers late
  { w: 8, start: 10, reply: 1500, burst: 0.1, night: 0.03, morning: 16, sticker: 0.01, voice: 0.01, round: 0.005, photo: 0.14, link: 0.004, emoji: 0.08, laugh: 0.04, own: 0.5, long: 0, edit: 0, fwd: 0.004, caps: 0, emojis: ['👍', '🚗', '🔥'] },
];

// When sittings start, by hour of day.
const HOURS = [3.4, 2.4, 1.2, 0.3, 0.1, 0.2, 1, 2.4, 3, 3, 3, 3, 3.5, 4, 3.5, 3, 3, 3.5, 4.5, 5.5, 6.5, 7, 7, 5.5];

const LINKS = [
  'https://youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=jNQXAC9IVRw', 'https://ru.wikipedia.org/wiki/Шашлык',
  'https://en.wikipedia.org/wiki/Deadline', 'https://habr.com/ru/articles/123456/', 'https://maps.google.com/?q=55.75,37.61',
  'https://docs.google.com/spreadsheets/d/demo', 'https://youtube.com/shorts/demo',
];

const TEXT = {
  ru: {
    title: 'Шашлыки и дедлайны',
    names: ['Аня', 'Макс', 'Катя', 'Лёша', 'Тимур'],
    topics: {
      food: ['кто берёт мангал?', 'я за шашлыки', 'мясо маринуется со вчера', 'шашлык сам себя не пожарит', 'угли кто купит?', 'в субботу дача?', 'дача в силе?', 'я привезу овощи', 'пицца или суши?', 'голосую за пиццу', 'опять пицца…', 'кто за кофе?', 'возьмите мне капучино', 'я уже поела, но шашлык буду', 'кетчуп не забудьте', 'лаваш берём?'],
      work: ['дедлайн завтра', 'дедлайн горит', 'я ещё на работе', 'созвон в десять', 'созвон перенесли', 'опять созвон', 'отчёт сдал, я свободен', 'начальник опять придумал', 'хочу в отпуск', 'отпуск через неделю', 'понедельник день тяжёлый', 'доживём до пятницы', 'работаю из дома', 'ноутбук умер посреди созвона', 'кто придумал созвоны в девять утра'],
      plans: ['го в кино?', 'го в субботу', 'кто свободен вечером?', 'я могу после семи', 'давайте в восемь', 'я опоздаю', 'уже в такси', 'пробка жуткая', 'буду через пятнадцать минут', 'где встречаемся?', 'бронирую столик', 'билеты купил', 'билеты подорожали', 'настолки у меня', 'кто принесёт настолки?', 'переносим на воскресенье?'],
      life: ['смотрите что нашла', 'это мы', 'кот опять уронил цветок', 'кот победил', 'сосед сверлит с утра', 'спать хочу', 'кто не спит?', 'бессонница', 'посмотрела сезон за ночь', 'новая серия вышла', 'без спойлеров!!', 'спойлер: всё плохо', 'у меня сел телефон', 'интернет отвалился', 'дождь на все выходные'],
      trip: ['летим в Стамбул?', 'нашёл билеты за копейки', 'паспорт не забудьте', 'чемодан не закрывается', 'хочу на море', 'горы лучше', 'Грузия или Турция?', 'бронь подтвердили', 'рейс задержали', 'кто взял зарядку?', 'я у окна', 'беру купальник и ноутбук'],
    },
    generic: ['да', 'неа', 'точно', 'согласна', 'ну такое', 'огонь', 'красота', 'серьёзно?', 'что?', 'когда?', 'а кто будет?', 'я за', 'я пас', 'плюс', 'уговорили', 'мне лень', 'завтра расскажу', 'это надо обсудить', 'подождите меня', 'я всё пропустила, что случилось?', 'перечитала чат, ничего не поняла', 'кто-нибудь объяснит?', 'договорились', 'супер'],
    laughs: ['ахахах', 'ахахахаха', 'хахаха', 'ахах', 'пхпхпх', 'ору'],
    own: [
      ['хочу пельмени', 'пельмени — это ответ', 'я сова, не трогайте меня утром', 'спааать', 'обожаю этот чат', 'ночной дожор начался', 'кто со мной не спит?', 'пельмени сварились'],
      ['жиза', 'имба', 'кринж', 'легенда', 'это база', 'жиза полная', 'имба идея'],
      ['божечки', 'милота', 'я плачу', 'котики!!', 'обнимаю всех', 'божечки какая милота', 'а можно с нами котик?'],
      ['кстати, я читал про это', 'вообще-то всё не так просто', 'по статистике это редкость', 'кстати, есть исследование', 'вообще-то дедлайн был вчера'],
      ['ок', 'выезжаю', 'буду', 'мангал беру', 'я на месте', 'ок, еду'],
    ],
    long: [
      'Кстати, по статистике люди, которые планируют встречу заранее, опаздывают в два раза реже, я читал исследование на десять тысяч человек.',
      'Вообще-то если выехать на пятнадцать минут раньше, то пробки на мосту можно объехать через набережную, я проверял трижды.',
      'Я составил таблицу: кто что привозит, во сколько выезжаем и сколько скидываемся, ссылка ниже, заполните до вечера.',
      'Кстати, маринад лучше делать на минералке и луке, уксус сушит мясо, это подтверждает любой нормальный рецепт.',
      'Вообще-то прогноз обещает дождь после обеда, поэтому предлагаю собраться к одиннадцати и закончить до трёх.',
      'Прочитал длинную статью про продуктивность, вывод простой: созвоны по понедельникам отменить, а дедлайны ставить на среду.',
      'Предлагаю голосование: суббота с шашлыками или воскресенье с настолками, результаты подведу в девять вечера.',
      'Напоминаю, что в прошлый раз мы заказали четыре пиццы на пятерых и одну никто не тронул, давайте в этот раз три.',
      'Нашёл рейс с одной пересадкой, прилетаем утром, обратно в воскресенье вечером, по цене как два похода в ресторан.',
      'Сравнил три кофейни рядом с офисом: в первой очередь, во второй дорого, в третьей капучино лучше всех и есть розетки.',
    ],
    caps: ['ПЯТНИЦА!!!', 'МЫ ЕДЕМ НА ДАЧУ', 'СРОЧНО ВСЕ В ЧАТ', 'Я СДАЛ ОТЧЁТ', 'БИЛЕТЫ КУПЛЕНЫ'],
    fwd: ['Мем дня: когда дедлайн завтра, а ты жаришь шашлык', 'Гороскоп на сегодня: всё получится, но не у тебя', 'Срочные новости: пятница переносится на понедельник'],
    captions: ['шашлык готов', 'вид из окна', 'кот в коробке', 'мы на месте', 'зацените закат'],
    legend: 'шашлык готов, приезжайте',
  },
  en: {
    title: 'Pizza & Deadlines',
    names: ['Emma', 'Max', 'Kate', 'Leo', 'Tim'],
    topics: {
      food: ["who's bringing the grill?", 'I vote barbecue', 'the meat has been marinating since yesterday', 'the barbecue will not grill itself', "who's buying charcoal?", 'lake house on Saturday?', 'is the lake house still on?', "I'll bring veggies", 'pizza or sushi?', 'voting pizza', 'pizza again…', 'coffee anyone?', 'get me a cappuccino', 'already ate but I will have barbecue', "don't forget ketchup", 'are we getting garlic bread?'],
      work: ['deadline is tomorrow', 'deadline is on fire', 'still at work', 'standup at ten', 'they moved the standup', 'another standup', 'report shipped, I am free', 'my boss had an idea again', 'I need a vacation', 'vacation in a week', 'Monday is not my day', 'we will make it to Friday', 'working from home', 'laptop died in the middle of the call', 'who schedules calls at nine in the morning'],
      plans: ['movie tonight?', 'Saturday works', "who's free tonight?", 'I can after seven', "let's say eight", 'running late', 'already in a cab', 'traffic is brutal', 'there in fifteen minutes', 'where are we meeting?', 'booking a table', 'got the tickets', 'tickets got pricier', 'board games at my place', "who's bringing board games?", 'move it to Sunday?'],
      life: ['look what I found', 'this is us', 'the cat knocked the plant over again', 'the cat won', 'neighbor is drilling since morning', 'so sleepy', "who's awake?", 'insomnia again', 'watched a whole season overnight', 'new episode is out', 'no spoilers!!', 'spoiler: it gets worse', 'my phone died', 'the internet is down', 'rain all weekend'],
      trip: ['Lisbon in spring?', 'found dirt cheap flights', "don't forget passports", 'my suitcase will not close', 'I need the sea', 'mountains are better', 'Portugal or Italy?', 'booking confirmed', 'flight delayed', 'who took the charger?', 'window seat is mine', 'packing a swimsuit and a laptop'],
    },
    generic: ['yes', 'nope', 'exactly', 'agreed', 'meh', 'fire', 'gorgeous', 'seriously?', 'what?', 'when?', "who's coming?", "I'm in", "I'm out", 'plus one', 'fine, you convinced me', 'too lazy', 'will tell you tomorrow', 'we need to discuss this', 'wait for me', 'I missed everything, what happened?', 'scrolled up, understood nothing', 'can someone explain?', 'deal', 'perfect'],
    laughs: ['hahaha', 'hahahaha', 'lol', 'lmao', 'ahahah', 'haha'],
    own: [
      ['I want dumplings', 'dumplings are the answer', 'night owl here, do not talk to me before noon', 'sleeeep', 'I adore this chat', 'midnight snack time', "who's up with me?", 'dumplings are ready'],
      ['relatable', 'legend', 'cringe', 'goated', 'this is peak', 'so relatable', 'goated idea'],
      ['omg', 'adorable', "I'm crying", 'kittens!!', 'hugs to everyone', 'omg so adorable', 'can the kitten come too?'],
      ['by the way, I read about this', 'actually it is not that simple', 'statistically that is rare', 'by the way, there is a study', 'actually the deadline was yesterday'],
      ['ok', 'omw', 'coming', 'bringing the grill', "I'm here", 'ok, driving'],
    ],
    long: [
      'By the way, statistically people who plan a meetup in advance are late half as often, I read a study of ten thousand people.',
      'Actually if we leave fifteen minutes earlier we can skip the bridge traffic through the waterfront, I tested it three times.',
      'I made a spreadsheet: who brings what, when we leave and how much we chip in, link below, please fill it in by tonight.',
      'By the way, the marinade works better with sparkling water and onions, vinegar dries the meat, every decent recipe confirms it.',
      'Actually the forecast says rain after lunch, so I suggest we meet at eleven and wrap up before three.',
      'Read a long article about productivity, the conclusion is simple: cancel Monday calls and put deadlines on Wednesdays.',
      'Proposing a vote: Saturday barbecue or Sunday board games, I will announce the results at nine tonight.',
      'Reminder that last time we ordered four pizzas for five people and nobody touched one, three is enough this time.',
      'Found a flight with one layover, we land in the morning and fly back Sunday evening, costs about two dinners out.',
      'Compared three coffee shops near the office: one has a queue, one is pricey, the third has the best cappuccino and outlets.',
    ],
    caps: ['FRIDAY!!!', 'WE ARE GOING TO THE LAKE', 'EVERYONE IN THE CHAT NOW', 'I SHIPPED THE REPORT', 'TICKETS BOOKED'],
    fwd: ['Meme of the day: when the deadline is tomorrow and you are grilling', 'Horoscope: everything will work out, just not for you', 'Breaking: Friday moved to Monday'],
    captions: ['barbecue is ready', 'view from my window', 'cat in a box', 'we made it', 'look at this sunset'],
    legend: 'barbecue is ready, come over',
  },
};

const REACTIONS = ['❤', '😂', '🔥', '👍', '😭', '🤝'];

/**
 * @param {'ru'|'en'} [lang]
 * @param {{seed?: number, year?: number, untilMonth?: number, untilDay?: number}} [opts]
 * @returns {import('./model.js').Chat}
 */
export function demoChat(lang = 'ru', opts = {}) {
  const L = TEXT[lang] || TEXT.en;
  const { seed = 2026, year = 2026, untilMonth = 11, untilDay = 28 } = opts;
  const rnd = rng(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const weighted = (weights) => {
    let total = 0;
    for (const w of weights) total += w;
    let x = rnd() * total;
    for (let i = 0; i < weights.length; i++) {
      x -= weights[i];
      if (x <= 0) return i;
    }
    return weights.length - 1;
  };
  const affinity = (p, h) => (h >= 23 || h <= 3 ? p.night : h >= 5 && h <= 8 ? p.morning : 1);
  const topics = Object.keys(L.topics);

  const start = localEpoch(year, 1, 1);
  const end = localEpoch(year, untilMonth, untilDay, 23, 59, 59);
  const quietFrom = localEpoch(year, 8, 3);
  const quietTo = localEpoch(year, 8, 9);
  const streakFrom = localEpoch(year, 3, 1);
  const bigDay = localEpoch(year, 3, 14);
  const legendDay = localEpoch(year, 6, 20);
  const messages = [];

  const say = (who, t, topic) => {
    const p = PERSONAS[who];
    const r = rnd();
    let edge = p.sticker;
    if (r < edge) return messages.push({ t, from: who, text: '', kind: 'sticker', emoji: pick(p.emojis) });
    if (r < (edge += p.voice)) return messages.push({ t, from: who, text: '', kind: 'voice', dur: 4 + Math.floor(rnd() * rnd() * 110) });
    if (r < (edge += p.round)) return messages.push({ t, from: who, text: '', kind: 'round', dur: 5 + Math.floor(rnd() * 45) });
    if (r < (edge += p.photo)) return messages.push({ t, from: who, text: rnd() < 0.3 ? pick(L.captions) : '', kind: 'photo' });
    if (r < (edge += 0.008)) return messages.push({ t, from: who, text: '', kind: 'gif' });
    if (rnd() < p.fwd) return messages.push({ t, from: who, text: pick(L.fwd), kind: 'text', fwd: true });

    let text;
    if (rnd() < p.long) text = pick(L.long) + (rnd() < 0.4 ? ' ' + pick(L.long) : '');
    else if (rnd() < p.laugh) text = pick(L.laughs);
    else if (rnd() < p.own) text = pick(L.own[who]);
    else if (rnd() < 0.42) text = pick(L.generic);
    else text = pick(L.topics[topic]);
    if (rnd() < p.caps) text = pick(L.caps);
    if (rnd() < p.link) text = (rnd() < 0.5 ? text + ' ' : '') + pick(LINKS);
    if (rnd() < p.emoji) {
      const e = pick(p.emojis);
      text += ' ' + e + (rnd() < 0.25 ? e : '');
    }
    const m = { t, from: who, text, kind: 'text' };
    if (rnd() < p.edit) m.edited = true;
    messages.push(m);
  };

  for (let t0 = start; t0 <= end; t0 += DAY) {
    if (t0 >= quietFrom && t0 < quietTo) continue; // everyone is on holiday without signal
    const { mo, dow } = parts(t0);
    const guaranteed = t0 >= streakFrom && t0 < quietFrom;
    if (!guaranteed && rnd() < 0.06) continue;
    const season = 0.62 + 0.035 * mo + 0.2 * Math.sin(((mo - 4) / 12) * Math.PI * 2); // quiet winter, busy summer, growing
    let intensity = [0.9, 0.95, 1, 1.05, 1.3, 1.4, 1.15][dow] * (season + rnd() * 0.5);
    if (t0 === bigDay) intensity = 9;
    const sittings = Math.max(1, Math.round(intensity * (1.3 + rnd() * 2.1)));
    for (let s = 0; s < sittings; s++) {
      const hour = weighted(HOURS);
      let t = t0 + hour * HOUR + Math.floor(rnd() * 60) * MIN + Math.floor(rnd() * 60) * SEC;
      const topic = t0 === bigDay ? 'plans' : pick(topics);
      let who = weighted(PERSONAS.map((p) => p.start * affinity(p, hour)));
      const length = 2 + Math.floor(-Math.log(1 - rnd()) * 11 * Math.sqrt(intensity));
      for (let k = 0; k < length && t <= end; k++) {
        say(who, t, topic);
        const late = hour >= 23 || hour <= 3;
        if (rnd() < PERSONAS[who].burst * (late ? PERSONAS[who].nb || 1 : 1)) {
          t += (4 + Math.floor(rnd() * 28)) * SEC;
        } else {
          const from = who;
          who = weighted(PERSONAS.map((p, i) => (i === from ? 0 : p.w * affinity(p, hour))));
          const gap = Math.round(-Math.log(1 - rnd()) * (PERSONAS[who].reply / Math.LN2));
          t += Math.min(3 * 3600, Math.max(3, gap)) * SEC;
        }
      }
    }
  }

  // The one message everybody reacted to.
  messages.push({ t: legendDay + 15 * HOUR + 12 * MIN, from: 4, text: L.legend, kind: 'photo', legend: true });

  messages.sort((a, b) => a.t - b.t);
  messages.forEach((m, i) => {
    m.id = i + 1;
    if (m.legend) {
      delete m.legend;
      m.reactions = [{ e: '🔥', n: 4, by: [0, 1, 2, 3] }, { e: '❤', n: 2, by: [0, 2] }];
      return;
    }
    if (i > 8 && rnd() < 0.06) {
      const target = messages[i - 2 - Math.floor(rnd() * 6)];
      if (target.from !== m.from) m.replyTo = target.id;
    }
    if (rnd() < 0.07) {
      const e = pick(REACTIONS);
      const by = [];
      for (let who = 0; who < PERSONAS.length; who++) if (who !== m.from && rnd() < 0.3) by.push(who);
      if (by.length) m.reactions = [{ e, n: by.length, by }];
    }
  });

  return {
    platform: 'demo',
    title: L.title,
    type: 'group',
    participants: L.names.map((name, i) => ({ name, id: 'demo' + i })),
    messages,
    service: 0,
    warnings: [],
  };
}
