import test from 'node:test';
import assert from 'node:assert/strict';

import { parseTelegramHtml, isTelegramHtml } from '../src/core/parse-telegram-html.js';
import { ParseError } from '../src/core/model.js';

// ---- fixture -------------------------------------------------------------------------
// Pages are built with the exporter's own layout rules (HtmlContext::pushTag / popTag in tdesktop's
// export_output_html.cpp): attributes in alphabetical order, every block tag on its own line with one
// space of indent per level, text at column 0. `inline` and `empty` are the exporter's own flags.
// These rules reproduce a real 2020 export byte for byte; the trees below follow pushMessage().

function html(node, depth = 0) {
  if (typeof node === 'string') return node;
  const [tag, attrs, ...kids] = node;
  const block = !('inline' in attrs);
  const pad = block ? '\n' + ' '.repeat(depth) : '';
  const end = block ? '\n' : '';
  const open = Object.keys(attrs)
    .filter((k) => k !== 'inline' && k !== 'empty')
    .sort()
    .map((k) => ` ${k}="${attrs[k]}"`)
    .join('');
  if ('empty' in attrs) return `${pad}<${tag}${open}/>${end}`;
  const inner = kids.filter(Boolean).map((kid) => html(kid, depth + 1));
  return `${pad}<${tag}${open}>${end}${inner.join('')}${pad}</${tag}>${end}`;
}

const div = (cls, ...kids) => ['div', { class: cls }, ...kids];
const img = (cls, src, style) => ['img', style ? { class: cls, src, style, empty: '' } : { class: cls, src, empty: '' }];

/**
 * composeStart() + pushHeader() + writeDialogOpening(), the entries, then close().
 * In a full account export the header is a link `back` to the list of chats, itself a page (`list`).
 */
function page(title, entries, { prev, next, back, list } = {}) {
  const head = [
    'head',
    {},
    ['meta', { charset: 'utf-8', empty: '' }],
    ['title', { inline: '' }, 'Exported Data'],
    ['meta', { content: 'width=device-width, initial-scale=1.0', name: 'viewport', empty: '' }],
    ['link', { href: 'css/style.css', rel: 'stylesheet', empty: '' }],
    ['script', { src: 'js/script.js', type: 'text/javascript' }],
  ];
  const history = div(
    list ? 'entry_list' : 'history',
    prev && ['a', { class: 'pagination block_link', href: prev }, 'Previous messages'],
    ...entries,
    next && ['a', { class: 'pagination block_link', href: next }, 'Next messages'],
  );
  const name = div('text bold', title);
  const header = back ? ['a', { class: 'content block_link', href: back, onclick: 'return GoBack(this)' }, name] : div('content', name);
  const wrap = div('page_wrap', div('page_header', header), div(list ? 'page_body list_page' : 'page_body chat_page', history));
  return '<!DOCTYPE html>' + html(['html', {}, head, ['body', { onload: 'CheckLocation();' }, wrap]]);
}

const initialsOf = (name) => name.trim().split(' ').map((w) => w[0]).join('');

/** pushUserpic(): reactions add the name as a tooltip, messages do not. */
function userpic(name, size = 42, tooltip = false) {
  const initials = { class: 'initials', style: `line-height: ${size}px` };
  if (tooltip) initials.title = name;
  return ['div', { class: 'userpic userpic3', style: `width: ${size}px; height: ${size}px` }, ['div', initials, initialsOf(name)]];
}

const service = (id, text) => ['div', { class: 'message service', id: 'message' + id }, div('body details', text)];

/**
 * pushMessage(). Without `from` the message is `joined` to the one above: no userpic, no name.
 * `zone` is what v4.0+ adds to the date title; `via` is the inline bot the message was sent through.
 */
function message(id, at, from, content, { zone = ' UTC+03:00', via } = {}) {
  return [
    'div',
    { class: 'message default clearfix' + (from ? '' : ' joined'), id: 'message' + id },
    from && div('pull_left userpic_wrap', userpic(from)),
    div(
      'body',
      ['div', { class: 'pull_right date details', title: at + zone }, at.slice(11, 16)],
      from && div('from_name', from + (via ? ' via @' + via : '')),
      ...content,
    ),
  ];
}

