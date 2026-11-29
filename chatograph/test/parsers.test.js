import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTelegram, isTelegram } from '../src/core/parse-telegram.js';
import { parseWhatsApp, isWhatsApp, titleFromFileName } from '../src/core/parse-whatsapp.js';
import { parseMeta, isMeta, fixMojibake } from '../src/core/parse-meta.js';
import { readZip, writeZip, looksLikeZip } from '../src/core/zip.js';
import { loadInputs } from '../src/core/load.js';
import { analyze } from '../src/core/analyze.js';
import { demoChat } from '../src/core/demo.js';
import { localEpoch } from '../src/core/time.js';
import { toTelegramJson, toWhatsAppTxt, toTelegramHtmlPages, deflatedZip } from '../tools/fixtures.mjs';
import { parseTelegramHtml } from '../src/core/parse-telegram-html.js';

const NOT_INCLUDED = '(File not included. Change data exporting settings to download.)';

// ---------------------------------------------------------------- Telegram ---

const tg = {
  name: 'Дача',
  type: 'private_supergroup',
  id: 42,
  messages: [
    { id: 1, type: 'service', date: '2026-03-14T09:00:00', actor: 'Аня', actor_id: 'user1', action: 'create_group', title: 'Дача', text: '' },
    { id: 2, type: 'message', date: '2026-03-14T09:01:05', date_unixtime: '1773468065', from: 'Аня', from_id: 'user1', text: 'Привет' },
    { id: 3, type: 'message', date: '2026-03-14T09:02:00', from: 'Макс', from_id: 'user2', reply_to_message_id: 2,
      text: ['Смотри ', { type: 'link', text: 'https://example.org/a' }, ' и ', { type: 'text_link', text: 'вот это', href: 'https://habr.com/x' }, { type: 'bold', text: '!' }] },
    { id: 4, type: 'message', date: '2026-03-14T09:03:00', from: 'Аня', from_id: 'user1', file: NOT_INCLUDED, media_type: 'sticker', sticker_emoji: '😂', text: '' },
    { id: 5, type: 'message', date: '2026-03-14T09:04:00', from: 'Макс', from_id: 'user2', file: NOT_INCLUDED, media_type: 'voice_message', duration_seconds: 17, text: '' },
    { id: 6, type: 'message', date: '2026-03-14T09:05:00', from: 'Аня', from_id: 'user1', file: NOT_INCLUDED, media_type: 'video_message', duration_seconds: 9, text: '' },
    { id: 7, type: 'message', date: '2026-03-14T09:06:00', from: 'Аня', from_id: 'user1', photo: NOT_INCLUDED, text: 'закат', edited: '2026-03-14T09:07:00' },
    { id: 8, type: 'message', date: '2026-03-14T09:08:00', from: 'Макс', from_id: 'user2', forwarded_from: null, text: 'мем',
      reactions: [{ type: 'emoji', count: 2, emoji: '🔥', recent: [{ from: 'Аня', from_id: 'user1', date: '2026-03-14T09:09:00' }] }, { type: 'custom_emoji', count: 1, document_id: 'x' }] },
    { id: 9, type: 'message', date: '2026-03-14T09:10:00', from: null, from_id: 'user3', text: 'я удалился' },
    { id: 10, type: 'service', date: '2026-03-14T09:11:00', actor: 'Макс', actor_id: 'user2', action: 'phone_call', duration_seconds: 125, discard_reason: 'hangup', text: '' },
    { id: 11, type: 'message', date: '2026-03-14T09:12:00', from: 'Аня', from_id: 'user1', file: 'files/doc.pdf', mime_type: 'application/pdf', text: '' },
    { id: 12, type: 'message', date: '2026-03-14T09:13:00', from: 'Аня', from_id: 'user1', poll: { question: 'Шашлык?', answers: [] }, text: '' },
    { id: 13, type: 'message', date: '2026-03-14T09:14:00', from: 'Аня', from_id: 'user1', file: NOT_INCLUDED, media_type: 'animation', text: '' },
  ],
};

