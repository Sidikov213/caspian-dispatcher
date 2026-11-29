// Award icons and wording, shared by the dashboard and the story cards.

export const AWARD_ICON = {
  chatterbox: '🎤', owl: '🦉', lark: '🌅', starter: '🚀', lightning: '⚡', thinker: '🤔', novelist: '✍️',
  telegraph: '📟', voice: '🎙️', circles: '🎬', stickers: '🧸', photographer: '📸', emoji: '😎', laugher: '😂',
  curious: '❓', linker: '🔗', editor: '✏️', loved: '❤️', generous: '🎁', capslock: '📢', burst: '🥁',
  marathon: '🏃', forwarder: '📮', lastword: '🫡', quiet: '🤫',
};

const PCT = new Set(['chatterbox', 'owl', 'lark', 'quiet']);
const DUR = new Set(['lightning', 'thinker', 'voice']);
const AVG = new Set(['novelist', 'telegraph']);
const UNIT = { starter: 'time', lastword: 'time', circles: 'round', stickers: 'sticker', photographer: 'photo', emoji: 'emoji', burst: 'message', marathon: 'day' };

/**
 * @param {ReturnType<import('../i18n/index.js').makeI18n>} L
 * @param {{id: string, value: number}} award
 * @returns {{icon: string, title: string, text: string}}
 */
export function awardText(L, award) {
  const { id, value } = award;
  let v;
  if (PCT.has(id)) v = L.pct1(value);
  else if (DUR.has(id)) v = L.dur(value);
  else if (AVG.has(id)) v = `${L.dec(value)} ${L.plural('word', value)}`;
  else if (UNIT[id]) v = L.count(UNIT[id], value);
  else v = L.num(value);
  return { icon: AWARD_ICON[id] || '🏆', title: L.t(`awards.${id}.title`), text: L.t(`awards.${id}.text`, { value: v }) };
}
