// Canvas primitives for the story cards. Everything is laid out on a fixed
// 1080 × 1920 stage; the caller scales the context to whatever size it shows.

export const W = 1080;
export const H = 1920;
/** Content column. */
export const X0 = 84;
export const X1 = W - 84;
export const CW = X1 - X0;

const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
const FAMILY = {
  display: `"Unbounded", "Onest", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif, ${EMOJI}`,
  text: `"Onest", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif, ${EMOJI}`,
};

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ease = {
  out: (x) => 1 - Math.pow(1 - x, 3),
  expo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  back: (x) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2),
  inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
};
/** 0 → 1 over [start, start + dur] seconds. */
export const prog = (t, start, dur, fn = ease.out) => fn(clamp01((t - start) / dur));

export function setFont(c, family, weight, size) {
  c.font = `${weight} ${size}px ${FAMILY[family]}`;
}

const memo = new Map();
/** Font metrics change when the web fonts arrive. */
export const clearTextCache = () => memo.clear();

/** Largest size ≤ maxSize at which `str` fits `maxWidth`. Leaves the font set. */
export function fit(c, str, family, weight, maxSize, maxWidth, minSize = 22) {
  const key = `${family}|${weight}|${maxSize}|${maxWidth}|${str}`;
  let size = memo.get(key);
  if (size === undefined) {
    size = maxSize;
    setFont(c, family, weight, size);
    const w = c.measureText(str).width;
    if (w > maxWidth) {
      size = Math.max(minSize, Math.floor((size * maxWidth) / w));
      setFont(c, family, weight, size);
      while (size > minSize && c.measureText(str).width > maxWidth) {
        size -= 1;
        setFont(c, family, weight, size);
      }
    }
    memo.set(key, size);
  }
  setFont(c, family, weight, size);
  return size;
}

/** Cut `str` with an ellipsis so it fits `maxWidth` in the current font. */
export function ellipsize(c, str, maxWidth) {
  if (c.measureText(str).width <= maxWidth) return str;
  const chars = Array.from(str);
  while (chars.length > 1 && c.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
  return chars.join('').trimEnd() + '…';
}

/** Greedy word wrap in the current font. */
export function wrap(c, str, maxWidth, maxLines = 99) {
  const key = `w|${c.font}|${maxWidth}|${maxLines}|${str}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const lines = [];
  let line = '';
  for (const word of String(str).split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (c.measureText(next).width <= maxWidth || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  let out = lines;
  if (lines.length > maxLines) {
    out = lines.slice(0, maxLines);
    out[maxLines - 1] = ellipsize(c, out[maxLines - 1] + '…', maxWidth);
  }
  out = out.map((l) => ellipsize(c, l, maxWidth));
  memo.set(key, out);
  return out;
}

/** Text with letter spacing where the browser supports it. */
export function spaced(c, px) {
  if ('letterSpacing' in c) c.letterSpacing = px + 'px';
}

export function label(c, str, x, y, color, align = 'left') {
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(str, x, y);
}

/** Fade + rise an element in as p goes 0 → 1. */
export function reveal(c, p, fn, dy = 44) {
  if (p <= 0) return;
  c.save();
  c.globalAlpha *= clamp01(p);
  c.translate(0, (1 - p) * dy);
  fn();
  c.restore();
}

export function rr(c, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

export function box(c, x, y, w, h, r, color) {
  rr(c, x, y, w, h, r);
  c.fillStyle = color;
  c.fill();
}

export function disc(c, x, y, r, color) {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}

/** A starburst badge. */
export function burst(c, x, y, outer, inner, spikes, color, rot = 0) {
  c.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = rot + (i * Math.PI) / spikes;
    c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

/** A chat bubble: rounded box with a tail at the bottom corner. */
export function bubble(c, x, y, w, h, r, color, tail = 'left') {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  if (tail === 'right') {
    c.lineTo(x + w, y + h + r * 0.55);
    c.lineTo(x + w - r * 1.1, y + h);
  } else {
    c.arcTo(x + w, y + h, x, y + h, r);
  }
  if (tail === 'left') {
    c.lineTo(x + r * 1.1, y + h);
    c.lineTo(x, y + h + r * 0.55);
  } else {
    c.arcTo(x, y + h, x, y, r);
  }
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

/** An uppercase tag in a pill; returns its width. */
export function pill(c, str, x, y, bg, fg, size = 34) {
  setFont(c, 'text', 700, size);
  spaced(c, size * 0.06);
  const text = str.toUpperCase();
  const padX = size * 0.7;
  const w = Math.min(CW, c.measureText(text).width + padX * 2);
  const h = size * 1.9;
  box(c, x, y, w, h, h / 2, bg);
  c.save();
  rr(c, x, y, w, h, h / 2);
  c.clip();
  label(c, text, x + padX, y + h / 2 + size * 0.35, fg);
  c.restore();
  spaced(c, 0);
  return w;
}

/** The Chatograph mark: a bubble with three bars inside. */
export function logoMark(c, x, y, size, fg, bg) {
  const s = size;
  bubble(c, x, y, s, s * 0.82, s * 0.24, fg, 'left');
  const bw = s * 0.14;
  const base = y + s * 0.64;
  const hs = [0.2, 0.36, 0.5];
  for (let i = 0; i < 3; i++) {
    box(c, x + s * 0.2 + i * (bw + s * 0.09), base - s * hs[i], bw, s * hs[i], bw * 0.3, bg);
  }
}

/** Hex colour with alpha. */
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