test('telegram: one chat, every kind of message', () => {
  assert.ok(isTelegram(tg));
  const [chat] = parseTelegram(tg);
  assert.equal(chat.platform, 'telegram');
  assert.equal(chat.title, 'Дача');
  assert.equal(chat.type, 'group');
  assert.deepEqual(chat.participants.map((p) => p.name), ['Аня', 'Макс', 'Deleted Account']);
  assert.equal(chat.service, 1);
  const m = Object.fromEntries(chat.messages.map((x) => [x.id, x]));
  assert.equal(m[2].t, localEpoch(2026, 3, 14, 9, 1, 5), 'wall-clock time, no zone maths');
  assert.equal(m[3].text, 'Смотри https://example.org/a и вот это!');
  assert.deepEqual(m[3].urls, ['https://habr.com/x']);
  assert.equal(m[3].replyTo, 2);
  assert.deepEqual([m[4].kind, m[4].emoji], ['sticker', '😂']);
  assert.deepEqual([m[5].kind, m[5].dur], ['voice', 17]);
  assert.deepEqual([m[6].kind, m[6].dur], ['round', 9]);
  assert.deepEqual([m[7].kind, m[7].text, m[7].edited], ['photo', 'закат', true]);
  assert.equal(m[8].fwd, true, 'forwarded_from: null still means forwarded');
  assert.deepEqual(m[8].reactions, [{ e: '🔥', n: 2, by: [0] }, { e: '', n: 1 }]);
  assert.deepEqual([m[10].kind, m[10].dur, m[10].from], ['call', 125, 1]);
  assert.equal(m[11].kind, 'file');
  assert.equal(m[12].kind, 'poll');
  assert.equal(m[13].kind, 'gif');
});

test('telegram: full account export, personal chats, empty chats dropped', () => {
  const full = {
    about: '…',
    chats: {
      list: [
        { name: 'Пустой', type: 'private_group', id: 1, messages: [] },
        { name: null, type: 'saved_messages', id: 2, messages: [{ id: 1, type: 'message', date: '2026-01-01T00:00:00', from: 'Я', from_id: 'user9', text: 'заметка' }] },
        { name: 'Катя', type: 'personal_chat', id: 3, messages: [
          { id: 1, type: 'message', date: '2026-01-01T10:00:00', from: 'Катя', from_id: 'user5', text: 'привет' },
          { id: 2, type: 'message', date: '2026-01-01T10:01:00', from: 'Я', from_id: 'user9', text: 'привет!' },
        ] },
      ],
    },
    left_chats: { list: [tg] },
  };
  const chats = parseTelegram(full);
  assert.deepEqual(chats.map((c) => [c.title, c.type, c.messages.length]), [['Дача', 'group', 12], ['Катя', 'personal', 2], ['Saved Messages', 'saved', 1]]);
});

test('telegram: rejects other JSON', () => {
  assert.equal(isTelegram({ participants: [], messages: [{ sender_name: 'x', timestamp_ms: 1 }] }), false);
  assert.equal(isTelegram([1, 2, 3]), false);
  assert.throws(() => parseTelegram({ hello: 'world' }), /not_telegram/);
});

test('telegram: demo round trip keeps every statistic', () => {
  const demo = demoChat('ru');
  const [parsed] = parseTelegram(JSON.parse(JSON.stringify(toTelegramJson(demo))));
  assert.equal(parsed.messages.length, demo.messages.length);
  const a = analyze(demo);
  const b = analyze(parsed);
  for (const key of ['messages', 'words', 'emojis', 'links', 'reactions', 'laughs', 'questions', 'voiceSec', 'forwarded', 'edited']) {
    assert.equal(b.totals[key], a.totals[key], key);
  }
  assert.deepEqual(b.people.map((p) => [p.name, p.messages, p.starts, p.medianReply, p.reactionsGiven]), a.people.map((p) => [p.name, p.messages, p.starts, p.medianReply, p.reactionsGiven]));
  assert.deepEqual(b.words.top, a.words.top);
  assert.deepEqual(b.records.streak, a.records.streak);
  // Participant indexes follow order of first appearance, so compare by name.
  const named = (chat, st) => st.awards.map((x) => [x.id, chat.participants[x.idx].name, x.value]);
  assert.deepEqual(named(parsed, b), named(demo, a));
});

