// Dashboard charts, built from plain HTML so they reflow on a phone and take
// their colours from the theme tokens. Marks carry colour; text never does.

import { h } from './dom.js';
import { dowOfDay, dayStart, parts } from '../core/time.js';

// ---- tooltip ------------------------------------------------------------------

let tipEl = null;

function tipShow(anchor, nodes) {
  if (!tipEl) {
    tipEl = h('div.tip', { role: 'tooltip', hidden: true });
    document.body.append(tipEl);
    window.addEventListener('scroll', tipHide, { passive: true, capture: true });
  }
  tipEl.replaceChildren(...nodes);
  tipEl.hidden = false;
  const r = anchor.getBoundingClientRect();
  const tr = tipEl.getBoundingClientRect();
  const x = Math.max(8, Math.min(window.innerWidth - tr.width - 8, r.left + r.width / 2 - tr.width / 2));
  let y = r.top - tr.height - 8;
  if (y < 8) y = r.bottom + 8;
  tipEl.style.left = x + 'px';
  tipEl.style.top = y + 'px';
}

export function tipHide() {
  if (tipEl) tipEl.hidden = true;
}

/** Show a tooltip for any descendant matching `selector`, on hover, touch and keyboard focus. */
function withTip(container, selector, build) {
  const find = (e) => {
    const el = e.target instanceof Element ? e.target.closest(selector) : null;
    return el && container.contains(el) ? el : null;
  };
  const show = (e) => {
    const el = find(e);
    if (el) tipShow(el, build(el));
  };
  container.addEventListener('pointerover', show);
  container.addEventListener('pointerdown', show);
  container.addEventListener('focusin', show);
  container.addEventListener('pointerout', (e) => find(e) && tipHide());
  container.addEventListener('focusout', tipHide);
  return container;
}

const tipHead = (value, labelText) => [h('b', value), labelText];

// ---- helpers ------------------------------------------------------------------

/** Round a maximum up to a clean number whose half is clean too (the axis has two gridlines). */
export function niceMax(v) {
  if (v <= 0) return 1;
  if (v <= 2) return 2;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / pow;
  for (const step of [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10]) if (f <= step) return Math.round(step * pow);
  return 10 * pow;
}

/** Quantile cut points over the non-zero values: darker steps for busier cells. */
function binner(values) {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return () => 0;
  const q = (p) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
  const cuts = [q(0.25), q(0.5), q(0.75), q(0.92)];
  return (v) => {
    if (v <= 0) return 0;
    let level = 2;
    for (const c of cuts) if (v > c) level++;
    return level; // 2 … 6
  };
}

const scaleLegend = (L) =>
  h('div.scale', L.t('dash.timeline.less'), [2, 3, 4, 5, 6].map((n) => h('i.c' + n)), L.t('dash.timeline.more'));

// ---- ranked horizontal bars -----------------------------------------------------

/**
 * @param {Array<{label: string, value: number, text: string, small?: string, cls?: string}>} rows
 * @param {{max?: number, compact?: boolean, dots?: boolean}} [o]
 */
export function rankBars(rows, o = {}) {
  const max = o.max || Math.max(...rows.map((r) => r.value), 1);
  return h(
    'div.rank' + (o.compact ? '.compact' : '') + (o.dots === false ? '.text' : ''),
    rows.map((r) =>
      h(
        'div.rank-row',
        h('div.rank-name', o.dots === false ? null : h('i.dot' + (r.cls ? '.' + r.cls : '')), h('span', { title: r.label }, r.label)),
        h('div.rank-bar', h('i.' + (r.cls || 'k1'), { style: { width: Math.max(0, (r.value / max) * 100) + '%' } })),
        h('div.rank-val', r.text, r.small ? h('small', r.small) : null)
      )
    )
  );
}

// ---- calendar: one cell per day -----------------------------------------------------

