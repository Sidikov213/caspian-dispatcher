// Playful per-person titles. Every award is a comparison between people, so a
// one-person chat gets none, and nobody wins on a handful of messages.

/**
 * metric  — what is compared (higher wins unless `low`);
 * value   — what the UI prints;
 * ok      — is this person even a candidate;
 * weight  — how much fun the title is (breaks ties between awards).
 */
const DEFS = [
  { id: 'chatterbox', metric: (p) => p.messages, value: (p) => p.share, ok: () => true, weight: 1.0 },
  { id: 'owl', metric: (p) => p.nightShare, value: (p) => p.nightShare, ok: (p) => p.night >= 10, weight: 1.2 },
  { id: 'lark', metric: (p) => p.morningShare, value: (p) => p.morningShare, ok: (p) => p.morning >= 10, weight: 1.1 },
  { id: 'starter', metric: (p) => p.starts, value: (p) => p.starts, ok: (p) => p.starts >= 5, weight: 1.15 },
  { id: 'lightning', low: true, metric: (p) => p.medianReply, value: (p) => p.medianReply, ok: (p) => p.replyCount >= 20, weight: 1.2 },
  { id: 'thinker', metric: (p) => p.medianReply, value: (p) => p.medianReply, ok: (p) => p.replyCount >= 20, weight: 0.8 },
  { id: 'novelist', metric: (p) => p.avgWords, value: (p) => p.avgWords, ok: (p) => p.textMessages >= 30, weight: 1.1 },
  { id: 'telegraph', low: true, metric: (p) => p.avgWords, value: (p) => p.avgWords, ok: (p) => p.textMessages >= 30, weight: 0.8 },
  { id: 'voice', metric: (p) => p.voiceSec, value: (p) => p.voiceSec, ok: (p) => p.voiceSec >= 60, weight: 1.2 },
  { id: 'circles', metric: (p) => p.kinds.round || 0, value: (p) => p.kinds.round || 0, ok: (p) => (p.kinds.round || 0) >= 5, weight: 1.1 },
  { id: 'stickers', metric: (p) => p.kinds.sticker || 0, value: (p) => p.kinds.sticker || 0, ok: (p) => (p.kinds.sticker || 0) >= 10, weight: 1.1 },
  { id: 'photographer', metric: (p) => p.kinds.photo || 0, value: (p) => p.kinds.photo || 0, ok: (p) => (p.kinds.photo || 0) >= 10, weight: 1.0 },
  { id: 'emoji', metric: (p) => p.emojiRate, value: (p) => p.emojis, ok: (p) => p.emojis >= 20, weight: 1.0 },
  { id: 'laugher', metric: (p) => p.laughs / p.messages, value: (p) => p.laughs, ok: (p) => p.laughs >= 10, weight: 1.1 },
  { id: 'curious', metric: (p) => p.questions / p.messages, value: (p) => p.questions, ok: (p) => p.questions >= 10, weight: 0.9 },
  { id: 'linker', metric: (p) => p.links, value: (p) => p.links, ok: (p) => p.links >= 10, weight: 0.9 },
  { id: 'editor', metric: (p) => p.edited / p.messages, value: (p) => p.edited, ok: (p) => p.edited >= 10, weight: 0.9 },
  { id: 'loved', metric: (p) => p.reactionsReceived / p.messages, value: (p) => p.reactionsReceived, ok: (p) => p.reactionsReceived >= 20, weight: 1.1 },
  { id: 'generous', metric: (p) => p.reactionsGiven, value: (p) => p.reactionsGiven, ok: (p) => p.reactionsGiven >= 20, weight: 0.9 },
  { id: 'capslock', metric: (p) => p.caps, value: (p) => p.caps, ok: (p) => p.caps >= 5, weight: 1.0 },
  { id: 'burst', metric: (p) => p.maxRun, value: (p) => p.maxRun, ok: (p) => p.maxRun >= 8, weight: 0.9 },
  { id: 'marathon', metric: (p) => p.activeDays, value: (p) => p.activeDays, ok: (p) => p.activeDays >= 14, weight: 0.8 },
  { id: 'forwarder', metric: (p) => p.forwarded, value: (p) => p.forwarded, ok: (p) => p.forwarded >= 10, weight: 0.9 },
  { id: 'lastword', metric: (p) => p.ends, value: (p) => p.ends, ok: (p) => p.ends >= 5, weight: 0.85 },
  { id: 'quiet', low: true, groupOnly: 4, metric: (p) => p.messages, value: (p) => p.share, ok: () => true, weight: 0.7 },
];

/**
 * @returns {Array<{id: string, idx: number, value: number, score: number}>} one entry per award that has a clear winner, best first
 */
export function computeAwards(stats) {
  const floor = Math.max(20, stats.totals.messages * 0.01);
  const eligible = stats.people.filter((p) => p.messages >= floor);
  if (eligible.length < 2) return [];
  const out = [];
  for (const def of DEFS) {
    if (def.groupOnly && eligible.length < def.groupOnly) continue;
    const cands = [];
    for (const p of eligible) {
      if (!def.ok(p)) continue;
      const m = def.metric(p);
      if (m === null || m === undefined || Number.isNaN(m)) continue;
      cands.push({ p, m });
    }
    if (!cands.length) continue;
    cands.sort((a, b) => (def.low ? a.m - b.m : b.m - a.m));
    const best = cands[0];
    // The runner-up is everyone, not only qualifiers: a lone qualifier still has to stand out.
    let second = null;
    for (const p of eligible) {
      if (p === best.p) continue;
      const m = def.metric(p);
      if (m === null || m === undefined || Number.isNaN(m)) continue;
      if (second === null || (def.low ? m < second : m > second)) second = m;
    }
    let margin;
    if (second === null) margin = 0.5;
    else if (def.low) margin = second > 0 ? (second - best.m) / second : 0;
    else margin = best.m > 0 ? (best.m - second) / best.m : 0;
    if (margin <= 0.02) continue; // a tie is not a title
    out.push({ id: def.id, idx: best.p.idx, value: def.value(best.p), score: margin * def.weight });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

/**
 * Pick a handful for a poster: everyone gets their best title first, then the
 * strongest leftovers, never more than `perPerson` each.
 */
export function selectAwards(awards, max = 6, perPerson = 2) {
  const picked = [];
  const taken = new Map();
  const used = new Set();
  for (const a of awards) {
    if (picked.length >= max) break;
    if (taken.has(a.idx)) continue;
    picked.push(a);
    used.add(a.id);
    taken.set(a.idx, 1);
  }
  for (const a of awards) {
    if (picked.length >= max) break;
    if (used.has(a.id) || (taken.get(a.idx) || 0) >= perPerson) continue;
    picked.push(a);
    used.add(a.id);
    taken.set(a.idx, (taken.get(a.idx) || 0) + 1);
  }
  return picked;
}
