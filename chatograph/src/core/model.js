// The normalised chat model every parser produces and the analyser consumes.

/**
 * @typedef {'text'|'photo'|'video'|'voice'|'round'|'sticker'|'gif'|'audio'|'file'
 *   |'poll'|'location'|'contact'|'call'|'media'|'deleted'|'other'} MsgKind
 *
 * @typedef {Object} Msg
 * @property {number} t        Local epoch, ms (see time.js).
 * @property {number} from     Index into chat.participants.
 * @property {string} text     Plain text or caption, '' when there is none.
 * @property {MsgKind} kind
 * @property {number} [dur]    Seconds, for voice / round / video / audio / call.
 * @property {number|string} [id]
 * @property {number|string} [replyTo]
 * @property {boolean} [fwd]   Forwarded: counted as a message, not as the sender's words.
 * @property {boolean} [edited]
 * @property {string} [emoji]  Sticker emoji.
 * @property {string[]} [urls] Links that are not visible in `text`.
 * @property {Array<{e: string, n: number, by?: number[]}>} [reactions]
 *
 * @typedef {Object} Chat
 * @property {'telegram'|'whatsapp'|'instagram'|'messenger'|'demo'} platform
 * @property {string} title
 * @property {'personal'|'group'|'channel'|'saved'|'bot'} type
 * @property {Array<{name: string, id?: string}>} participants
 * @property {Msg[]} messages  Sorted by time, ascending.
 * @property {number} service  How many service entries were skipped.
 * @property {string[]} warnings
 */

/** Helper that hands out stable participant indexes while parsing. */
export class People {
  constructor() {
    this.list = [];
    this.byKey = new Map();
  }

  /** @returns {number} participant index */
  get(key, name) {
    let i = this.byKey.get(key);
    if (i === undefined) {
      i = this.list.length;
      this.list.push({ name: name || '', id: String(key) });
      this.byKey.set(key, i);
    } else if (name && !this.list[i].name) {
      this.list[i].name = name;
    }
    return i;
  }
}

/** Sort messages by time, keeping the original order for equal timestamps. */
export function sortMessages(messages) {
  let sorted = true;
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].t < messages[i - 1].t) {
      sorted = false;
      break;
    }
  }
  if (sorted) return messages;
  return messages
    .map((m, i) => [m, i])
    .sort((a, b) => a[0].t - b[0].t || a[1] - b[1])
    .map((x) => x[0]);
}

/** A parser error whose `code` the UI can translate. */
export class ParseError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'ParseError';
    this.code = code;
    this.detail = detail;
  }
}
