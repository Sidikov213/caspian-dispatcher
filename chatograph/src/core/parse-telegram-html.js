// Telegram Desktop export, human-readable HTML ("messages.html", "messages2.html", …).
// The markup is the one the exporter writes, checked from v1.3.14 (2018) to v7.4:
// https://github.com/telegramdesktop/tdesktop/blob/dev/Telegram/SourceFiles/export/output/export_output_html.cpp

import { People, sortMessages, ParseError } from './model.js';

// Every entry of the history. Ids below zero are the date separators the exporter adds itself.
const RE_MESSAGE = /<div class="message ([^"<>]*)"[^<>]*? id="message(-?\d+)"/g;

// "14.03.2026 21:15:07", since v4.0 followed by " UTC+03:00".
const RE_DATE = /class="pull_right date details" title="(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d):(\d\d)/;
// The sender; a message `joined` to the one above has none. A forwarded message goes on in a block
// of its own, where the same class names the original author.
const RE_FROM = /<div class="from_name">([\s\S]*?)<\/div>/;
const FORWARDED = '<div class="forwarded body">';
// The link is "#go_to_message12", or "messages.html#go_to_message12" for an earlier page.
const RE_REPLY = /<div class="reply_to details">\s*In reply to <a href="[^"]*#go_to_message(\d+)"/;
// "text rich_message" (v7.0+) is an article-like text with blocks and media inside.
const RE_TEXT = /<div class="text(?: rich_message)?"[^<>]*>/;
const RE_MEDIA = /<div class="media_wrap clearfix">\s*<(?:div|a) class="(?:media clearfix pull_left (?:block_link )?)?(\w+)/;
const RE_MEDIA_TITLE = /<div class="title bold">([^<]*)<\/div>/;
const RE_MEDIA_STATUS = /<div class="(?:status details|video_duration)">([^<]*)<\/div>/;
const RE_MEDIA_LABEL = /<div class="(?:title bold|description|status details|video_duration|gif_play)">[^<]*<\/div>/g;
const RE_PAGE_TITLE = /<div class="text bold">([^<]*)</;

// The box inside a media wrapper names the media. When the files were not exported, a photo and a
// sticker, or a video, a round video and a GIF, share one box and differ only by its title.
const KIND = new Map(
  Object.entries({
    photo_wrap: 'photo',
    video_file_wrap: 'video',
    sticker_wrap: 'sticker',
    animated_wrap: 'gif',
    media_photo: 'photo',
    'media_photo/Sticker': 'sticker',
    media_video: 'video',
    'media_video/Video message': 'round',
    'media_video/Animation': 'gif',
    media_voice_message: 'voice',
    media_audio_file: 'audio',
    media_file: 'file',
    media_poll: 'poll',
    media_location: 'location',
    media_live_location: 'location',
    media_venue: 'location',
    media_contact: 'contact',
    // A phone call is not a service entry here: it is a message with a call box.
    media_call: 'call',
  }),
);

const ENTITY = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', laquo: '«', raquo: '»' }));

