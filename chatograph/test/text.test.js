import test from 'node:test';
import assert from 'node:assert/strict';
import { RE_WORD, findEmoji, emojiKey, emojiDisplay, isLaugh, isContentWord, domainOf, snippet, normWord, capsInfo, RE_LINK } from '../src/core/text.js';
import { localEpoch, parts, dayIndex, dowOfDay, hourOf, monthKey, monthKeyParts, instantToLocalEpoch } from '../src/core/time.js';

test('words: letters and digits, hyphens and apostrophes inside', () => {
  assert.deepEqual('Привет, как-то так: don’t stop 24/7!'.match(RE_WORD), ['Привет', 'как-то', 'так', 'don’t', 'stop', '24', '7']);
  assert.deepEqual('😂😂 — ...'.match(RE_WORD), null);
  assert.equal(normWord('ЁЛКА'), 'елка');
  assert.equal(normWord('Don’t'), "don't");
});

test('emoji: sequences count once', () => {
  assert.deepEqual(findEmoji('ok 😂😂 ❤️ 👍🏽 🇷🇺 👨‍👩‍👧 1️⃣ ❤'), ['😂', '😂', '❤️', '👍🏽', '🇷🇺', '👨‍👩‍👧', '1️⃣', '❤']);
  assert.deepEqual(findEmoji('no emoji here: (c) 2026, 100%'), []);
  assert.deepEqual(findEmoji('Copyright © 2026 ™'), [], 'typographic symbols are not emoji');
  assert.equal(emojiKey('👍🏽'), '👍');
  assert.equal(emojiKey('❤️'), emojiKey('❤'));
  assert.equal(emojiDisplay('❤'), '❤️');
  assert.equal(emojiDisplay('😂'), '😂');
  assert.equal(emojiDisplay('👨‍👩‍👧'), '👨‍👩‍👧');
});

test('laughter in two alphabets', () => {
  for (const w of ['хах', 'ахах', 'ахахахаха', 'хахаха', 'аххахах', 'пхпхпх', 'хехехе', 'хихи', 'ыыы', 'кек', 'лол', 'ору', 'ржу', 'хд', 'haha', 'ahahah', 'hahahaha', 'lol', 'lool', 'lmao', 'lmfao', 'rofl', 'hehe', 'xd', 'jajaja']) {
    assert.ok(isLaugh(w), w);
  }
  for (const w of ['ах', 'ха', 'аааа', 'хххх', 'aha', 'ah', 'ha', 'папа', 'хата', 'лох', 'kebab', 'ahead', 'hall', 'x', 'пх']) {
    assert.ok(!isLaugh(w), w);
  }
});

test('content words skip glue, numbers and one-letter noise', () => {
  assert.ok(isContentWord('пельмени'));
  assert.ok(isContentWord('deadline'));
  assert.ok(isContentWord('блин'), 'colourful fillers stay');
  for (const w of ['что', 'это', 'the', "don't", 'ок', 'я', '2026', '12-30', 'a'.repeat(40)]) assert.ok(!isContentWord(w), w);
});

test('links and domains', () => {
  assert.deepEqual('см. https://www.YouTube.com/watch?v=1, и www.habr.com/ru/x) тут'.match(RE_LINK), ['https://www.YouTube.com/watch?v=1,', 'www.habr.com/ru/x']);
  assert.equal(domainOf('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  assert.equal(domainOf('http://user@sub.example.org:8080/a'), 'sub.example.org');
  assert.equal(domainOf('www.habr.com/ru'), 'habr.com');
  assert.equal(domainOf('https://localhost/x'), '');
});

test('caps and snippets', () => {
  assert.deepEqual(capsInfo('ОК, Go 123'), { letters: 4, upper: 3 });
  assert.equal(snippet('  много\n\nпробелов   тут '), 'много пробелов тут');
  const long = snippet('слово '.repeat(100), 40);
  assert.ok(long.length <= 40 && long.endsWith('…'));
});

test('time helpers work on wall-clock time', () => {
  const t = localEpoch(2026, 3, 14, 21, 15, 7);
  assert.deepEqual(parts(t), { y: 2026, mo: 3, d: 14, h: 21, mi: 15, s: 7, dow: 5 }); // Saturday
  assert.equal(hourOf(t), 21);
  assert.equal(dowOfDay(dayIndex(t)), 5);
  assert.equal(dowOfDay(dayIndex(localEpoch(2026, 1, 5))), 0); // Monday
  assert.deepEqual(monthKeyParts(monthKey(2026, 12)), { y: 2026, mo: 12 });
  assert.equal(monthKey(2027, 1) - monthKey(2026, 12), 1);
  const now = Date.now();
  const d = new Date(now);
  assert.equal(parts(instantToLocalEpoch(now)).h, d.getHours());
});