// ---------------------------------------------------------------- WhatsApp ---

test('whatsapp: Android, Russian locale', () => {
  const txt = [
    '01.12.2025, 14:05 - Сообщения и звонки защищены сквозным шифрованием. Подробнее.',
    '01.12.2025, 14:05 - Аня создал(-а) группу "Дача"',
    '01.12.2025, 14:06 - Аня: Привет всем',
    'это вторая строка',
    '',
    'и четвёртая',
    '01.12.2025, 14:07 - Макс: <Без медиафайлов>',
    '13.12.2025, 9:15 - ‪+7 999 123-45-67‬: IMG-20251213-WA0001.jpg (файл добавлен)',
    'подпись к фото',
    '13.12.2025, 09:16 - Макс: Данное сообщение удалено',
    '13.12.2025, 09:17 - Аня: уже еду <Сообщение изменено>',
    '13.12.2025, 09:18 - Аня: PTT-20251213-WA0002.opus (файл добавлен)',
    '13.12.2025, 09:19 - Макс: местоположение: https://maps.google.com/?q=55.75,37.61',
    '13.12.2025, 09:20 - Макс покинул(-а) группу',
  ].join('\n');
  assert.ok(isWhatsApp(txt));
  const chat = parseWhatsApp(txt, { fileName: 'Чат WhatsApp с Дача.txt' });
  assert.equal(chat.platform, 'whatsapp');
  assert.equal(chat.title, 'Дача');
  assert.equal(chat.type, 'group');
  assert.equal(chat.dateOrder, 'dmy');
  assert.deepEqual(chat.participants.map((p) => p.name), ['Аня', 'Макс', '+7 999 123-45-67']);
  assert.equal(chat.service, 3);
  assert.deepEqual(chat.messages.map((m) => m.kind), ['text', 'media', 'photo', 'deleted', 'text', 'voice', 'location']);
  assert.equal(chat.messages[0].text, 'Привет всем\nэто вторая строка\n\nи четвёртая');
  assert.equal(chat.messages[0].t, localEpoch(2025, 12, 1, 14, 6));
  assert.equal(chat.messages[2].text, 'подпись к фото');
  assert.equal(chat.messages[2].t, localEpoch(2025, 12, 13, 9, 15));
  assert.deepEqual([chat.messages[4].text, chat.messages[4].edited], ['уже еду', true]);
});

test('whatsapp: iOS, US locale, 12-hour clock, system lines authored by the group', () => {
  const txt = [
    '[12/1/25, 2:05:33 PM] Lake House: ‎Messages and calls are end-to-end encrypted.',
    '[12/1/25, 2:05:40 PM] Emma: ‎Emma created this group',
    '[12/1/25, 2:06:00 PM] Emma: hello there',
    '‎[12/1/25, 2:07:10 PM] ~ Max: ‎image omitted',
    '[12/13/25, 12:00:01 AM] Emma: midnight',
    '[12/13/25, 12:30:00 PM] Max: noon',
    '‎[12/13/25, 12:31:00 PM] Max: ‎<attached: 00000012-AUDIO-2025-12-13-12-31-00.opus>',
    '[12/13/25, 12:32:00 PM] Emma: ‎sticker omitted',
    '[12/13/25, 12:33:00 PM] Emma: nice ‎<This message was edited>',
    '[12/13/25, 12:34:00 PM] Max: ‎This message was deleted.',
    '[12/13/25, 12:35:00 PM] Max: POLL:',
    'Pizza or sushi?',
    'OPTION: Pizza (2 votes)',
  ].join('\r\n');
  const chat = parseWhatsApp(txt, { fileName: '_chat.txt' });
  assert.equal(chat.dateOrder, 'mdy');
  assert.equal(chat.title, 'Lake House');
  assert.equal(chat.type, 'group');
  assert.deepEqual(chat.participants.map((p) => p.name), ['Emma', 'Max']);
  assert.deepEqual(chat.messages.map((m) => m.kind), ['text', 'photo', 'text', 'text', 'voice', 'sticker', 'text', 'deleted', 'poll']);
  assert.equal(chat.messages[0].t, localEpoch(2025, 12, 1, 14, 6, 0));
  assert.equal(chat.messages[2].t, localEpoch(2025, 12, 13, 0, 0, 1), '12 AM is midnight');
  assert.equal(chat.messages[3].t, localEpoch(2025, 12, 13, 12, 30, 0), '12 PM is noon');
  assert.deepEqual([chat.messages[6].text, chat.messages[6].edited], ['nice', true]);
});

