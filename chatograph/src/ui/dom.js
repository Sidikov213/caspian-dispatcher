// Tiny DOM helpers. All text goes in through textContent — names, chat titles
// and message excerpts come from user files and are never treated as markup.

/**
 * h('div.card.big', {onclick, 'aria-label': 'x'}, child, 'text', [more])
 * Children that are null / false are skipped.
 */
export function h(spec, attrs, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

/** Replace an element's children, skipping null / false the way h() does. */
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Inline icon from path data on a 24 × 24 grid, drawn with the current colour. */
export function icon(d, { fill = false } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', fill ? 'currentColor' : 'none');
  if (!fill) {
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
  }
  for (const part of [].concat(d)) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', part);
    svg.append(p);
  }
  return svg;
}

export const ICONS = {
  play: 'M7 4.5v15l12-7.5z',
  pause: ['M8 5v14', 'M16 5v14'],
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: ['M6 6l12 12', 'M18 6L6 18'],
  download: ['M12 4v11', 'M7 11l5 5 5-5', 'M5 20h14'],
  share: ['M12 15V4', 'M8 8l4-4 4 4', 'M6 12v7h12v-7'],
  video: ['M4 6h11v12H4z', 'M15 10l5-3v10l-5-3'],
  stack: ['M4 8l8-4 8 4-8 4z', 'M4 12l8 4 8-4', 'M4 16l8 4 8-4'],
  check: 'M5 12.5l4.5 4.5L19 7.5',
  upload: ['M12 16V5', 'M7 9l5-5 5 5', 'M5 20h14'],
  back: ['M10 6l-6 6 6 6', 'M4 12h16'],
};

/** The Chatograph mark as inline SVG. */
export function logoSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  };
  add('rect', { width: 64, height: 64, rx: 14, fill: '#2B2BE8' });
  add('path', { d: 'M14 16a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H26l-12 9z', fill: '#fff' });
  add('rect', { x: 21, y: 27, width: 5, height: 9, rx: 1.5, fill: '#2B2BE8' });
  add('rect', { x: 29.5, y: 21, width: 5, height: 15, rx: 1.5, fill: '#FF5A36' });
  add('rect', { x: 38, y: 16, width: 5, height: 20, rx: 1.5, fill: '#2B2BE8' });
  return svg;
}

/** Run after the browser has painted, so a spinner shows before heavy work. */
export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