const text = (inner) => div('text', inner);

/** wrapMessageLink(): a plain anchor in this page, a file link when the target is on an earlier one. */
function link(id, file) {
  if (file) return `<a href="${file}#go_to_message${id}">this message</a>`;
  return `<a href="#go_to_message${id}" onclick="return GoToMessage(${id})">this message</a>`;
}
const reply = (id, file) => div('reply_to details', 'In reply to ' + link(id, file));

/**
 * The original author repeats the sender's layout one level down, inside "forwarded body".
 * Like the sender, the author is left out when the forward above has the same one (`from` is null).
 */
function forwarded(from, at, ...content) {
  if (!from) return [div('forwarded body', ...content)];
  const date = `<span class="date details" title="${at} UTC+03:00"> ${at}</span>`;
  return [div('pull_left forwarded userpic_wrap', userpic(from)), div('forwarded body', div('from_name', from + date), ...content)];
}

const NOT_INCLUDED = 'Not included, change data exporting settings to download.';

/** pushGenericMedia(): the box every media falls back to when its file or thumbnail is not there. */
function box(classes, { title, description, status, href, thumb }) {
  const inner = [
    thumb ? img('thumb pull_left', thumb) : div('fill pull_left'),
    div('body', title && div('title bold', title), description && div('description', description), status && div('status details', status)),
  ];
  const media = href
    ? ['a', { class: 'media clearfix pull_left block_link ' + classes, href }, ...inner]
    : div('media clearfix pull_left ' + classes, ...inner);
  return div('media_wrap clearfix', media);
}

/** The same box for media whose file was left out of the export. */
const missing = (classes, title, status) => box(classes, { title, description: NOT_INCLUDED, status });

/** Media exported together with its file: a thumbnail that links to it. */
function thumb(kind, href, ...overlay) {
  const picture = img(kind, href + '_thumb.jpg', 'width: 260px; height: 195px');
  return div('media_wrap clearfix', ['a', { class: kind + '_wrap clearfix pull_left', href }, ...overlay, picture]);
}
const PLAY = div('video_play_bg', div('video_play'));
const GIF = div('video_play_bg', div('gif_play', 'GIF'));

/** Reactions: <span>s since v6.0, <div>s in v5.6–5.10. A count is written only when it exceeds the userpics. */
const reactions = (tag, ...list) => [
  tag,
  { class: 'reactions' },
  ...list.map(({ cls = 'reaction', emoji, by = [], count }) => [
    tag,
    { class: cls },
    [tag, { class: 'emoji' }, emoji],
    by.length && [tag, { class: 'userpics' }, ...by.map((name) => userpic(name, 20, true))],
    count && [tag, { class: 'count' }, String(count)],
  ]),
];

const ANNA = 'Anna Petrova';
const BORIS = 'Boris '; // first name + ' ' + empty last name, exactly as written
const CHANNEL = 'Travel News ';

const FORMATTED =
  'Tom &amp; Jerry said &quot;hi&quot;, it&apos;s &lt;b&gt;not&lt;/b&gt; bold, isn&#39;t it?&#x09;Tab<br>' +
  '<strong>Bold</strong>, <em>italic</em>, <code>code</code>, <a href="https://t.me/boris_k">@boris_k</a>, ' +
  '<a href="" onclick="return ShowHashtag(&quot;trip&quot;)">#trip</a>, ' +
  '<span class="spoiler hidden" onclick="ShowSpoiler(this)"><span aria-hidden="true">secret</span></span><br><br>' +
  '<a href="https://example.com/a?x=1&amp;y=2">https://example.com/a?x=1&amp;y=2</a> and ' +
  '<a href="https://maps.example.org/route">the route</a>';