test('whatsapp: ambiguous dates are settled by chronology', () => {
  // Every number is <= 12, so only the order of time tells D/M from M/D.
  const us = ['1/2/26, 9:00 AM - A: one', '1/3/26, 9:00 AM - B: two', '2/1/26, 9:00 AM - A: three', '2/2/26, 9:00 AM - B: four'].join('\n');
  assert.equal(parseWhatsApp(us).dateOrder, 'mdy');
  const eu = ['02/01/2026, 09:00 - A: one', '03/01/2026, 09:00 - B: two', '01/02/2026, 09:00 - A: three', '02/02/2026, 09:00 - B: four'].join('\n');
  const chat = parseWhatsApp(eu);
  assert.equal(chat.dateOrder, 'dmy');
  assert.equal(chat.messages[2].t, localEpoch(2026, 2, 1, 9, 0));
  assert.equal(chat.title, 'A & B');
  assert.equal(chat.type, 'personal');
  // ISO-like dates (some Asian locales)
  assert.equal(parseWhatsApp('2026/01/05 09:00 - A: hi').dateOrder, 'ymd');
});

test('whatsapp: file-name titles and sniffing', () => {
  assert.equal(titleFromFileName('WhatsApp Chat with Family ❤️.txt'), 'Family ❤️');
  assert.equal(titleFromFileName('WhatsApp Chat - Lake House.zip'), 'Lake House');
  assert.equal(titleFromFileName('Чат WhatsApp с Мама (2).txt'), 'Мама');
  assert.equal(titleFromFileName('_chat.txt'), '');
  assert.equal(isWhatsApp('just a note\nwith two lines'), false);
  assert.equal(isWhatsApp('{"messages": []}'), false);
  assert.throws(() => parseWhatsApp('nothing here'), /not_whatsapp/);
});

for (const style of ['android-ru', 'android-us', 'ios-us']) {
  test(`whatsapp: demo round trip (${style})`, () => {
    const demo = demoChat(style === 'android-ru' ? 'ru' : 'en');
    const parsed = parseWhatsApp(toWhatsAppTxt(demo, style), { fileName: '_chat.txt' });
    assert.equal(parsed.dateOrder, style === 'android-ru' ? 'dmy' : 'mdy');
    assert.equal(parsed.messages.length, demo.messages.length);
    assert.deepEqual(parsed.participants.map((p) => p.name).sort(), demo.participants.map((p) => p.name).sort());
    const a = analyze(demo);
    const b = analyze(parsed);
    assert.equal(b.totals.messages, a.totals.messages);
    assert.equal(b.totals.emojis, a.totals.emojis);
    assert.equal(b.totals.links, a.totals.links);
    assert.equal(b.totals.edited, a.totals.edited - demo.messages.filter((m) => m.edited && m.kind !== 'text').length);
    // WhatsApp cannot tell a forward from an original, so forwarded text counts as the sender's words.
    assert.ok(b.totals.words >= a.totals.words);
    assert.deepEqual(b.people.map((p) => [p.name, p.messages]), a.people.map((p) => [p.name, p.messages]));
    assert.deepEqual(b.timeline.days, a.timeline.days);
    if (style === 'ios-us') {
      assert.equal(b.totals.kinds.sticker, a.totals.kinds.sticker);
      assert.equal(b.totals.kinds.voice, a.totals.kinds.voice);
      assert.equal(parsed.title, demo.title);
    }
  });
}

