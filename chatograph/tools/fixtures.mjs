// Turns a normalised chat (e.g. the demo) back into export files, so tests and
// the browser smoke test can exercise the real parsers end to end.

import { parts } from '../src/core/time.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const NOT_INCLUDED = '(File not included. Change data exporting settings to download.)';

const iso = (t) => {
  const p = parts(t);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
};

/** Telegram Desktop "result.json" for a single chat. */
export function toTelegramJson(chat) {
  const uid = (i) => 'user' + (1000 + i);
  const name = (i) => chat.participants[i].name;
  const messages = [
    { id: -1, type: 'service', date: iso(chat.messages[0].t - 60000), actor: name(0), actor_id: uid(0), action: 'create_group', title: chat.title, members: chat.participants.map((p) => p.name), text: '', text_entities: [] },
  ];
  for (const m of chat.messages) {
    if (m.kind === 'call') {
      messages.push({ id: m.id, type: 'service', date: iso(m.t), actor: name(m.from), actor_id: uid(m.from), action: 'phone_call', duration_seconds: m.dur, discard_reason: 'hangup', text: '', text_entities: [] });
      continue;
    }
    const out = { id: m.id, type: 'message', date: iso(m.t), date_unixtime: String(Math.floor(m.t / 1000)), from: name(m.from), from_id: uid(m.from) };
    if (m.fwd) out.forwarded_from = 'Канал с мемами';
    if (m.replyTo !== undefined) out.reply_to_message_id = m.replyTo;
    if (m.edited) out.edited = iso(m.t + 30000);
    switch (m.kind) {
      case 'sticker': Object.assign(out, { file: NOT_INCLUDED, thumbnail: NOT_INCLUDED, media_type: 'sticker', sticker_emoji: m.emoji, width: 512, height: 512 }); break;
      case 'voice': Object.assign(out, { file: NOT_INCLUDED, media_type: 'voice_message', mime_type: 'audio/ogg', duration_seconds: m.dur }); break;
      case 'round': Object.assign(out, { file: NOT_INCLUDED, thumbnail: NOT_INCLUDED, media_type: 'video_message', mime_type: 'video/mp4', duration_seconds: m.dur }); break;
      case 'video': Object.assign(out, { file: NOT_INCLUDED, media_type: 'video_file', mime_type: 'video/mp4', duration_seconds: m.dur || 10 }); break;
      case 'gif': Object.assign(out, { file: NOT_INCLUDED, media_type: 'animation', mime_type: 'video/mp4', duration_seconds: 3 }); break;
      case 'photo': Object.assign(out, { photo: NOT_INCLUDED, width: 1280, height: 960 }); break;
      case 'file': Object.assign(out, { file: NOT_INCLUDED, mime_type: 'application/pdf' }); break;
      default: break;
    }
    // Telegram writes plain text as a string and text with entities as a list.
    const link = /https?:\/\/\S+/.exec(m.text);
    if (link) {
      const before = m.text.slice(0, link.index);
      const after = m.text.slice(link.index + link[0].length);
      out.text = [before, { type: 'link', text: link[0] }, after].filter((x) => x !== '');
    } else {
      out.text = m.text;
    }
    out.text_entities = m.text ? [{ type: 'plain', text: m.text }] : [];
    if (m.reactions) {
      out.reactions = m.reactions.map((r) => ({
        type: 'emoji', count: r.n, emoji: r.e,
        recent: (r.by || []).map((who) => ({ from: name(who), from_id: uid(who), date: iso(m.t + 60000) })),
      }));
    }
    messages.push(out);
  }
  return { name: chat.title, type: 'private_supergroup', id: 1234567890, messages };
}

const WA = {
  'android-ru': {
    head: (p) => `${pad(p.d)}.${pad(p.mo)}.${p.y}, ${pad(p.h)}:${pad(p.mi)} - `,
    media: () => '<Без медиафайлов>',
    edited: ' <Сообщение изменено>',
    system: (h, title) => [`${h}Сообщения и звонки защищены сквозным шифрованием. Подробнее.`, `${h}Вы создали группу «${title}»`],
  },
  'android-us': {
    head: (p) => `${p.mo}/${p.d}/${String(p.y).slice(2)}, ${p.h % 12 || 12}:${pad(p.mi)} ${p.h < 12 ? 'AM' : 'PM'} - `,
    media: () => '<Media omitted>',
    edited: ' <This message was edited>',
    system: (h, title) => [`${h}Messages and calls are end-to-end encrypted. Only people in this chat can read, listen to, or share them. Learn more.`, `${h}You created group "${title}"`],
  },
  'ios-us': {
    head: (p) => `[${p.mo}/${p.d}/${String(p.y).slice(2)}, ${p.h % 12 || 12}:${pad(p.mi)}:${pad(p.s)} ${p.h < 12 ? 'AM' : 'PM'}] `,
    media: (kind) => '‎' + ({ photo: 'image', video: 'video', voice: 'audio', round: 'video', sticker: 'sticker', gif: 'GIF', file: 'document' }[kind] || 'image') + ' omitted',
    edited: ' ‎<This message was edited>',
    system: (h, title) => [`${h}${title}: ‎Messages and calls are end-to-end encrypted. Only people in this chat can read, listen to, or share them.`, `${h}${title}: ‎You created group “${title}”`],
  },
};

/** WhatsApp "Export chat" text in one of a few real-world flavours. */
export function toWhatsAppTxt(chat, style = 'android-ru') {
  const S = WA[style];
  const lines = [...S.system(S.head(parts(chat.messages[0].t - 60000)), chat.title)];
  for (const m of chat.messages) {
    if (m.kind === 'call') continue;
    const who = chat.participants[m.from].name;
    let body;
    if (m.kind === 'text' || m.kind === 'other') body = m.text;
    else body = S.media(m.kind) + (m.text ? '\n' + m.text : '');
    if (m.edited && m.kind === 'text') body += S.edited;
    lines.push(`${style === 'ios-us' && m.kind !== 'text' ? '‎' : ''}${S.head(parts(m.t))}${who}: ${body}`);
  }
  return lines.join(style === 'ios-us' ? '\r\n' : '\n') + '\n';
}

/** Build a ZIP with real deflate compression (Node only) for parser tests. */
export async function deflatedZip(files) {
  const zlib = await import('node:zlib');
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const comp = zlib.deflateRawSync(raw);
    const crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.set(name, 30);
    const cen = Buffer.alloc(46 + name.length);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(offset, 42);
    cen.set(name, 46);
    chunks.push(local, comp);
    central.push(cen);
    offset += local.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, cd, end]));
}