const PHOTO_BOX = missing('media_photo', 'Photo', '1280×960, 245.3 KB');
const ROUND_FILE = 'round_video_messages/file_1.mp4';
const ROUND = { title: 'Video message', status: '01:05', href: ROUND_FILE, thumb: ROUND_FILE + '_thumb.jpg' };
const MAP_LINK = 'https://maps.google.com/maps?q=55.751244,37.618423&amp;ll=55.751244,37.618423&amp;z=16';
const PLACE = { title: 'Location', status: '55.751244, 37.618423', href: MAP_LINK };
const CHEAP = text('Flights are <strong>cheap</strong>');

// A private chat, exported by Anna.
const PAGE1 = page(
  BORIS,
  [
    service(-1, '14 March 2026'),
    message(101, '14.03.2026 21:15:07', ANNA, [text('Hi Boris!')]),
    message(102, '14.03.2026 21:15:40', null, [text(FORMATTED)]),
    service(103, 'Anna Petrova pinned ' + link(101)),
    message(104, '14.03.2026 21:20:00', BORIS, [reply(101), text('Hello!')]),
    // Forwards sent in one go. The second has the same sender and author as the first and names neither.
    message(105, '14.03.2026 21:21:00', BORIS, forwarded('Clara Zetkin', '10.03.2026 09:00:00', CHEAP)),
    message(106, '14.03.2026 21:21:00', null, forwarded(null, null, text('One more'))),
    // A channel is named on each of its posts, so the fourth has an author but no sender.
    message(107, '14.03.2026 21:21:05', BORIS, forwarded(CHANNEL, '10.03.2026 09:05:00', text('Channel post'))),
    message(108, '14.03.2026 21:21:05', null, forwarded(CHANNEL, '10.03.2026 09:06:00', PHOTO_BOX, text('See the map'))),
    message(109, '14.03.2026 21:30:00', ANNA, [PHOTO_BOX, text('Look')]),
    message(110, '14.03.2026 21:30:10', null, [thumb('photo', 'photos/photo_1@14-03-2026_21-30-10.jpg')]),
    message(111, '14.03.2026 21:30:20', null, [missing('media_photo', 'Sticker', '😂, 23.4 KB')]),
    message(112, '14.03.2026 21:30:30', null, [thumb('sticker', 'stickers/sticker.webp')]),
    message(113, '14.03.2026 21:40:00', BORIS, [missing('media_voice_message', 'Voice message', '00:12, 23.4 KB')]),
    message(114, '14.03.2026 21:40:30', null, [box('media_video', ROUND)]),
    message(115, '14.03.2026 21:41:00', null, [thumb('video_file', 'video_files/trip.mp4', PLAY, div('video_duration', '1:02:03'))]),
    message(116, '14.03.2026 21:41:30', null, [missing('media_video', 'Video file', '02:30, 15.2 MB')]),
    message(117, '14.03.2026 21:42:00', null, [missing('media_video', 'Animation', '1.2 MB')]),
    message(118, '14.03.2026 21:42:30', null, [thumb('animated', 'video_files/cat.mp4', GIF)]),
    message(119, '14.03.2026 21:50:00', ANNA, [box('media_file', { title: 'tickets.pdf', status: '1.2 MB', href: 'files/tickets.pdf' })]),
    message(120, '14.03.2026 21:50:30', null, [missing('media_audio_file', 'Artist – Song', '03:25, 4.5 MB')]),
    message(121, '14.03.2026 21:51:00', null, [box('media_location', PLACE)]),
    message(122, '14.03.2026 21:51:30', null, [box('media_contact', { title: 'Clara Zetkin', status: '+49 30 1234567' })]),
    message(123, '14.03.2026 21:52:00', null, [box('media_invoice', { title: 'Tickets', description: 'Two seats', status: '€40.00' })]),
    // A phone call is an ordinary message with a call box, not a service entry.
    message(124, '14.03.2026 22:00:00', BORIS, [box('media_call success', { title: 'Anna Petrova', status: 'Incoming (75 seconds)' })]),
    message(125, '14.03.2026 22:05:00', ANNA, [box('media_call', { title: 'Boris', status: 'Cancelled' })]),
    message(126, '14.03.2026 22:10:00', BORIS, [
      text('Deal?'),
      reactions('span', { cls: 'reaction active', emoji: '👍', by: [ANNA, 'Boris'] }, { emoji: '❤', by: ['Boris'] }),
    ]),
    service(127, 'This message is not supported by this version of Telegram Desktop. Please update the application.'),
    message(128, '14.03.2026 22:20:00', ANNA, [thumb('animated', 'video_files/hi.mp4', GIF)], { via: 'gif' }),
    message(129, '14.03.2026 23:50:00', ANNA, [text('Good night')]),
  ],
  { next: 'messages2.html' },
);

