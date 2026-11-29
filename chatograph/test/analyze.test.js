import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, defaultRange, yearCounts, CONVO_GAP } from '../src/core/analyze.js';
import { selectAwards } from '../src/core/awards.js';
import { demoChat } from '../src/core/demo.js';
import { localEpoch, HOUR, MIN, dayIndex } from '../src/core/time.js';
import { searchWord } from '../src/core/search.js';
import { peopleCsv, statsJson } from '../src/core/export.js';

const at = (d, h, mi = 0, s = 0) => localEpoch(2026, 1, d, h, mi, s);

/** A tiny two-person chat where every number can be checked by hand. */
function tiny() {
  const A = 0;
  const B = 1;
  return {
    platform: 'telegram',
    title: 'A & B',
    type: 'personal',
    participants: [{ name: 'Аня' }, { name: 'Боря' }],
    service: 0,
    warnings: [],
    messages: [
      { t: at(5, 10, 0, 0), from: A, text: 'Привет! Как дела?', kind: 'text' },
      { t: at(5, 10, 0, 30), from: B, text: 'ахаха норм 😂', kind: 'text' },
      { t: at(5, 10, 1, 30), from: A, text: 'кофе кофе кофе', kind: 'text' },
      { t: at(5, 10, 10, 0), from: A, text: 'ау', kind: 'text' },
      { t: at(5, 10, 12, 0), from: B, text: '', kind: 'voice', dur: 65 },
      { t: at(6, 9, 0, 0), from: B, text: 'https://www.example.com/x доброе утро', kind: 'text' },
      { t: at(6, 9, 5, 0), from: A, text: '', kind: 'photo' },
      { t: at(9, 23, 30, 0), from: A, text: 'НОЧНОЙ ДОЖОР НАЧАЛСЯ', kind: 'text' },
      { t: at(10, 0, 10, 0), from: B, text: '', kind: 'sticker', emoji: '😴' },
    ],
  };
}

test('counts, shares and kinds', () => {
  const s = analyze(tiny());
  assert.equal(s.totals.messages, 9);
  assert.deepEqual(s.people.map((p) => [p.name, p.messages]), [['Аня', 5], ['Боря', 4]]);
  assert.ok(Math.abs(s.people[0].share - 5 / 9) < 1e-9);
  assert.deepEqual(s.totals.kinds, { text: 6, voice: 1, photo: 1, sticker: 1 });
  assert.equal(s.totals.voiceSec, 65);
  assert.equal(s.totals.media, 3);
});

test('words, emoji, laughter, questions, caps, links', () => {
  const s = analyze(tiny());
  const [a, b] = s.people;
  assert.equal(a.words, 10);
  assert.equal(b.words, 4); // the URL is not vocabulary
  assert.equal(s.totals.words, 14);
  assert.deepEqual(s.words.top, [{ w: 'кофе', n: 3 }]);
  assert.equal(b.emojis, 1);
  assert.equal(s.emojis.top[0].n, 1);
  assert.equal(b.laughs, 1);
  assert.equal(a.questions, 1);
  assert.equal(a.caps, 1);
  assert.equal(b.links, 1);
  assert.deepEqual(s.domains, [{ d: 'example.com', n: 1 }]);
  assert.equal(a.longest.words, 3);
});

test('conversation flow: starts, last word, reply times, nudges, runs', () => {
  const s = analyze(tiny());
  const [a, b] = s.people;
  assert.equal(a.starts, 2);
  assert.equal(b.starts, 1);
  assert.equal(a.ends, 1);
  assert.equal(b.ends, 2);
  assert.equal(s.convos.count, 3);
  assert.equal(a.medianReply, 180); // 60 s and 300 s
  assert.equal(b.medianReply, 120); // 30 s, 120 s, 2400 s
  assert.equal(a.nudges, 1);
  assert.equal(a.maxRun, 2);
  assert.equal(b.maxRun, 1); // the 6-hour silence resets a run
});