// --------------------------------------------------- Instagram / Messenger ---

const moji = (s) => Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join('');

test('meta: mojibake, kinds, reactions, noise, multi-part threads', () => {
  assert.equal(fixMojibake(moji('Привет 😂')), 'Привет 😂');
  assert.equal(fixMojibake('plain ascii'), 'plain ascii');
  assert.equal(fixMojibake('Привет'), 'Привет', 'real Unicode is left alone');
  assert.equal(fixMojibake('café'), 'café', 'Latin-1 text that is not UTF-8 bytes is left alone');

  const part1 = {
    participants: [{ name: moji('Аня') }, { name: 'Max' }],
    title: moji('Аня'),
    thread_path: 'inbox/anya_123',
    messages: [
      { sender_name: 'Max', timestamp_ms: 1767268860000, content: 'Liked a message' },
      { sender_name: 'Max', timestamp_ms: 1767268800000, content: moji('Привет!'), reactions: [{ reaction: moji('❤'), actor: moji('Аня') }] },
      { sender_name: moji('Аня'), timestamp_ms: 1767268740000, photos: [{ uri: 'x.jpg' }] },
    ],
  };
  const part2 = {
    participants: part1.participants,
    title: part1.title,
    thread_path: 'inbox/anya_123',
    messages: [
      { sender_name: 'Max', timestamp_ms: 1767268800000, content: moji('Привет!') },
      { sender_name: moji('Аня'), timestamp_ms: 1767182400000, content: 'Max sent an attachment.', share: { link: 'https://instagram.com/reel/1' } },
      { sender_name: 'Max', timestamp_ms: 1767182300000, audio_files: [{ uri: 'a.mp4' }] },
      { sender_name: 'Max', timestamp_ms: 1767182200000, call_duration: 61, content: 'Max started a video chat' },
    ],
  };
  assert.ok(isMeta(part1));
  const chat = parseMeta([part1, part2]);
  assert.equal(chat.platform, 'instagram');
  assert.equal(chat.title, 'Аня');
  assert.equal(chat.type, 'personal');
  assert.deepEqual(chat.participants.map((p) => p.name), ['Аня', 'Max']);
  assert.equal(chat.service, 1);
  assert.deepEqual(chat.messages.map((m) => m.kind), ['call', 'voice', 'other', 'photo', 'text'], 'sorted oldest first, duplicate dropped');
  assert.equal(chat.messages[4].text, 'Привет!');
  assert.deepEqual(chat.messages[4].reactions, [{ e: '❤', n: 1, by: [0] }]);
  assert.deepEqual(chat.messages[2].urls, ['https://instagram.com/reel/1']);
  assert.equal(chat.messages[0].dur, 61);
  assert.throws(() => parseMeta({ nope: true }), /not_meta/);
});

// --------------------------------------------------------------------- ZIP ---

test('zip: write/read round trip, deflate, names in UTF-8', async () => {
  const enc = new TextEncoder();
  const stored = writeZip([
    { name: 'привет.txt', data: enc.encode('раз два три') },
    { name: 'b/empty.bin', data: new Uint8Array(0) },
  ]);
  assert.ok(await looksLikeZip(new Blob([stored])));
  const a = await readZip(new Blob([stored]));
  assert.deepEqual(a.map((e) => [e.name, e.size]), [['привет.txt', 20], ['b/empty.bin', 0]]);
  assert.equal(await a[0].text(), 'раз два три');
  assert.equal((await a[1].bytes()).length, 0);

  const big = 'строка, которая хорошо сжимается\n'.repeat(5000);
  const deflated = await deflatedZip([{ name: '_chat.txt', data: big }, { name: 'photo.jpg', data: new Uint8Array(1000) }]);
  assert.ok(deflated.length < big.length / 10);
  const b = await readZip(new Blob([deflated]));
  assert.equal(await b[0].text(), big);
  await assert.rejects(readZip(new Blob([new Uint8Array(100)])), /zip_broken/);
  assert.equal(await looksLikeZip(new Blob(['[1/2/26, 9:00:00 AM] A: hi'])), false);
});