const PAGE2 = page(
  BORIS,
  [
    service(-2, '14 March 2026'),
    message(201, '14.03.2026 23:50:00', BORIS, [reply(101, 'messages.html'), text('Sleep well')]),
    message(202, '14.03.2026 23:50:30', null, [text('zzz')]),
  ],
  { prev: 'messages.html' },
);

const at = (y, mo, d, h, mi, s) => Date.UTC(y, mo - 1, d, h, mi, s);
const parse = (...pages) => parseTelegramHtml(pages.map(([name, text]) => ({ name, text })));
const chat = parse(['messages.html', PAGE1], ['messages2.html', PAGE2]);
const msg = (id) => chat.messages.find((m) => m.id === id);
const sender = (id) => chat.participants[msg(id).from].name;

// ---- tests ---------------------------------------------------------------------------

test('the fixture has the layout of a real export', () => {
  const one = html(message(245235, '04.06.2020 14:16:12', 'Anna Petrova', [text('First message in this chat.')], { zone: '' }), 5);
  const real = `
     <div class="message default clearfix" id="message245235">

      <div class="pull_left userpic_wrap">

       <div class="userpic userpic3" style="width: 42px; height: 42px">

        <div class="initials" style="line-height: 42px">
AP
        </div>

       </div>

      </div>

      <div class="body">

       <div class="pull_right date details" title="04.06.2020 14:16:12">
14:16
       </div>

       <div class="from_name">
Anna Petrova
       </div>

       <div class="text">
First message in this chat.
       </div>

      </div>

     </div>
`;
  assert.equal(one, real);
  assert.ok(PAGE1.startsWith('<!DOCTYPE html>\n<html>\n\n <head>\n\n  <meta charset="utf-8"/>\n<title>Exported Data</title>\n'));
  assert.ok(PAGE1.includes('\n    <div class="content">\n\n     <div class="text bold">\nBoris \n     </div>\n'));
});

test('isTelegramHtml sniffs export pages only', () => {
  assert.equal(isTelegramHtml(PAGE1), true);
  assert.equal(isTelegramHtml(PAGE2), true);
  assert.equal(isTelegramHtml('[14.03.2026, 21:15:07] Anna Petrova: Hi Boris!'), false);
  assert.equal(isTelegramHtml('14/03/2026, 21:15 - Anna Petrova: Hi Boris!'), false);
  assert.equal(isTelegramHtml('{"name": "Boris", "type": "personal_chat", "id": 1, "messages": []}'), false);
  assert.equal(isTelegramHtml('<!DOCTYPE html><html><body><div class="message">Hi</div></body></html>'), false);
  assert.equal(isTelegramHtml(''), false);
  assert.equal(isTelegramHtml(undefined), false);
});

test('chat header, participants and service entries', () => {
  assert.equal(chat.platform, 'telegram');
  assert.equal(chat.title, 'Boris');
  assert.equal(chat.type, 'personal');
  assert.deepEqual(chat.participants, [
    { name: 'Anna Petrova', id: 'name:Anna Petrova' },
    { name: 'Boris', id: 'name:Boris' },
  ]);
  // The pinned and the unsupported message count; the date separators (negative ids) do not.
  assert.equal(chat.service, 2);
  assert.deepEqual(chat.warnings, []);
  assert.equal(chat.messages.length, 29);
});

