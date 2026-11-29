// WhatsApp "Export chat" text file (_chat.txt / "WhatsApp Chat with ….txt").
//
// The format is not documented and depends on the phone's locale:
//   Android  01.12.2025, 14:05 - Аня: текст          12/1/25, 2:05 PM - Ann: text
//   iOS      [01.12.2025, 14:05:33] Аня: текст       [12/1/25, 2:05:33 PM] Ann: text
// Lines that do not start with such a header continue the previous message.

import { People, ParseError } from './model.js';

// Direction marks WhatsApp sprinkles around names, numbers and system text.
const MARKS = /[‎‏‪-‮⁦-⁩﻿]/g;

const HEADER =
  /^\[?(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?:\s?г\.)?,?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*([AaPp])\.?\s?[Mm]\.?)?(?:\]\s?|\s+[-–]\s+)(.*)$/;

const DELETED = new Set(
  [
    'this message was deleted', 'you deleted this message',
    'данное сообщение удалено', 'вы удалили данное сообщение', 'это сообщение удалено', 'сообщение удалено',
    'вы удалили это сообщение',
    'este mensaje fue eliminado', 'eliminaste este mensaje', 'se eliminó este mensaje',
    'diese nachricht wurde gelöscht', 'du hast diese nachricht gelöscht',
    'esta mensagem foi apagada', 'você apagou esta mensagem', 'mensagem apagada',
    'ce message a été supprimé', 'vous avez supprimé ce message',
    'questo messaggio è stato eliminato', 'hai eliminato questo messaggio',
    'це повідомлення видалено', 'ви видалили це повідомлення',
  ]
);

// Anchored at the end and tried only when the text ends with ">": a leading \s* here would
// make a message that is mostly whitespace take quadratic time.
const EDITED =
  /<(?:this message was edited|сообщение изменено|это сообщение изменено|это сообщение было изменено|se editó este mensaje|diese nachricht wurde bearbeitet|mensagem editada|ce message a été modifié|questo messaggio è stato modificato|це повідомлення змінено)>$/i;

// JavaScript's \b only knows ASCII word characters, so "изображение отсутствует" needs a Unicode-aware boundary.
const END = '(?![\\p{L}\\p{N}])';
const kindRe = (words) => new RegExp('^(?:' + words + ')' + END, 'iu');
const OMITTED_KIND = [
  [kindRe('image|изображение|фото|фотография|imagen|bild|imagem|immagine|зображення'), 'photo'],
  [kindRe('video|видео|vídeo|відео'), 'video'],
  [kindRe('audio|аудио|аудиофайл|аудиозапись|аудіо'), 'voice'],
  [kindRe('sticker|стикер|наклейка|стікер'), 'sticker'],
  [kindRe('gif'), 'gif'],
  [kindRe('document|документ|documento|dokument'), 'file'],
  [kindRe('contact card|карточка контакта|контакт|tarjeta de contacto'), 'contact'],
];
const OMITTED_TAIL = /(?:^|\s)(?:omitted|отсутствует|пропущено|пропущен|пропущена|omitido|omitida|weggelassen|omis|omesso)$/iu;

const EXT_KIND = {
  jpg: 'photo', jpeg: 'photo', png: 'photo', heic: 'photo', webp: 'sticker',
  mp4: 'video', mov: 'video', '3gp': 'video', mkv: 'video', avi: 'video',
  opus: 'voice', ogg: 'voice', m4a: 'audio', mp3: 'audio', aac: 'audio', amr: 'voice', wav: 'audio',
  vcf: 'contact',
};

function kindFromFile(name) {
  const ext = (/\.(\w{2,5})$/.exec(name) || [])[1];
  const up = name.toUpperCase();
  if (/\bGIF\b|^GIF-/.test(up)) return 'gif';
  if (/STICKER|^STK-/.test(up)) return 'sticker';
  if (/PTT/.test(up)) return 'voice';
  if (ext && EXT_KIND[ext.toLowerCase()]) return EXT_KIND[ext.toLowerCase()];
  return 'file';
}

/**
 * Decide what a message body is.
 * @returns {{kind: string, text: string, edited?: boolean} | null} null = system line
 */
