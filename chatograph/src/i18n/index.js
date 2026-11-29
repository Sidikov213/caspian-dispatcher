// Translation and formatting. One instance per language; no global state.

import ru from './ru.js';
import en from './en.js';
import { parts } from '../core/time.js';

export const LANGS = { ru, en };

/** Pick a language from the browser, falling back to English. */
export function detectLang(navLangs = []) {
  for (const l of navLangs) {
    const short = String(l).toLowerCase().slice(0, 2);
    if (short === 'ru' || short === 'uk' || short === 'be' || short === 'kk' || short === 'uz') return 'ru';
    if (short === 'en') return 'en';
  }
  return 'en';
}

export function makeI18n(lang) {
  const dict = LANGS[lang] || en;
  const locale = dict.locale;
  const rules = new Intl.PluralRules(locale);
  const nf = new Intl.NumberFormat(locale);
  const nf1 = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  const get = (key) => {
    let node = dict;
    for (const k of key.split('.')) {
      if (node === undefined || node === null) return undefined;
      node = node[k];
    }
    return node;
  };

  /** Translate; `{name}` placeholders are filled from vars. Unknown keys come back as-is. */
  const t = (key, vars) => {
    const s = get(key);
    if (typeof s !== 'string') return s === undefined ? key : s;
    return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? '' : vars[k])) : s;
  };

  /** The right plural form of a unit ("сообщение / сообщения / сообщений"). */
  const plural = (unit, n) => {
    const forms = get('units.' + unit);
    if (!forms) return unit;
    return forms[rules.select(n)] || forms.other;
  };

  const num = (n) => nf.format(Math.round(n));
  const dec = (n) => nf1.format(n);
  /** "1 284 сообщения" */
  const count = (unit, n) => `${num(n)} ${plural(unit, Math.round(n))}`;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const pct1 = (x) => (x > 0 && x < 0.01 ? '<1%' : pct(x));

  /** Compact figure for tight places: 1 284 / 12,9 тыс. / 4,2 млн */
  const compact = (n) => {
    if (n < 10000) return num(n);
    if (n < 1e6) return dec(n / 1000) + dict.compact.k;
    return dec(n / 1e6) + dict.compact.m;
  };

  /** Human duration from seconds: "42 сек", "14 мин", "3 ч 12 мин", "6 дн 18 ч". */
  const dur = (sec) => {
    const u = dict.dur;
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return `${sec} ${u.s}`;
    if (sec < 600) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return s ? `${m} ${u.m} ${s} ${u.s}` : `${m} ${u.m}`;
    }
    if (sec < 3600) return `${Math.round(sec / 60)} ${u.m}`;
    if (sec < 86400) {
      const h = Math.floor(sec / 3600);
      const m = Math.round((sec % 3600) / 60);
      return m ? `${h} ${u.h} ${m} ${u.m}` : `${h} ${u.h}`;
    }
    const d = Math.floor(sec / 86400);
    const h = Math.round((sec % 86400) / 3600);
    return h ? `${d} ${u.d} ${h} ${u.h}` : `${d} ${u.d}`;
  };

  const pad = (n) => String(n).padStart(2, '0');
  const hour = (h) => `${pad(h)}:00`;
  const time = (ts) => {
    const p = parts(ts);
    return `${pad(p.h)}:${pad(p.mi)}`;
  };
  const monthName = (mo) => dict.months.full[mo - 1];
  const monthShort = (mo) => dict.months.short[mo - 1];
  const dayMonth = (ts) => {
    const p = parts(ts);
    return dict.dateDayMonth(p.d, dict.months.gen[p.mo - 1]);
  };
  const date = (ts) => {
    const p = parts(ts);
    return dict.dateFull(p.d, dict.months.gen[p.mo - 1], p.y);
  };
  const dateShort = (ts) => {
    const p = parts(ts);
    return dict.dateDayMonth(p.d, dict.months.short[p.mo - 1]);
  };
  /** "1 января — 28 ноября 2026" or with both years when they differ. */
  const dateRange = (a, b) => {
    const pa = parts(a);
    const pb = parts(b);
    return pa.y === pb.y ? `${dayMonth(a)} — ${date(b)}` : `${date(a)} — ${date(b)}`;
  };
  const weekday = (dow) => dict.weekdays.full[dow];
  const weekdayShort = (dow) => dict.weekdays.short[dow];

  return { lang, locale, dict, t, plural, num, dec, count, pct, pct1, compact, dur, hour, time, monthName, monthShort, dayMonth, date, dateShort, dateRange, weekday, weekdayShort };
}
