import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { makeI18n, detectLang, LANGS } from '../src/i18n/index.js';
import { AWARD_ICON, awardText } from '../src/ui/award-text.js';
import { computeAwards } from '../src/core/awards.js';
import { analyze } from '../src/core/analyze.js';
import { demoChat } from '../src/core/demo.js';
import { localEpoch } from '../src/core/time.js';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** Flatten a dictionary into "a.b.c" -> kind, so two languages can be compared shape for shape. */
function shape(node, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? prefix + '.' + k : k;
    if (Array.isArray(v)) {
      out.set(key, 'array:' + v.length);
      v.forEach((item, i) => typeof item === 'object' && shape(item, `${key}.${i}`, out));
    } else if (v && typeof v === 'object') shape(v, key, out);
    else out.set(key, typeof v);
  }
  return out;
}

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sources(full)));
    else if (entry.name.endsWith('.js') && !full.includes(`${path.sep}i18n${path.sep}`)) out.push(full);
  }
  return out;
}

test('both languages have exactly the same keys', () => {
  const ru = shape(LANGS.ru);
  const en = shape(LANGS.en);
  // Plural forms legitimately differ: Russian has one / few / many / other, English one / other.
  const strip = (m) => [...m].filter(([k]) => !k.startsWith('units.')).map(([k, v]) => `${k} (${v})`).sort();
  assert.deepEqual(strip(en), strip(ru));
  assert.deepEqual(Object.keys(LANGS.en.units).sort(), Object.keys(LANGS.ru.units).sort());
  for (const forms of Object.values(LANGS.ru.units)) assert.deepEqual(Object.keys(forms).sort(), ['few', 'many', 'one', 'other']);
  for (const forms of Object.values(LANGS.en.units)) assert.deepEqual(Object.keys(forms).sort(), ['one', 'other']);
});

test('every key the code asks for exists', async () => {
  const keys = new Set();
  const units = new Set();
  for (const file of await sources(src)) {
    const code = await readFile(file, 'utf8');
    for (const m of code.matchAll(/\bT\(\s*'([a-zA-Z0-9_.]+)'/g)) keys.add(m[1]);
    for (const m of code.matchAll(/\.t\(\s*'([a-zA-Z0-9_.]+)'/g)) keys.add(m[1]);
    for (const m of code.matchAll(/\.(?:count|plural)\(\s*'([a-zA-Z]+)'/g)) units.add(m[1]);
  }
  assert.ok(keys.size > 80, 'found only ' + keys.size + ' keys — did the pattern break?');
  for (const lang of ['ru', 'en']) {
    const L = makeI18n(lang);
    for (const key of keys) {
      // Keys built at run time end with a dot ("errors." + code): the prefix must be a section.
      if (key.endsWith('.')) assert.equal(typeof L.t(key.slice(0, -1)), 'object', `${lang}: section ${key}`);
      else assert.notEqual(L.t(key), key, `${lang}: missing "${key}"`);
    }
    for (const u of units) assert.ok(L.dict.units[u], `${lang}: missing unit "${u}"`);
  }
});

test('every award has an icon and wording in both languages', () => {
  const stats = analyze(demoChat('ru'));
  const ids = new Set(computeAwards(stats).map((a) => a.id));
  assert.ok(ids.size >= 15);
  for (const lang of ['ru', 'en']) {
    const L = makeI18n(lang);
    for (const id of Object.keys(L.dict.awards)) {
      assert.ok(AWARD_ICON[id], 'icon for ' + id);
      const txt = awardText(L, { id, value: 0.42 });
      assert.ok(txt.title && !txt.title.startsWith('awards.'));
      assert.ok(!txt.text.includes('{'), txt.text);
    }
    for (const id of ids) assert.ok(L.dict.awards[id], `${lang}: wording for ${id}`);
  }
});

test('Russian plurals and formats', () => {
  const L = makeI18n('ru');
  assert.equal(L.count('message', 1), '1 сообщение');
  assert.equal(L.count('message', 3), '3 сообщения');
  assert.equal(L.count('message', 5), '5 сообщений');
  assert.equal(L.count('message', 21), '21 сообщение');
  assert.equal(L.count('message', 112), '112 сообщений');
  assert.equal(L.plural('word', 2.4), 'слова');
  assert.equal(L.count('day', 155).replace(/\s/g, ' '), '155 дней');
  assert.equal(L.pct(0.386), '39%');
  assert.equal(L.pct1(0.004), '<1%');
  assert.equal(L.dur(42), '42 сек');
  assert.equal(L.dur(74), '1 мин 14 сек');
  assert.equal(L.dur(1200), '20 мин');
  assert.equal(L.dur(3 * 3600 + 23 * 60), '3 ч 23 мин');
  assert.equal(L.dur(6 * 86400 + 21 * 3600), '6 дн 21 ч');
  // Rounding carries into the next unit instead of printing "60 мин" or "24 ч".
  assert.deepEqual([L.dur(3599), L.dur(7199), L.dur(86399), L.dur(2 * 86400 - 1), L.dur(599), L.dur(600)], ['1 ч', '2 ч', '1 дн', '2 дн', '9 мин 59 сек', '10 мин']);
  assert.equal(L.dateRange(localEpoch(2026, 3, 14, 9), localEpoch(2026, 3, 14, 23)), '14 марта 2026');
  assert.equal(L.compact(9999).replace(/\s/g, ' '), '9 999');
  assert.equal(L.compact(30499), '30,5 тыс.');
  assert.equal(L.compact(4200000), '4,2 млн');
  const t = localEpoch(2026, 3, 14, 21, 5);
  assert.equal(L.date(t), '14 марта 2026');
  assert.equal(L.dayMonth(t), '14 марта');
  assert.equal(L.time(t), '21:05');
  assert.equal(L.hour(7), '07:00');
  assert.equal(L.dateRange(localEpoch(2026, 1, 1), localEpoch(2026, 11, 28)), '1 января — 28 ноября 2026');
  assert.equal(L.dateRange(localEpoch(2025, 12, 31), localEpoch(2026, 1, 2)), '31 декабря 2025 — 2 января 2026');
  assert.equal(L.weekday(5), 'суббота');
  assert.equal(L.t('story.tagYear', { y: 2026 }), 'Итоги 2026');
  assert.equal(L.t('no.such.key'), 'no.such.key');
});

test('English plurals and formats', () => {
  const L = makeI18n('en');
  assert.equal(L.count('message', 1), '1 message');
  assert.equal(L.count('message', 12463), '12,463 messages');
  assert.equal(L.plural('person', 5), 'people');
  assert.equal(L.dur(3 * 3600 + 23 * 60), '3 h 23 min');
  assert.equal(L.compact(30499), '30.5K');
  assert.equal(L.date(localEpoch(2026, 3, 14)), 'March 14, 2026');
  assert.equal(L.dateRange(localEpoch(2026, 1, 1), localEpoch(2026, 11, 28)), 'January 1 — November 28, 2026');
});

test('language detection', () => {
  assert.equal(detectLang(['ru-RU', 'en']), 'ru');
  assert.equal(detectLang(['uz-UZ']), 'ru');
  assert.equal(detectLang(['de-DE', 'en-US']), 'en');
  assert.equal(detectLang(['fr']), 'en');
  assert.equal(detectLang([]), 'en');
  assert.equal(makeI18n('xx').lang, 'xx');
  assert.equal(makeI18n('xx').dict.brand, 'Chatograph');
});