// -------------------------------------------------------------------- load ---

test('load: sniffs formats, opens archives, merges, reports errors', async () => {
  const demo = demoChat('en');
  const tgJson = JSON.stringify(toTelegramJson(demo));
  const waTxt = toWhatsAppTxt(demo, 'ios-us');
  const waZip = await deflatedZip([{ name: '_chat.txt', data: waTxt }, { name: '00000012-PHOTO-2026-01-01.jpg', data: new Uint8Array(64) }]);
  const blob = (x) => new Blob([x]);

  const one = await loadInputs([{ name: 'result.json', blob: blob(tgJson) }]);
  assert.equal(one.errors.length, 0);
  assert.equal(one.chats.length, 1);
  assert.equal(one.chats[0].platform, 'telegram');
  assert.equal(one.chats[0].messages.length, demo.messages.length);

  const zipped = await loadInputs([{ name: 'WhatsApp Chat - Pizza & Deadlines.zip', blob: blob(waZip) }]);
  assert.equal(zipped.errors.length, 0);
  assert.equal(zipped.chats[0].platform, 'whatsapp');
  assert.equal(zipped.chats[0].title, 'Pizza & Deadlines');
  assert.equal(zipped.chats[0].messages.length, demo.messages.length);

  const noExt = await loadInputs([{ name: 'export', blob: blob(waZip) }]);
  assert.equal(noExt.chats.length, 1, 'ZIP is recognised by its signature');

  const mixed = await loadInputs([
    { name: 'notes.txt', blob: blob('shopping list\nmilk\neggs') },
    { name: 'broken.json', blob: blob('{"messages": [') },
    { name: 'other.json', blob: blob('{"hello": "world"}') },
    { name: 'WhatsApp Chat with Kate.txt', blob: blob('1/2/26, 9:00 AM - Kate: hi\n1/2/26, 9:01 AM - Me: hello') },
  ]);
  assert.deepEqual(mixed.errors.map((e) => [e.name, e.code]), [['notes.txt', 'unknown_format'], ['broken.json', 'bad_json'], ['other.json', 'unknown_json']]);
  assert.deepEqual(mixed.chats.map((c) => c.title), ['Kate']);

  const meta = (n) => JSON.stringify({ participants: [{ name: 'A' }, { name: 'B' }], title: 'A', thread_path: 'inbox/a_1', messages: [{ sender_name: 'A', timestamp_ms: 1767268800000 + n, content: 'part ' + n }] });
  const merged = await loadInputs([{ name: 'message_1.json', blob: blob(meta(1)) }, { name: 'message_2.json', blob: blob(meta(2)) }]);
  assert.equal(merged.chats.length, 1);
  assert.equal(merged.chats[0].messages.length, 2);

  const empty = await loadInputs([{ name: 'empty.zip', blob: blob(writeZip([{ name: 'readme.md', data: new Uint8Array(3) }])) }]);
  assert.deepEqual(empty.errors.map((e) => e.code), ['zip_nothing']);
});

// ------------------------------------------------------------ Telegram HTML ---