function classify(body) {
  const lrm = /^[‎‏]/.test(body);
  let text = body.replace(MARKS, '');
  let edited = false;
  const tail = text.trimEnd();
  if (tail.endsWith('>') && EDITED.test(tail)) {
    text = tail.replace(EDITED, '').trimEnd();
    edited = true;
  }
  const first = text.split('\n', 1)[0].trim();
  const low = first.toLowerCase().replace(/\.$/, '');
  const rest = text.includes('\n') ? text.slice(text.indexOf('\n') + 1).trim() : '';
  const done = (kind, t = '') => (edited ? { kind, text: t, edited } : { kind, text: t });

  if (DELETED.has(low)) return done('deleted');

  // <Media omitted>, <Без медиафайлов>, <attached: 0001-PHOTO-….jpg>
  const angle = /^<([^<>]{3,90})>$/.exec(first);
  if (angle) {
    const inner = angle[1];
    const file = /^[^:]{3,20}:\s*(\S.*\.\w{2,5})$/.exec(inner);
    if (file) return done(kindFromFile(file[1]), rest);
    return done('media', rest);
  }

  // IMG-20251201-WA0001.jpg (file attached)
  const attached = /^(\S[^\n]*\.\w{2,5}) \([^()\n]{3,40}\)$/.exec(first);
  if (attached) return done(kindFromFile(attached[1]), rest);

  if (lrm || OMITTED_TAIL.test(low)) {
    if (low.length <= 60) {
      for (const [re, kind] of OMITTED_KIND) if (re.test(low)) return done(kind, rest);
    }
    if (lrm) return null; // iOS marks system lines with a leading LRM
  }

  if (/^[^\s:]{3,20}: https:\/\/maps\.google\.com\/\?q=/.test(first)) return done('location');
  if (/^(?:POLL|ОПРОС|ENCUESTA|UMFRAGE|ENQUETE|SONDAGE|SONDAGGIO|ОПИТУВАННЯ):$/.test(first) && rest) return done('poll', '');
  if (low === 'null' && !rest) return done('other');

  return done('text', text.trim());
}

/** Work out whether dates are D/M/Y, M/D/Y or Y/M/D. */
function detectOrder(entries) {
  let yearFirst = 0;
  let aBig = 0;
  let bBig = 0;
  for (const e of entries) {
    if (e.a > 31 || String(e.aRaw).length === 4) yearFirst++;
    if (e.a > 12) aBig++;
    if (e.b > 12) bBig++;
  }
  if (yearFirst > entries.length / 2) return 'ymd';
  if (aBig && !bBig) return 'dmy';
  if (bBig && !aBig) return 'mdy';
  // Ambiguous: exports are chronological, so the wrong order jumps backwards.
  const violations = (order) => {
    let v = 0;
    let prev = -Infinity;
    for (const e of entries) {
      const t = stamp(e, order);
      if (t < prev) v++;
      prev = t;
    }
    return v;
  };
  return violations('mdy') < violations('dmy') ? 'mdy' : 'dmy';
}

function stamp(e, order) {
  let y, mo, d;
  if (order === 'ymd') [y, mo, d] = [e.a, e.b, e.c];
  else if (order === 'mdy') [mo, d, y] = [e.a, e.b, e.c];
  else [d, mo, y] = [e.a, e.b, e.c];
  if (y < 100) y += 2000;
  let h = e.h;
  if (e.ap) {
    const pm = e.ap === 'p' || e.ap === 'P';
    if (pm && h < 12) h += 12;
    else if (!pm && h === 12) h = 0;
  }
  return Date.UTC(y, mo - 1, d, h, e.mi, e.s);
}

const TITLE_PREFIX =
  /^(?:WhatsApp Chat with|WhatsApp Chat -|Чат WhatsApp с|Чат WhatsApp -|Chat de WhatsApp con|WhatsApp-Chat mit|Conversa do WhatsApp com|Discussion WhatsApp avec|Chat WhatsApp con|Чат WhatsApp з)\s+/i;

