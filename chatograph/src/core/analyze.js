// The analytics engine: one pass over the messages, then a few sorts.
// Pure and DOM-free — the same code runs in the browser and in `node --test`.

import { DAY, HOUR, MIN, dowOfDay, parts, monthKey, monthKeyParts, localEpoch } from './time.js';
import { RE_WORD, findEmoji, emojiKey, emojiDisplay, isLaugh, isContentWord, RE_LINK, domainOf, capsInfo, snippet, LAUGH_EMOJI, FILLERS } from './text.js';
import { computeAwards } from './awards.js';

/** Silence that ends a conversation: whoever writes next "started" a new one. */
export const CONVO_GAP = 6 * HOUR;
/** Silence that ends a sitting (used for "longest conversation"). */
export const SESSION_GAP = 30 * MIN;
/** Writing again after this long with no answer is a nudge. */
export const NUDGE_GAP = 5 * MIN;
/** People who get their own word and emoji tables. */
export const TRACKED = 12;
/** People who get their own colour in stacked charts; the rest fold into "others". */
export const SERIES = 6;
const MATRIX = 30;

const WORDS_PER_NOVEL = 80000;
const TYPING_CHARS_PER_MIN = 190; // ≈ 38 words per minute on a phone
const SPEAKING_WORDS_PER_MIN = 150;

const inc = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

function topN(map, n, minCount = 1) {
  const arr = [];
  for (const [k, v] of map) if (v >= minCount) arr.push([k, v]);
  arr.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return arr.slice(0, n);
}

