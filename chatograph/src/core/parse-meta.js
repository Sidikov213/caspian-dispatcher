// Instagram and Facebook Messenger "Download your information" JSON
// (messages/inbox/<thread>/message_1.json, message_2.json, …).

import { People, sortMessages, ParseError } from './model.js';
import { instantToLocalEpoch } from './time.js';

/**
 * Meta writes UTF-8 bytes as if they were Latin-1 code points
 * ("Ð\u009fÑ\u0080Ð¸Ð²ÐµÑ\u0082" instead of "Привет"). Undo that when it applies.
 */
export function fixMojibake(s) {
  if (typeof s !== 'string' || !/[\u0080-ÿ]/.test(s)) return s;
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 255) return s; // already real Unicode
    bytes[i] = c;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return s;
  }
}

// Lines Instagram writes instead of a real message.
const NOISE = [
  /^Liked a message$/i,
  /^Reacted .{1,12} to your message\s?$/i,
  /^.{1,60} (?:liked|reacted .{1,12} to) (?:a|your) message\s?$/i,
  /^Понравилось сообщение$/i,
];

export function isMeta(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.participants) || !Array.isArray(json.messages)) return false;
  const m = json.messages[0];
  return !m || 'sender_name' in m || 'timestamp_ms' in m;
}

/**
 * @param {any|any[]} input one parsed message_N.json or several from the same thread
 * @returns {import('./model.js').Chat}
 */
export function parseMeta(input) {
  const parts = Array.isArray(input) ? input : [input];
  if (!parts.length || !parts.every(isMeta)) throw new ParseError('not_meta');
  const people = new People();
  const messages = [];
  let service = 0;
  const seen = new Set();

  for (const json of parts) {
    for (const p of json.participants) {
      const name = fixMojibake(p && p.name);
      if (name) people.get(name, name);
    }
    for (const m of json.messages) {
      if (!m || typeof m.timestamp_ms !== 'number') continue;
      const name = fixMojibake(m.sender_name) || 'Unknown';
      const content = fixMojibake(m.content) || '';
      const dedupe = m.timestamp_ms + '|' + name + '|' + content;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      if (m.is_unsent || NOISE.some((re) => re.test(content))) {
        service++;
        continue;
      }
      const from = people.get(name, name);
      const t = instantToLocalEpoch(m.timestamp_ms);
      let kind = 'text';
      let text = content;
      let dur;
      if (m.call_duration !== undefined) {
        kind = 'call';
        dur = m.call_duration || 0;
        text = '';
      } else if (m.photos && m.photos.length) kind = 'photo';
      else if (m.videos && m.videos.length) kind = 'video';
      else if (m.audio_files && m.audio_files.length) kind = 'voice';
      else if (m.gifs && m.gifs.length) kind = 'gif';
      else if (m.sticker) kind = 'sticker';
      else if (m.files && m.files.length) kind = 'file';
      else if (!content) kind = 'other';
      // "Ann sent an attachment." is a placeholder, not something Ann typed.
      if (/ sent an attachment\.$/.test(text) || / отправил\(-а\) вложение\.$/.test(text)) {
        text = '';
        if (kind === 'text') kind = 'other';
      }
      const msg = { t, from, text, kind };
      if (dur !== undefined) msg.dur = dur;
      if (m.share && m.share.link) msg.urls = [m.share.link];
      if (Array.isArray(m.reactions) && m.reactions.length) {
        const byEmoji = new Map();
        for (const r of m.reactions) {
          const e = fixMojibake(r.reaction) || '❤';
          const who = fixMojibake(r.actor);
          if (!byEmoji.has(e)) byEmoji.set(e, { e, n: 0, by: [] });
          const entry = byEmoji.get(e);
          entry.n++;
          if (who) entry.by.push(people.get(who, who));
        }
        msg.reactions = [...byEmoji.values()];
      }
      messages.push(msg);
    }
  }
  if (!messages.length && !people.list.length) throw new ParseError('empty_chat');

  const first = parts[0];
  const title = fixMojibake(first.title) || people.list.map((p) => p.name).join(' & ') || 'Chat';
  const messenger = parts.some((j) => 'thread_type' in j || 'magic_words' in j);
  return {
    platform: messenger ? 'messenger' : 'instagram',
    title,
    type: people.list.length > 2 ? 'group' : 'personal',
    participants: people.list,
    messages: sortMessages(messages),
    service,
    warnings: [],
  };
}