/** "&amp;", "&apos;", "&#39;", "&#x09;" -> the character. */
function decode(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITY.get(name) ?? all;
    const code = dec ? +dec : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** Inner HTML -> plain text. */
function plain(html) {
  const text = html
    .replace(/<(?!br\b)[^<>]*>/gi, '')
    // Raw line breaks are the exporter's layout; the ones typed in the message are <br>.
    .replace(/\r?\n\s*/g, '\n')
    .trim()
    .replace(/<br\s*\/?>/gi, '\n');
  return decode(text);
}

/** "Ann Lee via @gif" -> "Ann Lee": the exporter appends the inline bot to the sender's name. */
const personName = (html) => plain(html).replace(/\s+/g, ' ').replace(/ via @\w+$/, '');

/** Inner HTML of the <div> whose opening tag ends at `from`. Divs nest only in rich messages. */
function innerDiv(html, from) {
  const re = /<(\/?)div\b/g;
  re.lastIndex = from;
  for (let depth = 1, m; (m = re.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (!depth) return html.slice(from, m.index);
  }
  return html.slice(from);
}

/** "01:05" or "1:02:03" on media, "Outgoing (75 seconds)" on calls -> seconds. */
function seconds(status) {
  const clock = /^(?:(\d+):)?(\d\d):(\d\d)/.exec(status);
  if (clock) return (+clock[1] || 0) * 3600 + +clock[2] * 60 + +clock[3];
  const call = /\((\d+) seconds\)/.exec(status);
  return call ? +call[1] : 0;
}

/** Targets of formatted links. Plain URLs and @mentions already show where they lead. */
function hiddenLinks(html) {
  const urls = [];
  if (!html.includes('<a href="http')) return urls;
  for (const [, href, label] of html.matchAll(/<a href="(https?:\/\/[^"]+)">([^<]*)<\/a>/g)) {
    const url = decode(href);
    const shown = plain(label).toLowerCase();
    if (!/^(?:@|https?:\/\/|www\.)/.test(shown) && !url.toLowerCase().includes(shown)) urls.push(url);
  }
  return urls;
}

/**
 * Reactions (v5.6+; <div>s at first, <span>s since v6.0): the emoji, the userpics of recent
 * reactors, and a count only when it is larger than the number of userpics.
 */
function parseReactions(html, who) {
  const reactions = [];
  for (const part of html.split(/class="reaction(?: \w+)*">/).slice(1)) {
    const emoji = /class="emoji">([\s\S]*?)<\/(?:span|div)>/.exec(part);
    const count = /class="count">\s*(\d+)/.exec(part);
    const userpics = [...part.matchAll(/<div class="initials"[^<>]*?(?: title="([^"]*)")?>/g)];
    const n = count ? +count[1] : userpics.length;
    if (!emoji || !n) continue;
    // A custom emoji is a link around a placeholder: which emoji it was is not in the file.
    const e = emoji[1].includes('<a') ? '' : plain(emoji[1]);
    const by = userpics.filter((u) => u[1]).map((u) => who(personName(u[1])));
    reactions.push(by.length ? { e, n, by } : { e, n });
  }
  return reactions;
}

/**
 * One message block: its text and what sits above it (reply, forward, media), then the reactions.
 * @returns {import('./model.js').Msg}
 */
function parseMessage(block, t, from, id, who) {
  const open = RE_TEXT.exec(block);
  let body = open ? innerDiv(block, open.index + open[0].length) : '';
  // Media inside a rich message stays a part of its text, minus the labels of the boxes.
  if (body.includes('media_wrap')) body = body.replace(RE_MEDIA_LABEL, '');
  const text = plain(body);

  const above = open ? block.slice(0, open.index) : block;
  const media = RE_MEDIA.exec(above);
  const title = media && RE_MEDIA_TITLE.exec(above);
  const found = media && RE_MEDIA_STATUS.exec(above);
  const status = found ? plain(found[1]) : '';
  const known = media && (KIND.get(media[1] + '/' + (title ? title[1].trim() : '')) || KIND.get(media[1]));

  const msg = { t, from, text, kind: known || (text ? 'text' : 'other'), id };
  const dur = seconds(status);
  if (dur || msg.kind === 'call') msg.dur = dur;
  const reply = RE_REPLY.exec(above);
  if (reply) msg.replyTo = +reply[1];
  if (above.includes(FORWARDED)) msg.fwd = true;
  const urls = hiddenLinks(body);
  if (urls.length) msg.urls = urls;
  const reactionsAt = block.indexOf(' class="reactions">');
  const reactions = reactionsAt < 0 ? [] : parseReactions(block.slice(reactionsAt), who);
  if (reactions.length) msg.reactions = reactions;
  return msg;
}

// Engines cut substrings lazily: a link or a name sliced out of a page would keep the whole page in
// memory for as long as the chat lives. Each message is copied out of its page first.
const copy = (s) => (' ' + s).slice(1);

/** "messages.html" is page 1, "messages2.html" page 2, … */
function pageNumber(name) {
  const m = /(\d+)\.html?$/i.exec(String(name));
  return m ? +m[1] : 1;
}

/** Cheap sniff on the first ~4 KB of a file's text: is this a page of a Telegram Desktop HTML export? */
/** The chat name in a page's header — pages of one chat share it. */
export function htmlChatTitle(text) {
  const m = RE_PAGE_TITLE.exec(text.slice(0, 16384));
  return m ? plain(m[1]) : '';
}

export function isTelegramHtml(text) {
  if (typeof text !== 'string') return false;
  const head = text.slice(0, 4096);
  return head.includes('<div class="page_wrap">') && head.includes('<div class="page_header">');
}

/**
 * @param {Array<{name: string, text: string}>} pages one or more messages*.html files of one chat, in any order
 * @returns {import('./model.js').Chat}
 */
export function parseTelegramHtml(pages) {
  const people = new People();
  const who = (name) => people.get('name:' + name, name);
  const messages = [];
  const seen = new Set();
  let service = 0;
  let entries = 0;
  let title = '';

  const sorted = (Array.isArray(pages) ? pages : [pages])
    .filter((p) => p && typeof p.text === 'string')
    .sort((a, b) => pageNumber(a.name) - pageNumber(b.name));

  for (const { text: html } of sorted) {
    const starts = [...html.matchAll(RE_MESSAGE)];
    entries += starts.length;
    if (!title && starts.length) {
      const header = RE_PAGE_TITLE.exec(html.slice(0, starts[0].index));
      if (header) title = plain(header[1]);
    }
    let prev; // sender of the message above; every page starts with a named one

    for (let i = 0; i < starts.length; i++) {
      const [, classes, idText] = starts[i];
      const id = +idText;
      if (!classes.startsWith('default')) {
        if (id > 0 && !seen.has('service' + id)) {
          seen.add('service' + id);
          service++;
        }
        continue;
      }
      const block = copy(html.slice(starts[i].index, i + 1 < starts.length ? starts[i + 1].index : html.length));
      const date = RE_DATE.exec(block);
      if (!date) continue;
      const t = Date.UTC(+date[3], +date[2] - 1, +date[1], +date[4], +date[5], +date[6]);
      const forwardAt = block.indexOf(FORWARDED);
      const name = RE_FROM.exec(forwardAt < 0 ? block : block.slice(0, forwardAt));
      const from = !name && prev !== undefined ? prev : who(personName(name ? name[1] : '') || 'Deleted Account');
      prev = from;
      // A supergroup's export starts with the basic group it grew from, and their ids overlap:
      // only the same id at the same time is the same message.
      const key = id + '@' + t;
      if (seen.has(key)) continue;
      seen.add(key);
      messages.push(parseMessage(block, t, from, id, who));
    }
  }

  if (!entries) throw new ParseError('not_telegram_html');
  if (!messages.length) throw new ParseError('empty_chat');

  // The file does not say what kind of chat this is; go by how many people take part.
  const type = people.list.length > 2 ? 'group' : 'personal';
  return {
    platform: 'telegram',
    title: title || (type === 'personal' ? people.list.map((p) => p.name).join(' & ') : 'Telegram'),
    type,
    participants: people.list,
    messages: sortMessages(messages),
    service,
    warnings: [],
  };
}