test('telegram html: demo round trip across pages', () => {
  const demo = demoChat('ru');
  const pages = toTelegramHtmlPages(demo);
  assert.ok(pages.length >= 12, 'a thousand messages per page');
  const parsed = parseTelegramHtml(pages.slice().reverse());
  assert.equal(parsed.platform, 'telegram');
  assert.equal(parsed.title, demo.title);
  assert.equal(parsed.messages.length, demo.messages.length);
  const a = analyze(demo);
  const b = analyze(parsed);
  for (const key of ['messages', 'words', 'emojis', 'links', 'laughs', 'questions', 'voiceSec', 'roundSec', 'forwarded']) assert.equal(b.totals[key], a.totals[key], key);
  assert.deepEqual(b.totals.kinds, a.totals.kinds);
  assert.deepEqual(b.people.map((p) => [p.name, p.messages, p.words, p.starts, p.medianReply, p.replies]), a.people.map((p) => [p.name, p.messages, p.words, p.starts, p.medianReply, p.replies]));
  assert.deepEqual(b.words.top, a.words.top);
  assert.deepEqual(b.timeline.days, a.timeline.days);
});

test('load: html pages of two chats stay two chats; an index page is ignored', async () => {
  const one = demoChat('ru');
  one.messages = one.messages.slice(0, 2500);
  const two = demoChat('en');
  two.messages = two.messages.slice(0, 1200);
  const index = '<!DOCTYPE html><html><body><div class="page_wrap"><div class="page_header"><div class="content"><div class="text bold">Exported Data</div></div></div><div class="page_body"></div></div></body></html>';
  const inputs = [...toTelegramHtmlPages(one), ...toTelegramHtmlPages(two)].map((p, i) => ({ name: p.name, blob: new Blob([p.text]) }));
  inputs.push({ name: 'export_results.html', blob: new Blob([index]) });
  const r = await loadInputs(inputs);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.chats.map((c) => [c.title, c.messages.length]), [[one.title, 2500], [two.title, 1200]]);
  const alone = await loadInputs([{ name: 'export_results.html', blob: new Blob([index]) }]);
  assert.deepEqual(alone.errors.map((e) => e.code), ['not_telegram_html']);
});

// ------------------------------------------------------------ regressions ---

test('whatsapp: Russian iPhone placeholders are media, not system lines', () => {
  const lines = ['изображение отсутствует', 'видео отсутствует', 'аудиофайл отсутствует', 'стикер отсутствует', 'GIF отсутствует', 'документ отсутствует'];
  const chat = parseWhatsApp(lines.map((l, i) => `[13.12.2025, 14:05:${10 + i}] Аня: \u200e${l}`).join('\n'));
  assert.deepEqual(chat.messages.map((m) => m.kind), ['photo', 'video', 'voice', 'sticker', 'gif', 'file']);
  assert.equal(chat.service, 0);
  // Words that merely start the same way are ordinary text.
  const text = parseWhatsApp(['13.12.2025, 14:05 - Аня: видеокарта сгорела', '13.12.2025, 14:06 - Аня: фотографировать будем?', '13.12.2025, 14:07 - Ann: image is everything'].join('\n'));
  assert.deepEqual(text.messages.map((m) => m.kind), ['text', 'text', 'text']);
});

test('whatsapp: a system line that quotes a colon does not invent a participant', () => {
  const chat = parseWhatsApp(['13.12.2025, 14:05 - Аня изменил(-а) тему на "Дача: планы"', '13.12.2025, 14:06 - Аня: привет', '13.12.2025 г., 14:07 - Иван: здравей'].join('\n'));
  assert.deepEqual(chat.participants.map((p) => p.name), ['Аня', 'Иван']);
  assert.equal(chat.service, 1);
  assert.equal(chat.messages[1].t, localEpoch(2025, 12, 13, 14, 7));
});

test('whatsapp: a message that is mostly whitespace parses in linear time', () => {
  const started = performance.now();
  const chat = parseWhatsApp('13.12.2025, 14:05 - Аня: начало' + ' '.repeat(200000) + 'конец <Сообщение изменено>');
  assert.ok(performance.now() - started < 1000, 'took ' + Math.round(performance.now() - started) + ' ms');
  assert.equal(chat.messages[0].edited, true);
  assert.ok(chat.messages[0].text.endsWith('конец'));
});
