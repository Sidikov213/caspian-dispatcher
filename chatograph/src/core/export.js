// Export of the computed numbers (never the messages themselves).

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/**
 * Per-person table as CSV.
 * @param {ReturnType<import('./analyze.js').analyze>} stats
 * @param {(idx: number) => string} nameOf lets the caller anonymise names
 */
export function peopleCsv(stats, nameOf = (idx) => stats.people.find((p) => p.idx === idx).name) {
  const cols = [
    ['name', (p) => nameOf(p.idx)],
    ['messages', (p) => p.messages],
    ['share_pct', (p) => (p.share * 100).toFixed(1)],
    ['words', (p) => p.words],
    ['avg_words_per_message', (p) => p.avgWords.toFixed(2)],
    ['media', (p) => p.media],
    ['photos', (p) => p.kinds.photo || 0],
    ['stickers', (p) => p.kinds.sticker || 0],
    ['voice_messages', (p) => p.kinds.voice || 0],
    ['voice_seconds', (p) => p.voiceSec],
    ['emojis', (p) => p.emojis],
    ['links', (p) => p.links],
    ['questions', (p) => p.questions],
    ['conversations_started', (p) => p.starts],
    ['median_reply_seconds', (p) => (p.medianReply === null ? '' : Math.round(p.medianReply))],
    ['reactions_received', (p) => p.reactionsReceived],
    ['reactions_given', (p) => p.reactionsGiven],
    ['active_days', (p) => p.activeDays],
    ['night_share_pct', (p) => (p.nightShare * 100).toFixed(1)],
  ];
  const lines = [cols.map((c) => c[0]).join(',')];
  for (const p of stats.people) lines.push(cols.map((c) => csvCell(c[1](p))).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Whole stats object as pretty JSON, optionally with names replaced. */
export function statsJson(stats, nameOf) {
  const clone = JSON.parse(JSON.stringify(stats));
  if (nameOf) {
    for (const p of clone.people) p.name = nameOf(p.idx);
    clone.chat.title = '';
    // Quoted message text can identify people too.
    for (const p of clone.people) if (p.longest) p.longest.text = '';
    for (const k of ['firstMessage', 'mostReacted', 'longestMessage']) if (clone.records[k]) clone.records[k].text = '';
  }
  return JSON.stringify(clone, null, 2);
}