export function calendar(L, startDay, days) {
  const bin = binner(days);
  const offset = dowOfDay(startDay);
  const weeks = [];
  const months = [];
  let week = h('div.wk');
  for (let i = 0; i < offset; i++) week.append(h('i', { style: { visibility: 'hidden' } }));
  let lastMonth = -1;
  days.forEach((n, i) => {
    const day = startDay + i;
    if (week.children.length === 7) {
      weeks.push(week);
      week = h('div.wk');
    }
    const p = parts(dayStart(day));
    if (p.mo !== lastMonth) {
      // Label the week in which the month begins, unless it would collide with the previous label.
      const col = weeks.length;
      if (!months.length || col - months[months.length - 1].col >= 3) months.push({ col, text: L.monthShort(p.mo) });
      lastMonth = p.mo;
    }
    week.append(h('i.c' + bin(n), { dataset: { d: day, n } }));
  });
  weeks.push(week);

  const grid = withTip(h('div.cal', weeks), 'i[data-d]', (el) => {
    const n = Number(el.dataset.n);
    const when = L.date(dayStart(Number(el.dataset.d)));
    const dow = L.weekdayShort(dowOfDay(Number(el.dataset.d)));
    return tipHead(n ? L.count('message', n) : L.t('dash.tip.noMessages'), `${dow}, ${when}`);
  });
  const dayLabels = h('div.cal-days', [0, 1, 2, 3, 4, 5, 6].map((d) => h('span', d % 2 === 0 ? L.weekdayShort(d) : '')));
  const monthRow = h('div.cal-months', months.map((m) => h('span', { style: `--i:${m.col}` }, m.text)));
  return h('div', h('div.scroll-x', h('div.cal-wrap', monthRow, h('div.cal-body', dayLabels, grid))), scaleLegend(L));
}

// ---- columns ----------------------------------------------------------------------

function columnsFrame(max, L) {
  const top = niceMax(max);
  const lines = [top, top / 2].map((v) => h('div.gridline', { style: { bottom: (v / top) * 100 + '%' } }, h('span', L.compact(v))));
  return { top, lines };
}

/**
 * Months as stacked columns, one segment per tracked person.
 * @param {Array<{y: number, mo: number, total: number, by: number[]}>} months
 * @param {string[]} seriesNames  names in slot order; the last one may be "everyone else"
 * @param {string[]} seriesCls    k1 … k6 / k0, same order
 */
export function monthColumns(L, months, seriesNames, seriesCls) {
  const max = Math.max(...months.map((m) => m.total), 1);
  const { top, lines } = columnsFrame(max, L);
  const multiYear = months.length > 1 && months[0].y !== months[months.length - 1].y;
  const every = months.length > 36 ? 12 : months.length > 18 ? 3 : 1;
  const cols = months.map((m, i) =>
    h(
      'button.col',
      { type: 'button', dataset: { i }, 'aria-label': `${L.monthName(m.mo)} ${m.y}: ${L.count('message', m.total)}` },
      m.by.map((n, s) => (n ? h('i.' + seriesCls[s], { style: { height: (n / top) * 100 + '%' } }) : null))
    )
  );
  const labels = months.map((m, i) => {
    const show = every === 1 || (m.mo - 1) % every === 0 || i === 0;
    if (!show) return h('span');
    const yr = multiYear && (m.mo === 1 || i === 0) ? ` ’${String(m.y).slice(2)}` : '';
    return h('span', every === 12 ? String(m.y) : L.monthShort(m.mo) + yr);
  });
  const chart = withTip(h('div.cols', lines, cols), '.col', (el) => {
    const m = months[Number(el.dataset.i)];
    const rows = m.by
      .map((n, s) => ({ n, s }))
      .filter((x) => x.n > 0)
      .map((x) => h('div', h('span', h('i.' + seriesCls[x.s]), seriesNames[x.s]), h('strong', L.num(x.n))));
    return [h('b', L.count('message', m.total)), `${L.monthName(m.mo)} ${m.y}`, ...(seriesNames.length > 1 ? rows : [])];
  });
  const wide = months.length > 30 ? { style: { minWidth: months.length * 16 + 'px' } } : null;
  const legend = seriesNames.length > 1 ? h('div.legend', seriesNames.map((name, s) => h('span', h('i.' + seriesCls[s]), name))) : null;
  return h('div.dcol', legend, h('div.scroll-x', h('div', wide, chart, h('div.xlabels', labels))));
}