test('time: days, streak, silence, hours, session', () => {
  const s = analyze(tiny());
  assert.equal(s.range.spanDays, 6);
  assert.equal(s.range.activeDays, 4);
  assert.deepEqual(s.timeline.days, [5, 2, 0, 0, 1, 1]);
  assert.equal(s.timeline.startDay, dayIndex(at(5, 0)));
  assert.deepEqual(s.records.busiestDay, { day: dayIndex(at(5, 0)), count: 5 });
  assert.equal(s.records.streak.days, 2);
  assert.equal(s.records.silence.ms, at(9, 23, 30) - at(6, 9, 5));
  assert.equal(s.records.peakHour, 10);
  assert.equal(s.hours[10], 5);
  assert.equal(s.hours[0], 1);
  assert.deepEqual(s.dows, [5, 2, 0, 0, 1, 1, 0]); // Mon, Tue, …, Fri, Sat
  assert.equal(s.people[1].night, 1);
  assert.equal(s.people[0].night, 0); // 23:30 is late, not night
  assert.deepEqual(s.records.session, { from: at(5, 10), to: at(5, 10, 12), count: 5, minutes: 12 });
  assert.equal(s.records.firstMessage.text, 'Привет! Как дела?');
  assert.equal(s.timeline.months.length, 1);
  assert.deepEqual(s.timeline.months[0].by, [5, 4]);
});

test('range filter is inclusive and re-derives everything', () => {
  const s = analyze(tiny(), { from: at(6, 0), to: at(9, 23, 30) });
  assert.equal(s.totals.messages, 3);
  assert.equal(s.people[0].name, 'Аня');
  assert.equal(s.people[0].messages, 2);
  assert.equal(s.convos.count, 2);
  const none = analyze(tiny(), { from: at(20, 0), to: at(21, 0) });
  assert.equal(none.totals.messages, 0);
  assert.deepEqual(none.people, []);
  assert.equal(none.records.busiestDay, null);
});

test('forwards count as messages but not as the sender\'s words', () => {
  const chat = tiny();
  chat.messages.push({ t: at(10, 0, 11), from: 0, text: 'чужой длинный текст про кофе', kind: 'text', fwd: true });
  const s = analyze(chat);
  assert.equal(s.totals.messages, 10);
  assert.equal(s.people[0].words, 10);
  assert.equal(s.people[0].forwarded, 1);
});

test('calls are tallied separately and never break the flow', () => {
  const chat = tiny();
  chat.messages.splice(1, 0, { t: at(5, 10, 0, 10), from: 1, text: '', kind: 'call', dur: 300 });
  const s = analyze(chat);
  assert.equal(s.totals.messages, 9);
  assert.equal(s.totals.calls, 1);
  assert.equal(s.totals.callSec, 300);
  assert.equal(s.people[1].medianReply, 120);
});

test('reactions: received, given, most reacted', () => {
  const chat = tiny();
  chat.messages[2].reactions = [{ e: '❤', n: 1, by: [1] }];
  chat.messages[7].reactions = [{ e: '🔥', n: 2, by: [1] }, { e: '❤️', n: 1 }];
  const s = analyze(chat);
  assert.equal(s.totals.reactions, 4);
  assert.equal(s.people[0].reactionsReceived, 4);
  assert.equal(s.people[1].reactionsGiven, 2);
  assert.equal(s.records.mostReacted.n, 3);
  assert.deepEqual(s.reactions.top.map((r) => r.n), [2, 2]); // ❤ and ❤️ are one emoji
});

test('yearCounts and defaultRange', () => {
  const mk = (specs) => {
    const messages = [];
    for (const [y, mo, n] of specs) for (let i = 0; i < n; i++) messages.push({ t: localEpoch(y, mo, 1 + (i % 27), 12, i % 60), from: 0, text: 'x', kind: 'text' });
    messages.sort((a, b) => a.t - b.t);
    return { participants: [{ name: 'A' }], messages, title: '', type: 'personal', platform: 'telegram' };
  };
  assert.deepEqual(yearCounts(mk([[2025, 5, 3], [2026, 2, 2]])).map((y) => [y.y, y.n]), [[2025, 3], [2026, 2]]);
  assert.equal(defaultRange(mk([[2025, 6, 400], [2026, 6, 500]])).year, 2026);
  assert.equal(defaultRange(mk([[2025, 6, 400], [2026, 1, 350]])).year, 2025, 'January is not a year in review yet');
  assert.equal(defaultRange(mk([[2026, 1, 350]])).year, 2026, 'a brand-new chat still gets its year');
  assert.equal(defaultRange(mk([[2025, 6, 50], [2026, 6, 60]])).year, null, 'small chats show everything');
  const r = defaultRange(mk([[2025, 6, 400], [2026, 6, 500]]));
  assert.equal(r.from, localEpoch(2026, 1, 1));
  assert.equal(r.to, localEpoch(2027, 1, 1) - 1);
});