test('a chat from a full account export, dropped together with the list of chats', () => {
  const list = page('Chats', [], { back: '../export_results.html', list: true });
  const entries = [service(-1, '1 May 2026'), message(1, '01.05.2026 10:00:00', ANNA, [text('Hi')])];
  const first = page(BORIS, entries, { back: '../../lists/chats.html' });
  assert.ok(first.includes('<a class="content block_link" href="../../lists/chats.html" onclick="return GoBack(this)">'));
  assert.equal(isTelegramHtml(list), true);
  const parsed = parse(['chats.html', list], ['messages.html', first]);
  assert.equal(parsed.title, 'Boris');
  assert.equal(parsed.messages.length, 1);
  assert.throws(() => parse(['chats.html', list]), { code: 'not_telegram_html' });
});

test('a message, and one joined to it', () => {
  assert.deepEqual(msg(101), { t: at(2026, 3, 14, 21, 15, 7), from: 0, text: 'Hi Boris!', kind: 'text', id: 101 });
  assert.equal(msg(102).from, 0);
  assert.equal(msg(102).t, at(2026, 3, 14, 21, 15, 40));
  assert.equal(sender(104), 'Boris');
  assert.equal(sender(202), 'Boris');
  // A page cut in the middle: nobody above to join to.
  const cut = parse(['messages.html', page(BORIS, [message(9, '01.05.2026 10:00:00', null, [text('Hm')])])]);
  assert.deepEqual(cut.participants, [{ name: 'Deleted Account', id: 'name:Deleted Account' }]);
});

test('text: line breaks, formatting, entities, hidden links', () => {
  assert.equal(
    msg(102).text,
    'Tom & Jerry said "hi", it\'s <b>not</b> bold, isn\'t it?\tTab\n' +
      'Bold, italic, code, @boris_k, #trip, secret\n\n' +
      'https://example.com/a?x=1&y=2 and the route',
  );
  // Only the formatted link hides its target; the bare URL and the mention show theirs.
  assert.deepEqual(msg(102).urls, ['https://maps.example.org/route']);
  assert.equal(msg(101).urls, undefined);
});

test('replies point at a message id, on this page or an earlier one', () => {
  assert.equal(msg(104).replyTo, 101);
  assert.equal(msg(201).replyTo, 101);
  assert.equal(msg(101).replyTo, undefined);
});

test('forwarded messages keep their sender, not the original author', () => {
  for (const id of [105, 106, 107, 108]) {
    assert.equal(msg(id).fwd, true, `message ${id} is forwarded`);
    assert.equal(sender(id), 'Boris', `message ${id} is from Boris`);
  }
  assert.equal(msg(105).text, 'Flights are cheap');
  assert.deepEqual([msg(108).kind, msg(108).text], ['photo', 'See the map']);
  assert.equal(msg(104).fwd, undefined);
  assert.equal(chat.participants.length, 2);
});

test('media kinds and durations', () => {
  const seen = chat.messages.filter((m) => m.id >= 109 && m.id <= 123).map((m) => [m.id, m.kind, m.dur ?? null, m.text]);
  assert.deepEqual(seen, [
    [109, 'photo', null, 'Look'],
    [110, 'photo', null, ''],
    [111, 'sticker', null, ''],
    [112, 'sticker', null, ''],
    [113, 'voice', 12, ''],
    [114, 'round', 65, ''],
    [115, 'video', 3723, ''],
    [116, 'video', 150, ''],
    [117, 'gif', null, ''],
    [118, 'gif', null, ''],
    [119, 'file', null, ''],
    [120, 'audio', 205, ''],
    [121, 'location', null, ''],
    [122, 'contact', null, ''],
    [123, 'other', null, ''],
  ]);
});

test('phone calls become call messages with a duration', () => {
  assert.deepEqual(msg(124), { t: at(2026, 3, 14, 22, 0, 0), from: 1, text: '', kind: 'call', id: 124, dur: 75 });
  assert.deepEqual(msg(125), { t: at(2026, 3, 14, 22, 5, 0), from: 0, text: '', kind: 'call', id: 125, dur: 0 });
});

