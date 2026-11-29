// Telegram Desktop export, machine-readable JSON ("result.json").
// Schema: https://core.telegram.org/import-export

import { People, sortMessages, ParseError } from './model.js';

const TYPE = {
  personal_chat: 'personal',
  private_group: 'group',
  private_supergroup: 'group',
  public_supergroup: 'group',
  private_channel: 'channel',
  public_channel: 'channel',
  saved_messages: 'saved',
  bot_chat: 'bot',
};

const MEDIA = {
  sticker: 'sticker',
  voice_message: 'voice',
  video_message: 'round',
  video_file: 'video',
  animation: 'gif',
  audio_file: 'audio',
};

/** "2026-03-14T21:15:07" -> local epoch, without touching time zones. */
function parseDate(s) {
  if (typeof s !== 'string' || s.length < 19) return NaN;
  return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19));
}

/** Telegram stores text either as a string or as a list of strings and entities. */
function flattenText(text, urls) {
  if (typeof text === 'string') return text;
  if (!Array.isArray(text)) return '';
  let out = '';
  for (const part of text) {
    if (typeof part === 'string') out += part;
    else if (part && typeof part.text === 'string') {
      out += part.text;
      if (part.type === 'text_link' && part.href) urls.push(part.href);
    }
  }
  return out;
}

function kindOf(m, text) {
  if (m.media_type && MEDIA[m.media_type]) return MEDIA[m.media_type];
  if (m.photo !== undefined) return 'photo';
  if (m.poll) return 'poll';
  if (m.location_information) return 'location';
  if (m.contact_information || m.contact_vcard) return 'contact';
  if (m.file !== undefined) return 'file';
  return text ? 'text' : 'other';
}

function parseChat(raw, fallbackTitle) {
  const people = new People();
  const messages = [];
  let service = 0;
  const type = TYPE[raw.type] || 'group';

  for (const m of raw.messages || []) {
    if (!m || typeof m !== 'object') continue;
    const t = parseDate(m.date);
    if (Number.isNaN(t)) continue;

    if (m.type === 'service') {
      if (m.action === 'phone_call' && (m.actor_id || m.actor)) {
        const from = people.get(m.actor_id || 'name:' + m.actor, m.actor || '');
        messages.push({ t, from, text: '', kind: 'call', dur: m.duration_seconds || 0, id: m.id });
      } else {
        service++;
      }
      continue;
    }
    if (m.type !== 'message') {
      service++;
      continue;
    }

    const key = m.from_id || 'name:' + (m.from ?? '');
    const from = people.get(key, m.from || '');
    const urls = [];
    const text = flattenText(m.text, urls);
    /** @type {import('./model.js').Msg} */
    const msg = { t, from, text, kind: kindOf(m, text), id: m.id };
    if (m.duration_seconds) msg.dur = m.duration_seconds;
    if (m.reply_to_message_id !== undefined) msg.replyTo = m.reply_to_message_id;
    if (m.forwarded_from !== undefined) msg.fwd = true;
    if (m.edited) msg.edited = true;
    if (m.sticker_emoji) msg.emoji = m.sticker_emoji;
    if (urls.length) msg.urls = urls;
    if (Array.isArray(m.reactions) && m.reactions.length) {
      msg.reactions = m.reactions
        .filter((r) => r && r.count > 0)
        .map((r) => {
          const by = [];
          for (const who of r.recent || []) {
            if (who && (who.from_id || who.from)) by.push(people.get(who.from_id || 'name:' + who.from, who.from || ''));
          }
          const e = r.emoji || (r.type === 'paid' ? '⭐' : '');
          return by.length ? { e, n: r.count, by } : { e, n: r.count };
        });
    }
    messages.push(msg);
  }

  for (const p of people.list) if (!p.name) p.name = 'Deleted Account';

  let title = raw.name;
  if (!title) {
    if (type === 'saved') title = 'Saved Messages';
    else if (type === 'personal' && people.list.length) title = people.list.map((p) => p.name).join(' & ');
    else title = fallbackTitle || 'Telegram';
  }

  return {
    platform: 'telegram',
    title,
    type,
    participants: people.list,
    messages: sortMessages(messages),
    service,
    warnings: [],
  };
}

/** Does this parsed JSON look like a Telegram export? */
export function isTelegram(json) {
  if (!json || typeof json !== 'object') return false;
  if (json.chats && Array.isArray(json.chats.list)) return true;
  if (!Array.isArray(json.messages)) return false;
  const m = json.messages.find((x) => x && typeof x === 'object');
  // An empty export is still a Telegram export if it carries the chat header.
  if (!m) return 'type' in json && 'id' in json;
  return typeof m.date === 'string' && ('from' in m || 'actor' in m || 'type' in m) && !('sender_name' in m);
}

/**
 * @param {any} json parsed result.json — a single chat, or a full account export
 * @returns {import('./model.js').Chat[]} non-empty chats, largest first
 */
export function parseTelegram(json) {
  if (!isTelegram(json)) throw new ParseError('not_telegram');
  const raws = [];
  if (json.chats && Array.isArray(json.chats.list)) {
    raws.push(...json.chats.list);
    if (json.left_chats && Array.isArray(json.left_chats.list)) raws.push(...json.left_chats.list);
  } else {
    raws.push(json);
  }
  const chats = raws
    .filter((c) => c && Array.isArray(c.messages))
    .map((c) => parseChat(c))
    .filter((c) => c.messages.length > 0);
  chats.sort((a, b) => b.messages.length - a.messages.length);
  return chats;
}