test('demo chat: deterministic and internally consistent', () => {
  const chat = demoChat('ru');
  const again = demoChat('ru');
  assert.equal(chat.messages.length, again.messages.length);
  assert.deepEqual(chat.messages[1234], again.messages[1234]);
  assert.ok(chat.messages.length > 8000 && chat.messages.length < 20000);
  for (let i = 1; i < chat.messages.length; i++) assert.ok(chat.messages[i].t >= chat.messages[i - 1].t);
  assert.ok(chat.messages.every((m) => Number.isInteger(m.t)));

  const s = analyze(chat);
  const sum = (arr) => arr.reduce((x, y) => x + y, 0);
  assert.equal(sum(s.people.map((p) => p.messages)), s.totals.messages);
  assert.equal(sum(s.hours), s.totals.messages);
  assert.equal(sum(s.dows), s.totals.messages);
  assert.equal(sum(s.heat), s.totals.messages);
  assert.equal(sum(s.timeline.days), s.totals.messages);
  assert.equal(sum(s.timeline.months.map((m) => m.total)), s.totals.messages);
  assert.equal(sum(s.people.map((p) => p.starts)), s.convos.count);
  assert.equal(sum(s.people.map((p) => p.ends)), s.convos.count);
  assert.ok(Math.abs(sum(s.people.map((p) => p.share)) - 1) < 1e-9);
  assert.ok(s.records.silence.ms >= CONVO_GAP);
  assert.equal(s.records.mostReacted.n, 6);

  // The personas are visible in the numbers.
  const by = Object.fromEntries(s.people.map((p) => [p.name, p]));
  assert.equal(s.people[0].name, 'Аня');
  assert.ok(by['Катя'].medianReply < by['Аня'].medianReply);
  assert.ok(by['Лёша'].avgWords > 2 * by['Макс'].avgWords);
  assert.ok(by['Тимур'].morningShare > by['Аня'].morningShare);
  assert.ok(by['Аня'].signature.some((x) => x.w === 'пельмени'));
  const picked = selectAwards(s.awards, 6);
  assert.equal(picked.length, 6);
  assert.equal(new Set(picked.map((a) => a.id)).size, 6);
  assert.ok(new Set(picked.map((a) => a.idx)).size >= 4, 'awards are spread across people');
});

test('demo chat in English has the same shape', () => {
  const ru = analyze(demoChat('ru'));
  const en = analyze(demoChat('en'));
  assert.equal(en.totals.messages, ru.totals.messages);
  assert.equal(en.people[0].name, 'Emma');
  assert.ok(en.words.top.some((x) => x.w === 'dumplings'));
  assert.ok(!en.words.top.some((x) => x.w === 'https' || x.w === 'com'));
});

test('awards need a real sample', () => {
  assert.deepEqual(analyze(tiny()).awards, []);
});

test('searchWord: prefix match, per person, per month', () => {
  const r = searchWord(tiny(), 'Кофе');
  assert.equal(r.total, 3);
  assert.equal(r.messages, 1);
  assert.deepEqual(r.byPerson, [{ idx: 0, n: 3 }]);
  assert.equal(r.byMonth.length, 1);
  assert.equal(searchWord(tiny(), 'офе').total, 0, 'must start a word');
  assert.equal(searchWord(tiny(), 'доброе утро').total, 1, 'phrases work');
  assert.equal(searchWord(tiny(), 'к').total, 0, 'too short');
  assert.equal(searchWord(demoChat('ru'), 'пельмен').byPerson[0].idx, 0);
});

test('export: CSV and anonymised JSON', () => {
  const s = analyze(tiny());
  const csv = peopleCsv(s);
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 3);
  assert.ok(rows[0].includes('name,messages,share_pct'));
  assert.ok(rows[1].startsWith('Аня,5,55.6,10,'));
  const anon = JSON.parse(statsJson(s, (idx) => 'P' + (idx + 1)));
  assert.equal(anon.people[0].name, 'P1');
  assert.equal(anon.records.firstMessage.text, '');
  assert.ok(!JSON.stringify(anon).includes('Аня'));
});

test('half-hour silence boundary is a new sitting, six hours a new conversation', () => {
  const base = at(5, 10);
  const chat = tiny();
  chat.messages = [
    { t: base, from: 0, text: 'a', kind: 'text' },
    { t: base + 30 * MIN, from: 1, text: 'b', kind: 'text' },
    { t: base + 30 * MIN + CONVO_GAP - 1, from: 0, text: 'c', kind: 'text' },
    { t: base + 30 * MIN + CONVO_GAP - 1 + CONVO_GAP, from: 1, text: 'd', kind: 'text' },
  ];
  const s = analyze(chat);
  assert.equal(s.convos.count, 2);
  assert.equal(s.records.session, null, 'no sitting has two messages');
  assert.equal(s.people.find((p) => p.name === 'Боря').starts, 1);
  assert.equal(HOUR * 6, CONVO_GAP);
});
