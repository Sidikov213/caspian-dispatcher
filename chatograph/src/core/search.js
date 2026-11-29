// "Who says it more?" — count a word or phrase across the chat.

import { DAY, parts, monthKey } from './time.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Counts occurrences of `query` at the start of a word ("кофе" also finds
 * "кофейня"), ignoring case and ё/е. Forwarded messages are skipped.
 *
 * @param {import('./model.js').Chat} chat
 * @param {string} query
 * @param {{from?: number, to?: number}} [range]
 * @returns {{query: string, total: number, messages: number, byPerson: Array<{idx: number, n: number}>, byMonth: Array<{key: number, n: number}>}}
 */
export function searchWord(chat, query, range = {}) {
  const q = query.trim().toLowerCase().replace(/ё/g, 'е');
  const result = { query: q, total: 0, messages: 0, byPerson: [], byMonth: [] };
  if (q.length < 2) return result;
  const startsWithWordChar = /^[\p{L}\p{N}]/u.test(q);
  const re = new RegExp((startsWithWordChar ? '(?:^|[^\\p{L}\\p{N}])' : '') + escapeRe(q), 'gu');
  const from = range.from ?? -Infinity;
  const to = range.to ?? Infinity;
  const perPerson = new Map();
  const perMonth = new Map();
  let curDay = -1;
  let curKey = 0;
  for (const m of chat.messages) {
    if (m.t < from) continue;
    if (m.t > to) break;
    if (!m.text || m.fwd) continue;
    let low = m.text.toLowerCase();
    if (low.includes('ё')) low = low.replace(/ё/g, 'е');
    if (!low.includes(q)) continue;
    const hits = low.match(re);
    if (!hits) continue;
    const n = hits.length;
    result.total += n;
    result.messages++;
    perPerson.set(m.from, (perPerson.get(m.from) || 0) + n);
    const day = Math.floor(m.t / DAY);
    if (day !== curDay) {
      curDay = day;
      const p = parts(m.t);
      curKey = monthKey(p.y, p.mo);
    }
    perMonth.set(curKey, (perMonth.get(curKey) || 0) + n);
  }
  result.byPerson = [...perPerson].map(([idx, n]) => ({ idx, n })).sort((a, b) => b.n - a.n || a.idx - b.idx);
  result.byMonth = [...perMonth].map(([key, n]) => ({ key, n })).sort((a, b) => a.key - b.key);
  return result;
}
