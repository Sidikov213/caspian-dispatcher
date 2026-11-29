// The dashboard: every number behind the story, laid out for reading.

import { h, fill, icon, ICONS, logoSvg } from './dom.js';
import { rankBars, calendar, monthColumns, hourColumns, heatGrid, miniColumns, tipHide } from './charts.js';
import { awardText } from './award-text.js';
import { selectAwards } from '../core/awards.js';
import { dayStart, monthKeyParts } from '../core/time.js';

const MEDIA_KINDS = ['photo', 'video', 'voice', 'round', 'sticker', 'gif', 'file', 'media'];

export function renderDashboard(app) {
  const { L, stats: S } = app;
  const T = L.t;
  const nameOf = app.nameOf;
  const disposers = [tipHide];

  const slot = new Map(S.series.ids.map((idx, i) => [idx, 'k' + (i + 1)]));
  const cls = (idx) => slot.get(idx) || 'k0';
  const sec = (title, sub, ...body) => h('section.dsec', h('div.section-head', h('h2.h2', title), sub ? h('p.sub', sub) : null), ...body);
  const col = (title, sub, ...body) => h('div.dcol', title ? h('h3.h3', title) : null, sub ? h('p.sub', sub) : null, ...body);
  const fact = (text) => h('p.fact', text);

  // ---- sticky bar ----------------------------------------------------------------
  const period = h(
    'select.select',
    { id: 'period', 'aria-label': T('dash.periodLabel') },
    h('option', { value: 'all', selected: app.range.year === null }, T('dash.periodAll')),
    app.years
      .slice()
      .reverse()
      .map((y) => h('option', { value: String(y.y), selected: app.range.year === y.y }, T('dash.periodYear', { y: y.y })))
  );
  period.addEventListener('change', () => app.setRange(period.value === 'all' ? null : Number(period.value)));
  const anonBox = h('input', { type: 'checkbox', id: 'anon', checked: app.anon });
  anonBox.addEventListener('change', () => app.setAnon(anonBox.checked));
  const watch = (extra = '') => h('button.btn.btn-hot' + extra, { type: 'button', onclick: () => app.openStory(), disabled: !S.totals.messages }, icon(ICONS.play, { fill: true }), T('dash.watch'));

  const subtitle = [T('platform.' + S.chat.platform), S.totals.messages ? L.dateRange(S.range.firstT, S.range.lastT) : null, L.count('person', S.people.length)].filter(Boolean).join(' · ');
  const bar = h(
    'header.bar',
    h(
      'div.wrap.bar-in',
      h('button.logo', { type: 'button', onclick: () => app.reset(), 'aria-label': T('dash.back'), title: T('dash.back') }, logoSvg()),
      h('div.bar-title', h('h1', { title: app.title }, app.title), h('span', subtitle)),
      h(
        'div.bar-actions',
        app.years.length ? period : null,
        h('label.toggle', { for: 'anon' }, anonBox, T('dash.anonymize')),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => app.setLang(app.lang === 'ru' ? 'en' : 'ru'), 'aria-label': T('common.lang'), title: T('common.lang') }, T('common.langCode')),
        watch('.btn-sm')
      )
    )
  );

  const banner = app.isDemo ? h('div.banner', h('span', T('dash.demoBanner')), h('button.btn.btn-sm', { type: 'button', onclick: () => app.reset() }, T('dash.demoCta'))) : null;

  if (!S.totals.messages) {
    return {
      node: h('div', bar, h('main.wrap', banner, h('div.center', h('p.empty', T('dash.emptyRange'))))),
      dispose: () => disposers.forEach((fn) => fn()),
    };
  }

  // ---- headline numbers ----------------------------------------------------------
  const kpi = (value, unit, sub, hero = false) => h('div.kpi' + (hero ? '.kpi-hero' : ''), h('b', value), unit ? h('em', unit) : null, h('span', sub));
  const kpis = h(
    'section.kpis',
    kpi(L.num(S.totals.messages), L.plural('message', S.totals.messages), T('dash.kpi.messages'), true),
    kpi(L.compact(S.totals.words), L.plural('word', S.totals.words < 10000 ? S.totals.words : 5), T('dash.kpi.words')),
    kpi(L.num(S.range.activeDays), L.plural('day', S.range.activeDays), T('dash.kpi.activeDays', { total: L.num(S.range.spanDays) })),
    kpi(S.perDay.avg >= 10 ? L.num(S.perDay.avg) : L.dec(S.perDay.avg), L.plural('message', S.perDay.avg >= 10 ? Math.round(S.perDay.avg) : S.perDay.avg), T('dash.kpi.perDay')),
    kpi(L.dur(S.fun.readAloudHours * 3600), T('dash.kpi.aloudUnit'), T('dash.kpi.aloud'))
  );

  // ---- who writes how much ---------------------------------------------------------
  const peopleRows = S.people.map((p) => ({ label: nameOf(p.idx), value: p.messages, text: L.num(p.messages), small: L.pct1(p.share), cls: cls(p.idx) }));
  const peopleBox = h('div');
  let expanded = false;
  const drawPeople = () => {
    const rows = expanded ? peopleRows : peopleRows.slice(0, 8);
    fill(
      peopleBox,
      rankBars(rows, { max: peopleRows[0].value }),
      peopleRows.length > 8
        ? h('button.link-btn', { type: 'button', style: { marginTop: '14px' }, onclick: () => ((expanded = !expanded), drawPeople()) }, expanded ? T('dash.people.showLess') : `${T('dash.people.showAll')} (${L.num(peopleRows.length)})`)
        : null
    );
  };
  drawPeople();
  const people = sec(T('dash.people.title'), T('dash.people.sub'), h('div.panel', peopleBox));

  // ---- time ----------------------------------------------------------------------
  const seriesNames = S.series.ids.map(nameOf);
  const seriesCls = S.series.ids.map((_, i) => 'k' + (i + 1));
  if (S.series.others) {
    seriesNames.push(T('common.others'));
    seriesCls.push('k0');
  }
  const showCal = S.range.spanDays >= 2 && S.range.spanDays <= 371;
  const timeline = h(
    'section.dsec',
    showCal ? h('div.section-head', h('h2.h2', T('dash.timeline.title')), h('p.sub', T('dash.timeline.sub'))) : null,
    showCal ? h('div.panel', calendar(L, S.timeline.startDay, S.timeline.days)) : null,
    S.timeline.months.length >= 2
      ? [
          h('div.section-head', { style: showCal ? { marginTop: '34px' } : null }, h('h2.h2', T('dash.timeline.titleMonths')), h('p.sub', T('dash.timeline.subMonths'))),
          h('div.panel', monthColumns(L, S.timeline.months, seriesNames, seriesCls)),
        ]
      : null
  );

  const prime = S.records.primeTime;
  const rhythm = sec(
    T('dash.rhythm.title'),
    T('dash.rhythm.sub'),
    h(
      'div.dgrid',
      h('div.panel', heatGrid(L, S.heat)),
      h(
        'div.dcol',
        h('div.panel', col(T('dash.rhythm.hoursTitle'), T('dash.rhythm.peak', { hour: L.hour(S.records.peakHour) }), hourColumns(L, S.hours, prime.fromHour))),
        h(
          'div.facts',
          fact(T('dash.rhythm.prime', { from: L.hour(prime.fromHour), to: L.hour((prime.fromHour + 3) % 24), pct: L.pct(prime.share) })),
          S.records.nightShare >= 0.01 ? fact(T('dash.rhythm.night', { pct: L.pct1(S.records.nightShare) })) : null,
          fact(T('dash.rhythm.busiestDow', { day: L.weekday(S.records.peakDow) }))
        )
      )
    )
  );

  // ---- pace ----------------------------------------------------------------------
  let pace = null;
  if (S.people.length >= 2) {
    const repliers = S.people.filter((p) => p.replyCount >= 5 && p.medianReply !== null).sort((a, b) => a.medianReply - b.medianReply).slice(0, 8);
    const starters = S.people.filter((p) => p.starts > 0).sort((a, b) => b.starts - a.starts).slice(0, 8);
    const closers = S.people.filter((p) => p.ends > 0).sort((a, b) => b.ends - a.ends).slice(0, 8);
    const few = () => h('p.empty', T('dash.pace.few'));
    pace = sec(
      T('dash.pace.title'),
      null,
      h(
        'div.dgrid.dgrid-3',
        col(T('dash.pace.reply'), T('dash.pace.replySub'), repliers.length ? rankBars(repliers.map((p) => ({ label: nameOf(p.idx), value: p.medianReply, text: L.dur(p.medianReply), cls: cls(p.idx) })), { compact: true }) : few()),
        col(T('dash.pace.starts'), T('dash.pace.startsSub'), starters.length ? rankBars(starters.map((p) => ({ label: nameOf(p.idx), value: p.starts, text: L.num(p.starts), small: L.pct1(p.starts / S.convos.count), cls: cls(p.idx) })), { compact: true }) : few()),
        col(T('dash.pace.ends'), T('dash.pace.endsSub'), closers.length ? rankBars(closers.map((p) => ({ label: nameOf(p.idx), value: p.ends, text: L.num(p.ends), small: L.pct1(p.ends / S.convos.count), cls: cls(p.idx) })), { compact: true }) : few())
      )
    );
  }

  // ---- words ---------------------------------------------------------------------
  const topWords = S.words.top.slice(0, 12);
  const signers = S.people.filter((p) => p.signature.length).slice(0, 8);
  const searchInput = h('input', { type: 'search', id: 'word-search', autocomplete: 'off', placeholder: T('dash.words.searchPh', { example: topWords[0] ? topWords[0].w : '' }) });
  const searchOut = h('div.dcol', { 'aria-live': 'polite' });
  let searchTimer = 0;
  const runSearch = () => {
    const q = searchInput.value.trim();
    if (q.length < 2) return fill(searchOut);
    const r = app.search(q);
    if (!r.total) return fill(searchOut, h('p.empty', T('dash.words.searchNone')));
    const rows = r.byPerson.slice(0, 8).map((x) => ({ label: nameOf(x.idx), value: x.n, text: L.num(x.n), small: L.pct1(x.n / r.total), cls: cls(x.idx) }));
    const points = [];
    if (r.byMonth.length >= 2) {
      const map = new Map(r.byMonth.map((m) => [m.key, m.n]));
      for (let key = r.byMonth[0].key; key <= r.byMonth[r.byMonth.length - 1].key; key++) {
        const { y, mo } = monthKeyParts(key);
        points.push({ n: map.get(key) || 0, label: `${L.monthName(mo)} ${y}`, short: L.monthShort(mo) });
      }
    }
    fill(searchOut, fact(T('dash.words.searchTotal', { times: L.count('time', r.total) })), rankBars(rows, { compact: true }), points.length >= 2 && points.length <= 60 ? miniColumns(L, points) : null);
  };
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 180);
  });
  disposers.push(() => clearTimeout(searchTimer));
  const longest = S.records.longestMessage;
  const words = sec(
    T('dash.words.title'),
    null,
    topWords.length >= 3
      ? h(
          'div.dgrid',
          col(T('dash.words.top'), T('dash.words.topSub'), rankBars(topWords.map((w) => ({ label: w.w, value: w.n, text: L.num(w.n) })), { dots: false })),
          h(
            'div.dcol',
            signers.length
              ? col(T('dash.words.signature'), T('dash.words.signatureSub'), h('div.sig', signers.map((p) => [h('div.rank-name', h('i.dot.' + cls(p.idx)), h('span', nameOf(p.idx))), h('div.chips', p.signature.map((w) => h('span.chip', w.w, h('small', L.num(w.n)))))])))
              : null,
            h('div.facts', fact(T('dash.words.unique', { n: L.num(S.words.unique) })), longest && longest.words >= 20 ? fact(T('dash.words.longest', { words: L.count('word', longest.words), name: nameOf(longest.from) })) : null)
          )
        )
      : h('p.empty', T('dash.words.none')),
    h('div.panel.search', { style: { marginTop: '28px' } }, h('label', { for: 'word-search' }, T('dash.words.search')), searchInput, searchOut)
  );

  // ---- emoji ---------------------------------------------------------------------
  const emojiRow = (list) => h('div.emoji-row', list.map((e) => h('div.emoji-cell', h('b', e.e), h('small', L.compact(e.n)))));
  const favs = S.people.filter((p) => p.topEmojis.length).slice(0, 8);
  const emoji = sec(
    T('dash.emoji.title'),
    null,
    h(
      'div.dgrid',
      h(
        'div.dcol',
        col(T('dash.emoji.top'), null, S.emojis.top.length ? emojiRow(S.emojis.top.slice(0, 12)) : h('p.empty', T('dash.emoji.none'))),
        col(T('dash.emoji.reactions'), null, S.reactions.top.length ? emojiRow(S.reactions.top) : h('p.empty', T('dash.emoji.noReactions')))
      ),
      favs.length ? col(T('dash.emoji.favorite'), null, h('div.fav', favs.map((p) => [h('div.rank-name', h('i.dot.' + cls(p.idx)), h('span', nameOf(p.idx))), h('b', p.topEmojis.map((e) => e.e).join(''))]))) : null
    )
  );

  // ---- media ---------------------------------------------------------------------
  const tile = (value, labelText) => h('div.tile', h('b', value), h('span', labelText));
  const tiles = [];
  for (const k of MEDIA_KINDS) if (S.totals.kinds[k]) tiles.push(tile(L.num(S.totals.kinds[k]), T('dash.kinds.' + k)));
  if (S.totals.links) tiles.push(tile(L.num(S.totals.links), T('dash.kinds.link')));
  if (S.totals.kinds.poll) tiles.push(tile(L.num(S.totals.kinds.poll), T('dash.kinds.poll')));
  if (S.totals.forwarded) tiles.push(tile(L.num(S.totals.forwarded), T('dash.kinds.forwarded')));
  if (S.totals.edited) tiles.push(tile(L.num(S.totals.edited), T('dash.kinds.edited')));
  if (S.totals.deleted) tiles.push(tile(L.num(S.totals.deleted), T('dash.kinds.deleted')));
  if (S.totals.calls) tiles.push(tile(L.num(S.totals.calls), T('dash.kinds.call')));
  const durations = [];
  if (S.totals.voiceSec >= 60) durations.push(tile(L.dur(S.totals.voiceSec), T('dash.media.voiceTotal')));
  if (S.totals.roundSec >= 60) durations.push(tile(L.dur(S.totals.roundSec), T('dash.media.roundTotal')));
  if (S.totals.callSec >= 60) durations.push(tile(L.dur(S.totals.callSec), T('dash.media.callTotal')));
  const media = sec(
    T('dash.media.title'),
    null,
    tiles.length || durations.length
      ? h('div.dgrid', h('div.tiles', durations, tiles), S.domains.length ? col(T('dash.media.links'), null, rankBars(S.domains.slice(0, 8).map((d) => ({ label: d.d, value: d.n, text: L.num(d.n) })), { dots: false })) : null)
      : h('p.empty', T('dash.media.none'))
  );

  // ---- records -------------------------------------------------------------------
  const R = S.records;
  const quote = (text) => (!app.anon && text ? h('q', text) : null);
  const record = (title, big, ...rest) => h('div.record', h('dt', title), h('dd', h('b', big), ...rest));
  const recs = [];
  if (R.busiestDay) recs.push(record(T('dash.records.busiest'), L.date(dayStart(R.busiestDay.day)), h('span', L.count('message', R.busiestDay.count))));
  if (R.streak) recs.push(record(T('dash.records.streak'), L.count('day', R.streak.days), h('span', `${T('dash.records.streakSub')} · ${L.dateRange(dayStart(R.streak.fromDay), dayStart(R.streak.toDay))}`)));
  if (R.silence) recs.push(record(T('dash.records.silence'), L.dur(R.silence.ms / 1000), h('span', L.dateRange(R.silence.from, R.silence.to))));
  if (R.session) recs.push(record(T('dash.records.session'), L.dur(R.session.minutes * 60), h('span', `${L.count('message', R.session.count)} · ${L.date(R.session.from)}`)));
  if (S.duo) recs.push(record(T('dash.records.duo'), `${nameOf(S.duo.a)} + ${nameOf(S.duo.b)}`, h('span', T('dash.records.duoSub'))));
  if (R.mostReacted) recs.push(record(T('dash.records.mostReacted'), L.count('reaction', R.mostReacted.n), quote(R.mostReacted.text), h('span', `${nameOf(R.mostReacted.from)} · ${L.date(R.mostReacted.t)}`)));
  if (R.firstMessage) recs.push(record(T('dash.records.first'), L.date(R.firstMessage.t), quote(R.firstMessage.text), h('span', nameOf(R.firstMessage.from))));
  const records = sec(T('dash.records.title'), null, h('dl.records', recs));

  // ---- awards --------------------------------------------------------------------
  const picked = selectAwards(S.awards, 12, 3);
  const awards = sec(
    T('dash.awards.title'),
    T('dash.awards.sub'),
    picked.length
      ? h('div.awards', picked.map((a, i) => {
          const txt = awardText(L, a);
          return h('div.award.a' + (i % 6), h('i', txt.icon), h('div', { style: { minWidth: '0' } }, h('b', txt.title), h('strong', nameOf(a.idx)), h('span', txt.text)));
        }))
      : h('p.empty', T('dash.awards.none'))
  );

  // ---- the full table --------------------------------------------------------------
  const columns = [
    ['name', (p) => nameOf(p.idx), (p) => nameOf(p.idx)],
    ['messages', (p) => p.messages, (p) => L.num(p.messages)],
    ['share', (p) => p.share, (p) => L.pct1(p.share)],
    ['words', (p) => p.words, (p) => L.num(p.words)],
    ['avg', (p) => p.avgWords, (p) => L.dec(p.avgWords)],
    ['media', (p) => p.media, (p) => L.num(p.media)],
    ['emoji', (p) => p.emojis, (p) => L.num(p.emojis)],
    ['reply', (p) => (p.medianReply === null ? Infinity : p.medianReply), (p) => (p.medianReply === null ? '—' : L.dur(p.medianReply))],
    ['starts', (p) => p.starts, (p) => L.num(p.starts)],
    ['days', (p) => p.activeDays, (p) => L.num(p.activeDays)],
    ['night', (p) => p.nightShare, (p) => L.pct1(p.nightShare)],
  ];
  let sortKey = 'messages';
  let sortDir = -1;
  const tableBox = h('div.scroll-x');
  const drawTable = () => {
    const colDef = columns.find((c) => c[0] === sortKey);
    const rows = S.people.slice().sort((a, b) => {
      const x = colDef[1](a);
      const y = colDef[1](b);
      return (typeof x === 'string' ? x.localeCompare(y, L.locale) : x - y) * sortDir || a.idx - b.idx;
    });
    tableBox.replaceChildren(
      h(
        'table.table',
        h('thead', h('tr', columns.map(([key]) =>
          h('th', { scope: 'col', 'aria-sort': key === sortKey ? (sortDir < 0 ? 'descending' : 'ascending') : null },
            h('button', { type: 'button', onclick: () => {
              if (sortKey === key) sortDir = -sortDir;
              else {
                sortKey = key;
                sortDir = key === 'name' || key === 'reply' ? 1 : -1;
              }
              drawTable();
            } }, T('dash.table.' + key)))
        ))),
        h('tbody', rows.slice(0, 150).map((p) => h('tr', columns.map((c, i) => h(i ? 'td' : 'th', i ? null : { scope: 'row' }, c[2](p))))))
      )
    );
  };
  drawTable();
  const table = sec(
    T('dash.table.title'),
    T('dash.table.sub'),
    h('div.panel', tableBox, h('div.table-actions', h('button.btn.btn-sm', { type: 'button', onclick: () => app.exportCsv() }, icon(ICONS.download), T('dash.exportCsv')), h('button.btn.btn-sm', { type: 'button', onclick: () => app.exportJson() }, icon(ICONS.download), T('dash.exportJson'))))
  );

  const end = h('section.dsec.cta-end', watch(), h('button.btn', { type: 'button', onclick: () => app.reset() }, icon(ICONS.back), T('dash.back')));

  // On a phone the bar scrolls away, so the main action stays within reach at the bottom.
  const fab = h('div.fab', watch());
  const node = h('div', bar, h('main.wrap', banner, kpis, people, timeline, rhythm, pace, words, emoji, media, records, awards, table, end), h('footer.foot.wrap.dash-foot', h('p', T('footer.disclaimer')), h('p', T('footer.privacy'))), fab);
  return { node, dispose: () => disposers.forEach((fn) => fn()) };
}