/** Twenty-four columns; the busiest three-hour window is the one in colour. */
export function hourColumns(L, hours, primeFrom) {
  const total = hours.reduce((s, n) => s + n, 0) || 1;
  const max = Math.max(...hours, 1);
  const { top, lines } = columnsFrame(max, L);
  const isPrime = (hr) => (hr - primeFrom + 24) % 24 < 3;
  const cols = hours.map((n, hr) =>
    h(
      'button.col',
      { type: 'button', dataset: { h: hr }, 'aria-label': `${L.hour(hr)}: ${L.count('message', n)}` },
      n ? h('i.' + (isPrime(hr) ? 'k1' : 'k0'), { style: { height: (n / top) * 100 + '%' } }) : null
    )
  );
  const chart = withTip(h('div.cols', lines, cols), '.col', (el) => {
    const hr = Number(el.dataset.h);
    return tipHead(L.count('message', hours[hr]), `${L.hour(hr)}–${L.hour((hr + 1) % 24)} · ${L.pct1(hours[hr] / total)}`);
  });
  const labels = hours.map((_, hr) => h('span', hr % 6 === 0 ? String(hr).padStart(2, '0') : ''));
  return h('div', chart, h('div.xlabels', labels));
}

/** A small single-series column chart (word search by month). */
export function miniColumns(L, points) {
  const max = Math.max(...points.map((p) => p.n), 1);
  const cols = points.map((p, i) =>
    h('button.col', { type: 'button', dataset: { i }, 'aria-label': `${p.label}: ${p.n}` }, p.n ? h('i.k1', { style: { height: (p.n / max) * 100 + '%' } }) : null)
  );
  const chart = withTip(h('div.cols', { style: { height: '90px', paddingLeft: '0' } }, cols), '.col', (el) => {
    const p = points[Number(el.dataset.i)];
    return tipHead(L.count('time', p.n), p.label);
  });
  const every = points.length > 18 ? 3 : 1;
  return h('div', chart, h('div.xlabels', { style: { paddingLeft: '0' } }, points.map((p, i) => h('span', i % every === 0 ? p.short : ''))));
}

// ---- weekday × hour ------------------------------------------------------------------

export function heatGrid(L, heat) {
  const bin = binner(heat);
  const cells = [];
  for (const hr of [0, 6, 12, 18]) cells.push(h('span', { style: { gridColumn: `${hr + 2} / span 3`, gridRow: '1' } }, L.hour(hr)));
  for (let d = 0; d < 7; d++) {
    cells.push(h('em', { style: { gridColumn: '1', gridRow: String(d + 2) } }, L.weekdayShort(d)));
    for (let hr = 0; hr < 24; hr++) {
      const n = heat[d * 24 + hr];
      cells.push(h('i.c' + bin(n), { dataset: { d, h: hr, n }, style: { gridColumn: String(hr + 2), gridRow: String(d + 2) } }));
    }
  }
  const grid = withTip(h('div.heat', cells), 'i[data-n]', (el) => {
    const n = Number(el.dataset.n);
    const hr = Number(el.dataset.h);
    return tipHead(n ? L.count('message', n) : L.t('dash.tip.noMessages'), `${L.weekday(Number(el.dataset.d))}, ${L.hour(hr)}–${L.hour((hr + 1) % 24)}`);
  });
  return h('div.dcol', grid, scaleLegend(L));
}