/** "WhatsApp Chat with Family.txt" -> "Family"; "_chat.txt" -> "". */
export function titleFromFileName(name = '') {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.(txt|zip)$/i, '').replace(/\s*\(\d+\)$/, '');
  if (TITLE_PREFIX.test(base)) return base.replace(TITLE_PREFIX, '').trim();
  return '';
}

/** Does this text look like a WhatsApp export? */
export function isWhatsApp(text) {
  let hits = 0;
  let seen = 0;
  let pos = 0;
  while (pos < text.length && seen < 40) {
    let end = text.indexOf('\n', pos);
    if (end === -1) end = text.length;
    const line = text.slice(pos, end).replace(MARKS, '').replace(/\r$/, '');
    pos = end + 1;
    if (!line) continue;
    seen++;
    if (HEADER.test(line)) hits++;
  }
  return hits >= 1 && hits >= seen / 4;
}

/**
 * @param {string} text contents of the exported .txt
 * @param {{fileName?: string}} [opts]
 * @returns {import('./model.js').Chat}
 */
export function parseWhatsApp(text, opts = {}) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split('\n');
  /** raw entries: date parts + everything after the header */
  const entries = [];
  let cur = null;
  for (let raw of lines) {
    if (raw.endsWith('\r')) raw = raw.slice(0, -1);
    const m = HEADER.exec(raw.replace(/^[‎‏‪-‮﻿]+/, ''));
    if (m) {
      cur = { aRaw: m[1], a: +m[1], b: +m[2], c: +m[3], h: +m[4], mi: +m[5], s: m[6] ? +m[6] : 0, ap: m[7] || '', rest: m[8] };
      entries.push(cur);
    } else if (cur) {
      cur.rest += '\n' + raw;
    }
  }
  if (!entries.length) throw new ParseError('not_whatsapp');

  const order = detectOrder(entries);
  const people = new People();
  const messages = [];
  const systemAuthors = new Map();
  let service = 0;

  for (const e of entries) {
    const t = stamp(e, order);
    if (Number.isNaN(t)) continue;
    const sep = e.rest.indexOf(': ');
    const head = sep === -1 ? e.rest.split('\n', 1)[0] : e.rest.slice(0, sep);
    const endsWithColon = sep === -1 && /^[^\n]{1,80}:$/.test(e.rest.trim());
    // A name never holds a quotation mark; «X changed the subject to "Trip: plans"» is a system line.
    if ((sep === -1 && !endsWithColon) || head.length > 80 || head.includes('\n') || /["“”«»]/.test(head)) {
      service++;
      continue;
    }
    const name = (endsWithColon ? e.rest.trim().slice(0, -1) : head).replace(MARKS, '').replace(/^~\s*/, '').trim();
    const body = endsWithColon ? '' : e.rest.slice(sep + 2);
    const c = classify(body);
    if (!c || !name) {
      service++;
      if (name) systemAuthors.set(name, (systemAuthors.get(name) || 0) + 1);
      continue;
    }
    const from = people.get(name, name);
    const msg = { t, from, text: c.text, kind: c.kind };
    if (c.edited) msg.edited = true;
    messages.push(msg);
  }
  if (!messages.length) throw new ParseError('empty_chat');

  // Stable sort: WhatsApp has minute precision on Android, keep file order inside a minute.
  let sorted = true;
  for (let i = 1; i < messages.length; i++) if (messages[i].t < messages[i - 1].t) sorted = false;
  if (!sorted) {
    const idx = messages.map((m, i) => i).sort((a, b) => messages[a].t - messages[b].t || a - b);
    const copy = idx.map((i) => messages[i]);
    messages.length = 0;
    messages.push(...copy);
  }

  // On iOS the group's own name "authors" its system lines.
  let groupName = '';
  for (const [name] of systemAuthors) if (!people.byKey.has(name)) groupName = groupName || name;

  let title = titleFromFileName(opts.fileName) || groupName;
  const isGroup = people.list.length > 2 || Boolean(groupName);
  if (!title) title = people.list.map((p) => p.name).slice(0, 3).join(isGroup ? ', ' : ' & ') || 'WhatsApp';

  return {
    platform: 'whatsapp',
    title,
    type: isGroup ? 'group' : 'personal',
    participants: people.list,
    messages,
    service,
    warnings: [],
    dateOrder: order,
  };
}