test('reactions: without a count, every reactor has a userpic', () => {
  assert.deepEqual(msg(126).reactions, [
    { e: '👍', n: 2, by: [0, 1] },
    { e: '❤', n: 1, by: [1] },
  ]);
  assert.equal(msg(101).reactions, undefined);
});

test('an inline bot is not part of the sender name', () => {
  assert.ok(PAGE1.includes('\nAnna Petrova via @gif\n'));
  assert.equal(sender(128), 'Anna Petrova');
  assert.equal(msg(128).kind, 'gif');
});

test('pages are merged in file order, whatever order they come in', () => {
  const shuffled = parse(['messages2.html', PAGE2], ['messages.html', PAGE1]);
  assert.deepEqual(shuffled, chat);
  // 129 and 201 share a second: only the page number keeps them in order.
  assert.deepEqual(shuffled.messages.slice(-3).map((m) => m.id), [129, 201, 202]);
  assert.equal(shuffled.messages[0].id, 101);

  const tiny = (id) => page(BORIS, [service(-1, '1 May 2026'), message(id, '01.05.2026 10:00:00', ANNA, [text('page of ' + id)])]);
  const numeric = parse(['messages10.html', tiny(3)], ['messages2.html', tiny(2)], ['messages.html', tiny(1)]);
  assert.deepEqual(numeric.messages.map((m) => m.id), [1, 2, 3]);
});

test('a page given twice adds nothing, but an id reused at another time is another message', () => {
  const twice = parse(['messages.html', PAGE1], ['messages2.html', PAGE2], ['messages (1).html', PAGE1]);
  assert.equal(twice.messages.length, chat.messages.length);
  assert.equal(twice.service, chat.service);

  // A supergroup export starts with the history of the basic group it was upgraded from.
  const before = page('Club ', [service(-1, '1 May 2020'), message(7, '01.05.2020 10:00:00', ANNA, [text('old group')])]);
  const after = page('Club ', [service(-2, '1 May 2026'), message(7, '01.05.2026 10:00:00', ANNA, [text('supergroup')])]);
  const both = parse(['messages.html', before], ['messages2.html', after]);
  assert.deepEqual(both.messages.map((m) => m.text), ['old group', 'supergroup']);
});

test('exports made before v4.0: no time zone in the date, no title on the forwarded date', () => {
  const forward = [
    div('pull_left forwarded userpic_wrap', userpic(ANNA)),
    div('forwarded body', div('from_name', ANNA + '<span class="details"> 01.06.2020 08:00:00</span>'), text('Old forward')),
  ];
  const old = page(BORIS, [
    service(-1, '4 June 2020'),
    message(1, '04.06.2020 14:16:12', BORIS, [text('First')], { zone: '' }),
    message(2, '04.06.2020 14:16:13', BORIS, forward, { zone: '' }),
  ]);
  const parsed = parse(['messages.html', old]);
  assert.deepEqual(parsed.messages, [
    { t: at(2020, 6, 4, 14, 16, 12), from: 0, text: 'First', kind: 'text', id: 1 },
    { t: at(2020, 6, 4, 14, 16, 13), from: 0, text: 'Old forward', kind: 'text', id: 2, fwd: true },
  ]);
  assert.deepEqual(parsed.participants, [{ name: 'Boris', id: 'name:Boris' }]);
});

test('layout does not matter: CRLF line ends, no line breaks at all', () => {
  const again = (change) => parse(['messages.html', change(PAGE1)], ['messages2.html', change(PAGE2)]);
  assert.deepEqual(again((page) => page.replace(/\n/g, '\r\n')), chat);
  assert.deepEqual(again((page) => page.replace(/\n */g, '')), chat);
});