function lowerBound(msgs, t) {
  let lo = 0;
  let hi = msgs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (msgs[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function median(values) {
  if (!values.length) return null;
  const a = Float64Array.from(values).sort();
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

/** How many messages each calendar year holds: [{y, n, firstT, lastT}], oldest first. */
export function yearCounts(chat) {
  const out = [];
  let cur = null;
  let curDay = -1;
  let curYear = 0;
  for (const m of chat.messages) {
    if (m.kind === 'call') continue;
    const day = Math.floor(m.t / DAY);
    if (day !== curDay) {
      curDay = day;
      curYear = parts(m.t).y;
    }
    if (!cur || cur.y !== curYear) {
      cur = { y: curYear, n: 0, firstT: m.t, lastT: m.t };
      out.push(cur);
    }
    cur.n++;
    cur.lastT = m.t;
  }
  return out;
}

/**
 * The period a "year in review" should open with: the latest year that has
 * enough in it, or everything when the chat is small.
 * @returns {{year: number|null, from: number, to: number}}
 */
export function defaultRange(chat, minMessages = 300) {
  const years = yearCounts(chat);
  const whole = { year: null, from: -Infinity, to: Infinity };
  if (!years.length) return whole;
  const pick = (y) => ({ year: y.y, from: localEpoch(y.y, 1, 1), to: localEpoch(y.y + 1, 1, 1) - 1 });
  const last = years[years.length - 1];
  const prev = years[years.length - 2];
  // A year that has barely begun (January, February) is not a year in review yet.
  const begun = parts(last.lastT).mo >= 3 || !prev;
  if (last.n >= minMessages && begun) return pick(last);
  if (prev && prev.n >= minMessages) return pick(prev);
  if (last.n >= minMessages) return pick(last);
  return whole;
}

/**
 * @param {import('./model.js').Chat} chat
 * @param {{from?: number, to?: number}} [opts] local-epoch bounds, inclusive
 */
export function analyze(chat, opts = {}) {
  const all = chat.messages;
  const P = chat.participants.length;
  const lo = opts.from === undefined || opts.from === -Infinity ? 0 : lowerBound(all, opts.from);
  const hi = opts.to === undefined || opts.to === Infinity ? all.length : lowerBound(all, opts.to + 1);

  // ---- pre-pass: who is big enough to track in detail ----------------------
  const counts = new Uint32Array(P);
  for (let i = lo; i < hi; i++) if (all[i].kind !== 'call') counts[all[i].from]++;
  const ranked = [];
  for (let i = 0; i < P; i++) if (counts[i] > 0) ranked.push(i);
  ranked.sort((a, b) => counts[b] - counts[a] || a - b);
  const rank = new Int32Array(P).fill(-1);
  ranked.forEach((idx, r) => (rank[idx] = r));
  const seriesCount = Math.min(ranked.length, SERIES);
  const hasOthers = ranked.length > SERIES;
  const slots = seriesCount + (hasOthers ? 1 : 0);
  const K = Math.min(ranked.length, MATRIX);
  const pairs = K >= 3 ? new Uint32Array(K * K) : null;

  const acc = [];
  for (let i = 0; i < P; i++) {
    const tracked = rank[i] >= 0 && rank[i] < TRACKED;
    acc.push({
      messages: 0, words: 0, chars: 0, textMessages: 0, contentTokens: 0,
      kinds: {}, voiceSec: 0, roundSec: 0, videoSec: 0,
      emojis: 0, laughs: 0, questions: 0, caps: 0, links: 0,
      forwarded: 0, edited: 0, deleted: 0, replies: 0,
      reactionsReceived: 0, reactionsGiven: 0,
      starts: 0, ends: 0, replyTimes: [], nudges: 0, maxRun: 0,
      night: 0, morning: 0, hours: new Uint32Array(24),
      activeDays: 0, lastDay: -1, firstT: 0, lastT: 0, longest: null,
      calls: 0, callSec: 0,
      wordMap: tracked ? new Map() : null,
      emojiMap: tracked ? new Map() : null,
      fillerMap: tracked ? new Map() : null,
    });
  }

  const totals = {
    messages: 0, words: 0, chars: 0, textMessages: 0, emojis: 0, links: 0, reactions: 0,
    forwarded: 0, edited: 0, deleted: 0, questions: 0, laughs: 0, calls: 0, callSec: 0,
    voiceSec: 0, roundSec: 0, videoSec: 0, kinds: {}, media: 0, uniqueWords: 0,
  };
  const words = new Map();
  const emojis = new Map();
  const emojiShown = new Map();
  const reactionMap = new Map();
  const domains = new Map();
  const dayCounts = new Map();
  const months = new Map();
  const heat = new Uint32Array(168);
  let contentTokens = 0;

  let prevT = 0;
  let prevFrom = -1;
  let run = 0;
  let convos = 0;
  let silence = null;
  let sessStart = 0;
  let sessCount = 0;
  let bestSession = null;
  let firstMessage = null;
  let mostReacted = null;
  let curDay = -1;
  let curDow = 0;
  let curMonth = null;
  let dayRun = 0;

  const closeSession = () => {
    if (sessCount >= 2 && (!bestSession || sessCount > bestSession.count)) {
      bestSession = { from: sessStart, to: prevT, count: sessCount };
    }
  };
  const flushDay = () => {
    if (curDay >= 0 && dayRun) dayCounts.set(curDay, (dayCounts.get(curDay) || 0) + dayRun);
    dayRun = 0;
  };

  // ---- the pass --------------------------------------------------------------
  for (let i = lo; i < hi; i++) {
    const m = all[i];
    const a = acc[m.from];
    const t = m.t;

    if (m.kind === 'call') {
      a.calls++;
      a.callSec += m.dur || 0;
      totals.calls++;
      totals.callSec += m.dur || 0;
      continue;
    }

    // time buckets
    const day = Math.floor(t / DAY);
    if (day !== curDay) {
      flushDay();
      curDay = day;
      curDow = dowOfDay(day);
      const p = parts(t);
      const key = monthKey(p.y, p.mo);
      curMonth = months.get(key);
      if (!curMonth) months.set(key, (curMonth = new Uint32Array(slots)));
    }
    dayRun++;
    const h = Math.floor((t - day * DAY) / HOUR);
    heat[curDow * 24 + h]++;
    a.hours[h]++;
    if (h < 5) a.night++;
    else if (h < 9) a.morning++;
    const r = rank[m.from];
    curMonth[r < seriesCount ? r : seriesCount]++;
    if (a.lastDay !== day) {
      a.lastDay = day;
      a.activeDays++;
    }
    if (!a.messages) a.firstT = t;
    a.lastT = t;
    a.messages++;
    totals.messages++;

    // what kind of message
    const kind = m.kind;
    a.kinds[kind] = (a.kinds[kind] || 0) + 1;
    if (m.dur) {
      if (kind === 'voice') a.voiceSec += m.dur;
      else if (kind === 'round') a.roundSec += m.dur;
      else if (kind === 'video') a.videoSec += m.dur;
    }
    if (m.fwd) a.forwarded++;
    if (m.edited) a.edited++;
    if (kind === 'deleted') a.deleted++;
    if (m.replyTo !== undefined) a.replies++;

    // conversation flow
    if (prevFrom === -1) {
      a.starts++;
      convos = 1;
      run = 1;
      sessStart = t;
      sessCount = 1;
      firstMessage = { t, from: m.from, text: snippet(m.text, 160), kind };
    } else {
      const gap = t - prevT;
      if (gap >= CONVO_GAP) {
        a.starts++;
        acc[prevFrom].ends++;
        convos++;
        if (!silence || gap > silence.ms) silence = { ms: gap, from: prevT, to: t };
        run = 1;
      } else if (m.from !== prevFrom) {
        a.replyTimes.push(gap / 1000);
        run = 1;
        if (pairs && gap < NUDGE_GAP && r < K && rank[prevFrom] < K) pairs[rank[prevFrom] * K + r]++;
      } else {
        run++;
        if (gap >= NUDGE_GAP) a.nudges++;
      }
      if (gap >= SESSION_GAP) {
        closeSession();
        sessStart = t;
        sessCount = 1;
      } else {
        sessCount++;
      }
    }
    if (run > a.maxRun) a.maxRun = run;
    prevT = t;
    prevFrom = m.from;

    // what was said (forwards are somebody else's words)
    const text = m.text;
    if (text && !m.fwd) {
      a.textMessages++;
      a.chars += text.length;
      let low = text.toLowerCase();
      if (low.includes('ё')) low = low.replace(/ё/g, 'е');
      if (low.includes('’')) low = low.replace(/’/g, "'");
      if (low.includes('http') || low.includes('www.')) {
        const links = text.match(RE_LINK);
        if (links) {
          a.links += links.length;
          for (const l of links) {
            const d = domainOf(l);
            if (d) inc(domains, d);
          }
          low = low.replace(RE_LINK, ' '); // a URL is not vocabulary
        }
      }
      let laughed = false;
      const toks = low.match(RE_WORD);
      if (toks) {
        a.words += toks.length;
        for (const w of toks) {
          if (isLaugh(w)) {
            laughed = true;
            continue;
          }
          if (a.fillerMap && FILLERS.has(w)) inc(a.fillerMap, w);
          if (!isContentWord(w)) continue;
          contentTokens++;
          a.contentTokens++;
          inc(words, w);
          if (a.wordMap) inc(a.wordMap, w);
        }
        if (!a.longest || toks.length > a.longest.words) a.longest = { words: toks.length, t, text: snippet(text, 220) };
      }
      const found = findEmoji(text);
      if (found.length) {
        a.emojis += found.length;
        for (const e of found) {
          const key = emojiKey(e);
          inc(emojis, key);
          if (a.emojiMap) inc(a.emojiMap, key);
          if (!emojiShown.has(key) || e.includes('️')) emojiShown.set(key, e.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, ''));
          if (LAUGH_EMOJI.has(key)) laughed = true;
        }
      }
      if (laughed) a.laughs++;
      if (text.includes('?')) a.questions++;
      if (text.length >= 6 && low !== text && text === text.toUpperCase()) {
        const c = capsInfo(text);
        if (c.letters >= 5) a.caps++;
      }
    }
    if (m.urls && !m.fwd) {
      a.links += m.urls.length;
      for (const l of m.urls) {
        const d = domainOf(l);
        if (d) inc(domains, d);
      }
    }
    if (m.reactions) {
      let sum = 0;
      for (const rc of m.reactions) {
        sum += rc.n;
        if (rc.e) inc(reactionMap, emojiKey(rc.e), rc.n);
        if (rc.by) for (const b of rc.by) acc[b].reactionsGiven++;
      }
      a.reactionsReceived += sum;
      totals.reactions += sum;
      if (sum > 0 && (!mostReacted || sum > mostReacted.n)) {
        mostReacted = { n: sum, t, from: m.from, text: snippet(text, 160), kind };
      }
    }
  }
  flushDay();
  if (prevFrom !== -1) {
    acc[prevFrom].ends++;
    closeSession();
  }

  // ---- people ------------------------------------------------------------------
  const people = ranked.map((idx) => {
    const a = acc[idx];
    const reply = median(a.replyTimes);
    let media = 0;
    for (const k of ['photo', 'video', 'voice', 'round', 'sticker', 'gif', 'audio', 'file', 'media']) media += a.kinds[k] || 0;
    let peakHour = 0;
    for (let h = 1; h < 24; h++) if (a.hours[h] > a.hours[peakHour]) peakHour = h;
    const topEmojis = a.emojiMap ? topN(a.emojiMap, 5).map(([e, n]) => ({ e: emojiShown.get(e) || emojiDisplay(e), n })) : [];
    const topWords = a.wordMap ? topN(a.wordMap, 10, 2).map(([w, n]) => ({ w, n })) : [];
    let filler = null;
    if (a.fillerMap) {
      const f = topN(a.fillerMap, 1, 5)[0];
      if (f) filler = { w: f[0], n: f[1] };
    }
    return {
      idx,
      name: chat.participants[idx].name,
      messages: a.messages,
      share: totals.messages ? a.messages / totals.messages : 0,
      words: a.words,
      chars: a.chars,
      textMessages: a.textMessages,
      avgWords: a.textMessages ? a.words / a.textMessages : 0,
      kinds: a.kinds,
      media,
      voiceSec: a.voiceSec,
      roundSec: a.roundSec,
      videoSec: a.videoSec,
      emojis: a.emojis,
      emojiRate: a.messages ? a.emojis / a.messages : 0,
      topEmojis,
      topWords,
      signature: [],
      filler,
      laughs: a.laughs,
      questions: a.questions,
      caps: a.caps,
      links: a.links,
      forwarded: a.forwarded,
      edited: a.edited,
      deleted: a.deleted,
      replies: a.replies,
      reactionsReceived: a.reactionsReceived,
      reactionsGiven: a.reactionsGiven,
      starts: a.starts,
      ends: a.ends,
      replyCount: a.replyTimes.length,
      medianReply: reply,
      nudges: a.nudges,
      maxRun: a.maxRun,
      night: a.night,
      morning: a.morning,
      nightShare: a.messages ? a.night / a.messages : 0,
      morningShare: a.messages ? a.morning / a.messages : 0,
      hours: Array.from(a.hours),
      peakHour,
      activeDays: a.activeDays,
      firstT: a.firstT,
      lastT: a.lastT,
      longest: a.longest,
      calls: a.calls,
      callSec: a.callSec,
      contentTokens: a.contentTokens,
    };
  });

  // Signature words: what this person says far more often than everyone else.
  if (people.length >= 2) {
    const vocab = words.size || 1;
    for (const p of people) {
      const map = acc[p.idx].wordMap;
      if (!map || p.contentTokens < 30) continue;
      const mine = p.contentTokens;
      const rest = contentTokens - mine;
      const minCount = Math.max(3, Math.round(mine / 4000));
      const scored = [];
      for (const [w, c] of map) {
        if (c < minCount) continue;
        const other = (words.get(w) || 0) - c;
        const lift = Math.log(((c + 1) / (mine + vocab)) / ((other + 1) / (rest + vocab)));
        if (lift > 0.5) scored.push({ w, n: c, score: lift * Math.log(1 + c) });
      }
      scored.sort((x, y) => y.score - x.score || (x.w < y.w ? -1 : 1));
      p.signature = scored.slice(0, 6).map(({ w, n }) => ({ w, n }));
    }
  }

  for (const p of people) {
    totals.words += p.words;
    totals.chars += p.chars;
    totals.textMessages += p.textMessages;
    totals.emojis += p.emojis;
    totals.links += p.links;
    totals.forwarded += p.forwarded;
    totals.edited += p.edited;
    totals.deleted += p.deleted;
    totals.questions += p.questions;
    totals.laughs += p.laughs;
    totals.voiceSec += p.voiceSec;
    totals.roundSec += p.roundSec;
    totals.videoSec += p.videoSec;
    totals.media += p.media;
    for (const k in p.kinds) totals.kinds[k] = (totals.kinds[k] || 0) + p.kinds[k];
  }
  totals.uniqueWords = words.size;

  // ---- time ----------------------------------------------------------------------
  let startDay = 0;
  let endDay = -1;
  for (const d of dayCounts.keys()) {
    if (endDay < startDay) startDay = endDay = d;
    if (d < startDay) startDay = d;
    if (d > endDay) endDay = d;
  }
  const spanDays = endDay >= startDay ? endDay - startDay + 1 : 0;
  const days = new Uint32Array(spanDays);
  for (const [d, n] of dayCounts) days[d - startDay] = n;

  let streak = null;
  let streakRun = 0;
  const topDays = [];
  for (let i = 0; i < spanDays; i++) {
    const n = days[i];
    if (n) {
      streakRun++;
      if (!streak || streakRun > streak.days) streak = { days: streakRun, fromDay: startDay + i - streakRun + 1, toDay: startDay + i };
      if (topDays.length < 3 || n > topDays[topDays.length - 1].count) {
        topDays.push({ day: startDay + i, count: n });
        topDays.sort((x, y) => y.count - x.count || x.day - y.day);
        if (topDays.length > 3) topDays.pop();
      }
    } else {
      streakRun = 0;
    }
  }

  const hours = new Array(24).fill(0);
  const dows = new Array(7).fill(0);
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const n = heat[d * 24 + h];
      hours[h] += n;
      dows[d] += n;
    }
  }
  let peakHour = 0;
  for (let h = 1; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h;
  let peakDow = 0;
  for (let d = 1; d < 7; d++) if (dows[d] > dows[peakDow]) peakDow = d;
  let prime = { fromHour: 0, share: 0 };
  for (let h = 0; h < 24; h++) {
    const n = hours[h] + hours[(h + 1) % 24] + hours[(h + 2) % 24];
    const share = totals.messages ? n / totals.messages : 0;
    if (share > prime.share) prime = { fromHour: h, share };
  }
  let night = 0;
  for (let h = 0; h < 5; h++) night += hours[h];

  const monthKeys = [...months.keys()].sort((x, y) => x - y);
  const monthList = [];
  if (monthKeys.length) {
    for (let key = monthKeys[0]; key <= monthKeys[monthKeys.length - 1]; key++) {
      const arr = months.get(key);
      const by = arr ? Array.from(arr) : new Array(slots).fill(0);
      monthList.push({ key, ...monthKeyParts(key), total: by.reduce((s, n) => s + n, 0), by });
    }
  }

  // ---- duo: the two people who answer each other most ----------------------------
  let duo = null;
  if (pairs) {
    for (let x = 0; x < K; x++) {
      for (let y = x + 1; y < K; y++) {
        const n = pairs[x * K + y] + pairs[y * K + x];
        if (n >= 20 && (!duo || n > duo.n)) duo = { a: ranked[x], b: ranked[y], n };
      }
    }
  }

  const activeDays = dayCounts.size;
  const stats = {
    chat: { title: chat.title, platform: chat.platform, type: chat.type, participants: P },
    range: {
      from: opts.from ?? -Infinity,
      to: opts.to ?? Infinity,
      firstT: firstMessage ? firstMessage.t : 0,
      lastT: prevFrom === -1 ? 0 : prevT,
      spanDays,
      activeDays,
    },
    totals,
    perDay: {
      avg: spanDays ? totals.messages / spanDays : 0,
      avgActive: activeDays ? totals.messages / activeDays : 0,
    },
    people,
    series: { ids: ranked.slice(0, seriesCount), others: hasOthers },
    timeline: { startDay, days: Array.from(days), months: monthList },
    hours,
    dows,
    heat: Array.from(heat),
    records: {
      busiestDay: topDays[0] || null,
      topDays,
      streak,
      silence: silence && silence.ms >= DAY ? silence : null,
      firstMessage,
      peakHour,
      peakDow,
      primeTime: prime,
      nightShare: totals.messages ? night / totals.messages : 0,
      session: bestSession ? { ...bestSession, minutes: Math.round((bestSession.to - bestSession.from) / MIN) } : null,
      mostReacted,
      longestMessage: people.reduce((best, p) => (p.longest && (!best || p.longest.words > best.words) ? { ...p.longest, from: p.idx } : best), null),
    },
    convos: { count: convos, avgMessages: convos ? totals.messages / convos : 0 },
    words: { top: topN(words, 40, 2).map(([w, n]) => ({ w, n })), unique: words.size },
    emojis: {
      top: topN(emojis, 16).map(([e, n]) => ({ e: emojiShown.get(e) || emojiDisplay(e), n })),
      total: totals.emojis,
      unique: emojis.size,
    },
    reactions: { top: topN(reactionMap, 8).map(([e, n]) => ({ e: emojiDisplay(e), n })), total: totals.reactions },
    domains: topN(domains, 10).map(([d, n]) => ({ d, n })),
    duo,
    fun: {
      novels: totals.words / WORDS_PER_NOVEL,
      typingHours: totals.chars / TYPING_CHARS_PER_MIN / 60,
      readAloudHours: totals.words / SPEAKING_WORDS_PER_MIN / 60,
    },
    awards: [],
  };
  stats.awards = computeAwards(stats);
  return stats;
}