test('a rich message (v7.0+) is read as its text, without the labels of the media inside', () => {
  // RichHtmlRenderer: the text div itself is written inline, its blocks one per line.
  const block = (tag, cls, kind, more, ...kids) => [tag, { class: 'rich_block ' + cls, 'data-rich-kind': kind, ...more }, ...kids];
  const paragraph = (inner) => block('p', 'rich_paragraph', 'paragraph', { dir: 'auto' }, inner);
  const caption = ['figcaption', { class: 'rich_media_caption', dir: 'auto' }, div('rich_caption_text', 'The harbour')];
  const rich = [
    'div',
    { class: 'text rich_message', 'data-rich-message': '5', 'data-rich-part': 'false', dir: 'auto', inline: '' },
    paragraph('First <strong>paragraph</strong>'),
    block('blockquote', 'rich_quote', 'quote', {}, div('rich_quote_body', 'A quote &amp; more')),
    block('figure', 'rich_media_item', 'photo', { 'data-photo-id': '77', 'data-spoiler': 'false' }, PHOTO_BOX, caption),
    paragraph('Last one'),
  ];
  const liked = reactions('span', { emoji: '👍', count: 2 });
  const entries = [service(-1, '1 May 2026'), message(5, '01.05.2026 10:00:00', ANNA, [rich, liked])];
  assert.deepEqual(parse(['messages.html', page(BORIS, entries)]).messages, [
    {
      t: at(2026, 5, 1, 10, 0, 0),
      from: 0,
      text: 'First paragraph\nA quote & more\nThe harbour\nLast one',
      kind: 'text',
      id: 5,
      reactions: [{ e: '👍', n: 2 }],
    },
  ]);
});

test('a group: more than two people, polls, reaction counts', () => {
  const custom = '<a href = "5368324170671202286">👋</a>';
  const poll = div(
    'media_wrap clearfix',
    div(
      'media_poll',
      div('question bold', 'Where to?'),
      div('details', 'Anonymous poll'),
      div('answer', '- Sea <span class="details">2 votes</span>'),
      div('answer', '- Mountains'),
      div('total details&#x09;', '2 votes'),
    ),
  );
  // Written by v5.6–5.10, when reactions were <div>s.
  const reacted = reactions(
    'div',
    { emoji: '🔥', by: [ANNA, 'Clara Zetkin'], count: 5 },
    { cls: 'reaction paid', emoji: '⭐', count: 3 },
    { emoji: custom, count: 2 },
  );
  const group = parse([
    'messages.html',
    page('Weekend trip ', [
      service(-1, '2 May 2026'),
      service(10, 'Anna Petrova created group &laquo;Weekend trip&raquo; with members Boris and Clara Zetkin'),
      message(11, '02.05.2026 10:00:00', ANNA, [poll]),
      message(12, '02.05.2026 10:01:00', BORIS, [text('Sea!'), reacted]),
    ]),
  ]);
  assert.equal(group.title, 'Weekend trip');
  // Clara never wrote, but her reaction makes her the third person.
  assert.deepEqual(group.participants.map((p) => p.name), ['Anna Petrova', 'Boris', 'Clara Zetkin']);
  assert.equal(group.type, 'group');
  assert.equal(group.service, 1);
  assert.deepEqual(group.messages[0], { t: at(2026, 5, 2, 10, 0, 0), from: 0, text: '', kind: 'poll', id: 11 });
  assert.deepEqual(group.messages[1].reactions, [
    { e: '🔥', n: 5, by: [0, 2] },
    { e: '⭐', n: 3 },
    { e: '', n: 2 }, // a custom emoji: the file only has a placeholder for it
  ]);
});

test('errors', () => {
  const code = (pages) => {
    try {
      parseTelegramHtml(pages);
    } catch (err) {
      assert.ok(err instanceof ParseError);
      return err.code;
    }
    return 'no error';
  };
  const only = (...entries) => [{ name: 'messages.html', text: page(BORIS, entries) }];
  assert.equal(code([]), 'not_telegram_html');
  assert.equal(code([{ name: 'index.html', text: '<!DOCTYPE html><html><body><p>Hello</p></body></html>' }]), 'not_telegram_html');
  assert.equal(code(only(service(-1, 'No exported messages'))), 'empty_chat');
  assert.equal(code(only(service(-1, '14 March 2026'), service(5, 'History cleared'))), 'empty_chat');
});
