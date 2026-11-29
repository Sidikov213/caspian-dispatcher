// The story: a dozen cards built from the statistics. Every card is a pure
// function of (context, time), so the same code animates on screen, renders
// the final frame for a PNG and plays into a video recorder.

import { W, H, X0, X1, CW, prog, ease, setFont, fit, wrap, ellipsize, label, reveal, box, disc, burst, bubble, pill, logoMark, alpha, spaced } from './draw.js';
import { selectAwards } from '../core/awards.js';
import { parts, dayStart } from '../core/time.js';
import { awardText } from '../ui/award-text.js';

/** A time far past every animation: the finished card. */
export const FINAL = 99;

const P = {
  blue: { bg: '#2B2BE8', fg: '#FFFFFF', a1: '#FFD43A', a2: '#FF5A36' },
  coral: { bg: '#FF5A36', fg: '#1B0B06', a1: '#FFFFFF', a2: '#2B2BE8' },
  yellow: { bg: '#FFD43A', fg: '#17130A', a1: '#2B2BE8', a2: '#FF5A36' },
  teal: { bg: '#0F3D3E', fg: '#F2FFE9', a1: '#C6F35E', a2: '#FF8FB1' },
  ink: { bg: '#14142B', fg: '#FFFFFF', a1: '#FFD43A', a2: '#7B6CFF' },
  pink: { bg: '#FF8FB1', fg: '#2A0A18', a1: '#FFFFFF', a2: '#2B2BE8' },
  lime: { bg: '#C6F35E', fg: '#132008', a1: '#0F3D3E', a2: '#FF5A36' },
  paper: { bg: '#FFFFFF', fg: '#14142B', a1: '#2B2BE8', a2: '#FF5A36' },
  violet: { bg: '#7B6CFF', fg: '#FFFFFF', a1: '#FFD43A', a2: '#14142B' },
  mint: { bg: '#12C29B', fg: '#04261C', a1: '#FFFFFF', a2: '#14142B' },
};

/**
 * @param {ReturnType<import('../core/analyze.js').analyze>} S
 * @param {{L: any, nameOf: (idx: number) => string, title: string, site: string}} env
 * @returns {Array<{id: string, dur: number, draw: (c: CanvasRenderingContext2D, t: number) => void}>}
 */
export function buildSlides(S, env) {
  const { L, nameOf, title, site } = env;
  const T = L.t;
  if (!S.totals.messages) return [];

  const y1 = parts(S.range.firstT).y;
  const y2 = parts(S.range.lastT).y;
  const single = y1 === y2;
  const bigLabel = single ? String(y1) : `${y1}–${y2}`;
  const tag = single ? T('story.tagYear', { y: y1 }) : T('story.tagAll');

  /** A figure and the number its unit should agree with ("12,5 тыс. сообщений", not "сообщения"). */
  const fig = (n) => (n < 100000 ? [L.num(n), Math.round(n)] : [L.compact(n), 5]);

  // ---- shared chrome ---------------------------------------------------------
  const paint = (c, pal) => {
    c.globalAlpha = 1;
    c.fillStyle = pal.bg;
    c.fillRect(0, 0, W, H);
  };
  const header = (c, pal, t) => {
    reveal(c, prog(t, 0, 0.5), () => {
      logoMark(c, X0, 148, 54, pal.fg, pal.bg);
      setFont(c, 'display', 700, 28);
      spaced(c, 1.5);
      label(c, L.dict.brand.toUpperCase(), X0 + 74, 188, pal.fg);
      spaced(c, 0);
      setFont(c, 'text', 600, 30);
      label(c, tag, X1, 188, alpha(pal.fg, 0.78), 'right');
    }, 0);
  };
  const footer = (c, pal) => {
    // The address is what brings the next person in: it is never cut short. A long one
    // gets a smaller size, and the chat title takes whatever room is left.
    let taken = 0;
    if (site) {
      fit(c, site, 'display', 600, 26, CW * 0.72, 17);
      taken = c.measureText(site).width + 36;
      label(c, site, X1, 1838, pal.fg, 'right');
    }
    setFont(c, 'text', 600, 30);
    if (CW - taken > 140) label(c, ellipsize(c, title, CW - taken), X0, 1838, alpha(pal.fg, 0.72));
  };
  const kicker = (c, pal, t, str, y = 280) => reveal(c, prog(t, 0.1, 0.5), () => pill(c, str, X0, y, pal.fg, pal.bg), 30);

  const slides = [];
  const add = (id, pal, dur, body) =>
    slides.push({
      id,
      dur,
      draw(c, t) {
        c.save();
        paint(c, pal);
        body(c, t, pal);
        header(c, pal, t);
        footer(c, pal);
        c.restore();
      },
    });

  // ---- 1. cover ----------------------------------------------------------------
  add('cover', P.blue, 5, (c, t, pal) => {
    disc(c, 880, 450, 240 * prog(t, 0, 0.9, ease.back), pal.a1);
    disc(c, 1010, 1560, 220 * prog(t, 0.15, 0.9, ease.back), pal.a2);
    const dots = prog(t, 0.3, 1);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) disc(c, X0 + 12 + i * 44, 1500 + j * 44, 6, alpha(pal.fg, 0.35 * dots));
    kicker(c, pal, t, T(single ? 'story.intro.kickerYear' : 'story.intro.kickerAll'));
    reveal(c, prog(t, 0.25, 0.7), () => {
      const size = fit(c, bigLabel, 'display', 900, 330, CW);
      label(c, bigLabel, X0 - size * 0.04, 960, pal.fg);
    }, 80);
    reveal(c, prog(t, 0.55, 0.6), () => {
      setFont(c, 'display', 700, 72);
      let lines = wrap(c, title, CW, 2);
      if (lines.length > 1) {
        setFont(c, 'display', 700, 58);
        lines = wrap(c, title, CW, 2);
      }
      lines.forEach((l, i) => label(c, l, X0, 1110 + i * 82, pal.fg));
      const y = 1110 + lines.length * 82 + 26;
      setFont(c, 'text', 500, 40);
      label(c, L.dateRange(S.range.firstT, S.range.lastT), X0, y, alpha(pal.fg, 0.85));
      const counts = `${L.count('message', S.totals.messages)} · ${L.count('person', S.people.length)}`;
      fit(c, counts, 'text', 600, 40, 660, 28);
      label(c, ellipsize(c, counts, 660), X0, y + 62, pal.fg);
    });
  });

  // ---- 2. how many messages ------------------------------------------------------
  add('messages', P.coral, 6, (c, t, pal) => {
    kicker(c, pal, t, T('story.messages.kicker'));
    const pop = prog(t, 0.2, 0.6, ease.back);
    c.save();
    c.translate(X0, 950);
    c.scale(pop, pop);
    c.translate(-X0, -950);
    bubble(c, X0, 470, CW, 480, 72, pal.a1, 'left');
    const total = S.totals.messages;
    const shown = Math.round(total * prog(t, 0.35, 1.3, ease.expo));
    fit(c, L.num(total), 'display', 900, 250, CW - 120);
    label(c, L.num(shown), X0 + 56, 760, pal.fg);
    setFont(c, 'display', 700, 58);
    label(c, L.plural('message', total), X0 + 60, 870, pal.fg);
    c.restore();

    const perDay = S.perDay.avg;
    const lines = [
      T('story.messages.perDay', { n: perDay >= 10 ? L.num(perDay) : L.dec(perDay) }),
      T('story.messages.words', { words: L.count('word', S.totals.words) }),
      T('story.messages.aloud', { dur: L.dur(S.fun.readAloudHours * 3600) }),
    ];
    lines.forEach((line, i) => {
      reveal(c, prog(t, 1.2 + i * 0.25, 0.5), () => {
        fit(c, line, 'text', 600, 54, CW);
        label(c, line, X0, 1130 + i * 92, pal.fg);
      });
    });
    reveal(c, prog(t, 2, 0.5, ease.back), () => {
      bubble(c, X1 - 280, 1470, 280, 140, 56, pal.a2, 'right');
      for (let i = 0; i < 3; i++) {
        const wave = 0.45 + 0.55 * Math.abs(Math.sin(t * 3 - i * 0.7));
        disc(c, X1 - 200 + i * 60, 1540, 16, alpha(pal.a1, t >= FINAL ? 1 : wave));
      }
    }, 30);
  });

  // ---- 3. who writes how much ----------------------------------------------------
  if (S.people.length >= 2) {
    const ppl = S.people;
    const rows = ppl.slice(0, ppl.length > 5 ? 4 : 5).map((p) => ({ name: nameOf(p.idx), share: p.share }));
    if (ppl.length > 5) rows.push({ name: `${T('story.who.others')} (${ppl.length - 4})`, share: ppl.slice(4).reduce((s, p) => s + p.share, 0), rest: true });
    const maxShare = Math.max(...rows.map((r) => r.share));
    add('who', P.yellow, 6, (c, t, pal) => {
      kicker(c, pal, t, T(ppl.length === 2 ? 'story.who.duel' : 'story.who.kicker'));
      reveal(c, prog(t, 0.25, 0.6), () => {
        const lead = T('story.who.lead', { name: rows[0].name });
        setFont(c, 'display', 800, 70);
        let lines = wrap(c, lead, CW, 3);
        let step = 84;
        if (lines.length > 2) {
          // A long name gets a third line rather than an ellipsis.
          setFont(c, 'display', 800, 52);
          lines = wrap(c, lead, CW, 3);
          step = 64;
        }
        lines.forEach((l, i) => label(c, l, X0, 480 + i * step, pal.fg));
      });
      const rowH = Math.min(220, 1060 / rows.length);
      rows.forEach((r, i) => {
        const y = 690 + i * rowH;
        const p = prog(t, 0.6 + i * 0.13, 0.8);
        reveal(c, prog(t, 0.5 + i * 0.13, 0.4), () => {
          setFont(c, 'display', 700, 46);
          label(c, ellipsize(c, r.name, CW - 230), X0, y + 50, pal.fg);
          setFont(c, 'display', 800, 54);
          label(c, L.pct1(r.share * p), X1, y + 52, pal.fg, 'right');
        }, 20);
        box(c, X0, y + 78, CW, 44, 22, alpha(pal.fg, 0.14));
        const w = Math.max(44, (CW * r.share * p) / maxShare);
        box(c, X0, y + 78, w, 44, 22, i === 0 ? pal.a1 : r.rest ? alpha(pal.fg, 0.45) : pal.fg);
      });
    });
  }

  // ---- 4. month by month ---------------------------------------------------------
  {
    const months = S.timeline.months;
    let buckets = months.map((m) => ({ label: L.monthShort(m.mo), n: m.total }));
    let byYear = false;
    if (months.length > 14) {
      byYear = true;
      const years = new Map();
      for (const m of months) years.set(m.y, (years.get(m.y) || 0) + m.total);
      buckets = [...years].slice(-12).map(([y, n]) => ({ label: String(y), n }));
    }
    const busiest = S.records.busiestDay;
    if (buckets.length >= 2 && busiest) {
      const max = Math.max(...buckets.map((b) => b.n));
      const maxIdx = buckets.findIndex((b) => b.n === max);
      add('months', P.teal, 6, (c, t, pal) => {
        kicker(c, pal, t, T(byYear ? 'story.months.kickerYears' : 'story.months.kicker'));
        const n = buckets.length;
        const gap = n > 10 ? 14 : 24;
        // Two or three months would otherwise be slabs half the card wide.
        const bw = Math.min(150, (CW - gap * (n - 1)) / n);
        const bottom = 1110;
        buckets.forEach((b, i) => {
          const x = X0 + i * (bw + gap);
          const h = Math.max(10, (b.n / max) * 540) * prog(t, 0.3 + i * 0.05, 0.7);
          box(c, x, bottom - h, bw, h, Math.min(16, bw / 2), i === maxIdx ? pal.a2 : pal.a1);
          setFont(c, 'text', 600, n > 12 ? 22 : n > 8 ? 26 : 32);
          label(c, b.label, x + bw / 2, bottom + 52, alpha(pal.fg, 0.82), 'center');
          if (i === maxIdx) {
            reveal(c, prog(t, 1, 0.4), () => {
              setFont(c, 'display', 700, 32);
              const cx = Math.min(X1 - 60, Math.max(X0 + 60, x + bw / 2));
              label(c, L.compact(b.n), cx, bottom - h - 20, pal.fg, 'center');
            }, 16);
          }
        });
        reveal(c, prog(t, 1.2, 0.6), () => {
          pill(c, T('story.months.hot'), X0, 1290, pal.a2, pal.bg);
          const when = byYear ? L.date(dayStart(busiest.day)) : L.dayMonth(dayStart(busiest.day));
          fit(c, when, 'display', 800, 112, CW);
          label(c, when, X0, 1500, pal.fg);
          setFont(c, 'text', 600, 52);
          label(c, L.count('message', busiest.count), X0, 1584, pal.a1);
        });
      });
    }
  }

  // ---- 5. the clock --------------------------------------------------------------
  {
    const hours = S.hours;
    const max = Math.max(...hours, 1);
    const from = S.records.primeTime.fromHour;
    const isPrime = (h) => ((h - from + 24) % 24) < 3;
    const peak = S.records.peakHour;
    const type = peak < 5 ? 'typeNight' : peak < 12 ? 'typeMorning' : peak < 18 ? 'typeDay' : 'typeEvening';
    add('clock', P.ink, 6, (c, t, pal) => {
      kicker(c, pal, t, T('story.clock.kicker'));
      const cx = W / 2;
      const cy = 850;
      const r0 = 212;
      c.lineCap = 'round';
      c.lineWidth = 36;
      for (let h = 0; h < 24; h++) {
        const a = -Math.PI / 2 + ((h + 0.5) / 24) * Math.PI * 2;
        const len = (26 + Math.pow(hours[h] / max, 0.7) * 200) * prog(t, 0.3 + h * 0.025, 0.6);
        c.strokeStyle = isPrime(h) ? pal.a1 : pal.a2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        c.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len));
        c.stroke();
      }
      setFont(c, 'text', 600, 32);
      [['00', 0], ['06', 6], ['12', 12], ['18', 18]].forEach(([txt, h]) => {
        const a = -Math.PI / 2 + (h / 24) * Math.PI * 2;
        label(c, txt, cx + Math.cos(a) * 496, cy + Math.sin(a) * 496 + 11, alpha(pal.fg, 0.6), 'center');
      });
      reveal(c, prog(t, 0.5, 0.5), () => {
        setFont(c, 'text', 700, 26);
        spaced(c, 2);
        label(c, T('story.clock.peak').toUpperCase(), cx, cy - 34, alpha(pal.fg, 0.7), 'center');
        spaced(c, 0);
        setFont(c, 'display', 800, 82);
        label(c, L.hour(peak), cx, cy + 56, pal.fg, 'center');
      }, 0);
      reveal(c, prog(t, 1.3, 0.6), () => {
        const head = T('story.clock.' + type);
        fit(c, head, 'display', 800, 84, CW);
        label(c, head, X0, 1490, pal.a1);
        const lines = [T('story.clock.prime', { from: L.hour(from), to: L.hour((from + 3) % 24), pct: L.pct(S.records.primeTime.share) })];
        if (S.records.nightShare >= 0.03) lines.push(T('story.clock.night', { pct: L.pct(S.records.nightShare) }));
        lines.forEach((line, i) => {
          fit(c, line, 'text', 500, 46, CW);
          label(c, line, X0, 1584 + i * 72, pal.fg);
        });
      });
    });
  }

  // ---- 6. streak and silence -----------------------------------------------------
  if (S.records.streak && S.records.streak.days >= 3) {
    const st = S.records.streak;
    const sil = S.records.silence;
    add('streak', P.pink, 6, (c, t, pal) => {
      c.strokeStyle = alpha(pal.a1, 0.4);
      c.lineWidth = 64;
      c.beginPath();
      c.arc(990, 540, 250 * prog(t, 0, 0.9, ease.back), 0, Math.PI * 2);
      c.stroke();
      kicker(c, pal, t, T('story.streak.kicker'));
      reveal(c, prog(t, 0.25, 0.6), () => {
        const shown = Math.round(st.days * prog(t, 0.3, 1.2, ease.expo));
        const size = fit(c, L.num(st.days), 'display', 900, 400, CW * 0.7);
        label(c, L.num(shown), X0 - size * 0.05, 770, pal.fg);
        setFont(c, 'display', 800, 96);
        label(c, L.plural('day', st.days), X0, 890, pal.fg);
      }, 70);
      reveal(c, prog(t, 1, 0.5), () => {
        setFont(c, 'text', 600, 50);
        label(c, T('story.streak.sub'), X0, 972, pal.fg);
        setFont(c, 'text', 500, 40);
        label(c, L.dateRange(dayStart(st.fromDay), dayStart(st.toDay)), X0, 1034, alpha(pal.fg, 0.8));
      });
      const filled = 76 * prog(t, 0.6, 1.5, ease.inOut);
      for (let i = 0; i < 76; i++) disc(c, X0 + 18 + (i % 19) * 48.7, 1130 + Math.floor(i / 19) * 52, 17, i < filled ? pal.a2 : alpha(pal.fg, 0.16));
      reveal(c, prog(t, 1.5, 0.6), () => {
        box(c, X0, 1390, CW, 290, 44, pal.a1);
        setFont(c, 'text', 700, 28);
        spaced(c, 2);
        label(c, T('story.streak.silence').toUpperCase(), X0 + 48, 1458, alpha(pal.fg, 0.7));
        spaced(c, 0);
        if (sil) {
          const v = L.dur(sil.ms / 1000);
          fit(c, v, 'display', 800, 76, CW - 96);
          label(c, v, X0 + 48, 1560, pal.fg);
          setFont(c, 'text', 500, 38);
          label(c, L.dateRange(sil.from, sil.to), X0 + 48, 1626, alpha(pal.fg, 0.8));
        } else {
          setFont(c, 'display', 700, 46);
          wrap(c, T('story.streak.silenceNone'), CW - 96, 2).forEach((l, i) => label(c, l, X0 + 48, 1548 + i * 58, pal.fg));
        }
      });
    });
  }

  // ---- 7. reply speed ------------------------------------------------------------
  {
    const fast = S.people.filter((p) => p.replyCount >= 10 && p.medianReply !== null).sort((a, b) => a.medianReply - b.medianReply).slice(0, 3);
    const starter = S.people.reduce((best, p) => (!best || p.starts > best.starts ? p : best), null);
    if (fast.length >= 2) {
      add('speed', P.lime, 6, (c, t, pal) => {
        // a lightning bolt in the corner
        reveal(c, prog(t, 0.2, 0.6, ease.back), () => {
          c.beginPath();
          [[900, 1440], [790, 1620], [870, 1620], [820, 1770], [990, 1570], [900, 1570], [960, 1440]].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
          c.closePath();
          c.fillStyle = pal.a2;
          c.fill();
        }, 0);
        kicker(c, pal, t, T('story.speed.kicker'));
        fast.forEach((p, i) => {
          const y = 440 + i * 190;
          const pr = prog(t, 0.3 + i * 0.15, 0.6);
          c.save();
          c.globalAlpha = pr;
          c.translate((1 - pr) * 160, 0);
          const first = i === 0;
          box(c, X0, y, CW, 160, 44, first ? pal.a1 : alpha(pal.fg, 0.1));
          disc(c, X0 + 80, y + 80, 44, first ? pal.bg : pal.fg);
          setFont(c, 'display', 800, 42);
          label(c, String(i + 1), X0 + 80, y + 95, first ? pal.a1 : pal.bg, 'center');
          const time = L.dur(p.medianReply);
          setFont(c, 'display', 800, 46);
          const tw = c.measureText(time).width;
          label(c, time, X1 - 44, y + 97, first ? pal.bg : pal.fg, 'right');
          setFont(c, 'display', 700, 46);
          label(c, ellipsize(c, nameOf(p.idx), CW - 150 - tw - 80), X0 + 150, y + 97, first ? pal.bg : pal.fg);
          c.restore();
        });
        const noteY = 440 + fast.length * 190 + 30;
        reveal(c, prog(t, 1, 0.5), () => {
          setFont(c, 'text', 500, 32);
          label(c, T('story.speed.note'), X0, noteY, alpha(pal.fg, 0.7));
        });
        if (starter && starter.starts >= 2) {
          reveal(c, prog(t, 1.3, 0.6), () => {
            pill(c, T('story.speed.starter'), X0, 1180, pal.fg, pal.bg);
            const name = nameOf(starter.idx);
            // A short name is set large; a long one wraps at a readable size instead of shrinking away.
            let lines = [name];
            let step = 0;
            if (fit(c, name, 'display', 800, 110, CW - 240, 58) <= 58) {
              setFont(c, 'display', 800, 58);
              lines = wrap(c, name, CW - 240, 2);
              step = 68;
            }
            const base = 1400 - (lines.length - 1) * step * 0.5;
            lines.forEach((l, i) => label(c, l, X0, base + i * step, pal.fg));
            setFont(c, 'text', 600, 50);
            label(c, L.count('time', starter.starts), X0, base + (lines.length - 1) * step + 78, pal.fg);
          });
        }
      });
    }
  }

  // ---- 8. words ------------------------------------------------------------------
  if (S.words.top.length >= 5) {
    const top = S.words.top.slice(0, 9);
    const colors = ['#2B2BE8', '#FF5A36', '#0F3D3E', '#7B6CFF', '#14142B', '#E0447C', '#0C8F6F', '#9A6A00', '#2B2BE8'];
    const sizes = [200, 150, 130, 112, 98, 88, 80, 72, 66];
    add('words', P.paper, 6, (c, t, pal) => {
      kicker(c, pal, t, T(single ? 'story.words.kicker' : 'story.words.kickerAll'));
      reveal(c, prog(t, 0.2, 0.5), () => {
        setFont(c, 'text', 500, 38);
        label(c, T('story.words.sub'), X0, 420, alpha(pal.fg, 0.65));
      });
      let y = 470;
      top.forEach((wd, i) => {
        const max = sizes[i];
        const rowY = y;
        reveal(c, prog(t, 0.35 + i * 0.12, 0.5), () => {
          setFont(c, 'text', 600, 34);
          const count = L.num(wd.n);
          const cw = c.measureText(count).width;
          label(c, count, X1, rowY + max * 0.8, alpha(pal.fg, 0.55), 'right');
          fit(c, wd.w, 'display', i === 0 ? 900 : 800, max, CW - cw - 36);
          label(c, wd.w, X0 - (i === 0 ? 8 : 0), rowY + max * 0.8, colors[i]);
        }, 36);
        y += max * 1.2;
      });
    });
  }

  // ---- 9. emoji ------------------------------------------------------------------
  if (S.emojis.top.length >= 3) {
    const top = S.emojis.top;
    add('emoji', P.violet, 6, (c, t, pal) => {
      kicker(c, pal, t, T(single ? 'story.emoji.kicker' : 'story.emoji.kickerAll'));
      const pop = prog(t, 0.2, 0.7, ease.back);
      disc(c, W / 2, 790, 320 * pop, pal.a1);
      c.save();
      c.translate(W / 2, 810);
      c.scale(pop, pop);
      setFont(c, 'text', 400, 360);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = pal.a2;
      c.fillText(top[0].e, 0, 0);
      c.restore();
      c.textBaseline = 'alphabetic';
      reveal(c, prog(t, 0.8, 0.5), () => {
        setFont(c, 'display', 800, 72);
        label(c, L.count('time', top[0].n), W / 2, 1240, pal.fg, 'center');
      });
      const rest = top.slice(1, 5);
      rest.forEach((e, i) => {
        const x = W / 2 + (i - (rest.length - 1) / 2) * 226;
        reveal(c, prog(t, 1.1 + i * 0.12, 0.5, ease.back), () => {
          box(c, x - 98, 1330, 196, 250, 40, alpha(pal.fg, 0.14));
          setFont(c, 'text', 400, 110);
          c.textBaseline = 'middle';
          label(c, e.e, x, 1425, pal.fg, 'center');
          c.textBaseline = 'alphabetic';
          setFont(c, 'text', 700, 38);
          label(c, L.compact(e.n), x, 1546, pal.fg, 'center');
        }, 40);
      });
      reveal(c, prog(t, 1.7, 0.5), () => {
        const line = T('story.emoji.total', { count: L.count('emoji', S.emojis.total) });
        fit(c, line, 'text', 500, 42, CW);
        label(c, line, W / 2, 1690, alpha(pal.fg, 0.9), 'center');
      });
    });
  }

  // ---- 10. media -----------------------------------------------------------------
  {
    const k = S.totals.kinds;
    const items = [['voice', k.voice], ['sticker', k.sticker], ['photo', k.photo], ['round', k.round], ['video', k.video], ['gif', k.gif], ['link', S.totals.links], ['file', k.file]]
      .map(([unit, n]) => ({ unit, n: n || 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
    const totalMedia = items.reduce((s, x) => s + x.n, 0);
    if (totalMedia >= 10 && items.length >= 2) {
      let head;
      let sub;
      let skip = null;
      if (S.totals.voiceSec >= 300) {
        head = L.dur(S.totals.voiceSec);
        sub = T('story.media.voice');
      } else if (S.totals.roundSec >= 300) {
        head = L.dur(S.totals.roundSec);
        sub = T('story.media.round');
      } else {
        head = L.num(items[0].n);
        sub = L.plural(items[0].unit, items[0].n);
        skip = items[0].unit;
      }
      const tiles = items.filter((x) => x.unit !== skip).slice(0, 4);
      add('media', P.mint, 6, (c, t, pal) => {
        kicker(c, pal, t, T('story.media.kicker'));
        reveal(c, prog(t, 0.25, 0.6), () => {
          const size = fit(c, head, 'display', 900, 190, CW);
          label(c, head, X0 - size * 0.04, 690, pal.fg);
          setFont(c, 'display', 700, 58);
          label(c, sub, X0, 790, pal.fg);
        }, 70);
        // a voice-message waveform
        for (let i = 0; i < 46; i++) {
          const hgt = (26 + 110 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))) * prog(t, 0.5 + i * 0.015, 0.5);
          box(c, X0 + i * 19.9, 990 - hgt / 2, 10, hgt, 5, alpha(pal.a1, 0.75));
        }
        const tw = (CW - 32) / 2;
        tiles.forEach((it, i) => {
          const x = X0 + (i % 2) * (tw + 32);
          const y = 1130 + Math.floor(i / 2) * 292;
          reveal(c, prog(t, 1 + i * 0.12, 0.5, ease.back), () => {
            box(c, x, y, tw, 260, 44, pal.a1);
            const [num, agree] = fig(it.n);
            fit(c, num, 'display', 800, 88, tw - 80);
            label(c, num, x + 40, y + 132, pal.fg);
            setFont(c, 'text', 600, 40);
            label(c, L.plural(it.unit, agree), x + 40, y + 204, alpha(pal.fg, 0.8));
          }, 40);
        });
      });
    }
  }

  // ---- 11. awards ----------------------------------------------------------------
  {
    const picked = selectAwards(S.awards, 5);
    if (picked.length >= 2) {
      const cardColors = ['#FFD43A', '#FF8FB1', '#C6F35E', '#FF7A59', '#FFFFFF'];
      const inkColor = '#14142B';
      add('awards', P.ink, 7, (c, t, pal) => {
        kicker(c, pal, t, T('story.awards.kicker'));
        picked.forEach((a, i) => {
          const y = 410 + i * 262;
          const pr = prog(t, 0.3 + i * 0.16, 0.6);
          const txt = awardText(L, a);
          c.save();
          c.globalAlpha = pr;
          c.translate((1 - pr) * 220, 0);
          box(c, X0, y, CW, 238, 44, cardColors[i % cardColors.length]);
          disc(c, X0 + 112, y + 119, 78, alpha(inkColor, 0.1));
          setFont(c, 'text', 400, 84);
          c.textBaseline = 'middle';
          label(c, txt.icon, X0 + 112, y + 124, inkColor, 'center');
          c.textBaseline = 'alphabetic';
          const tx = X0 + 222;
          const tw = CW - 222 - 40;
          fit(c, txt.title, 'display', 800, 44, tw);
          label(c, txt.title, tx, y + 84, inkColor);
          setFont(c, 'text', 700, 42);
          label(c, ellipsize(c, nameOf(a.idx), tw), tx, y + 144, inkColor);
          fit(c, txt.text, 'text', 500, 34, tw, 24);
          label(c, ellipsize(c, txt.text, tw), tx, y + 194, alpha(inkColor, 0.78));
          c.restore();
        });
      });
    }
  }

  // ---- 12. summary ---------------------------------------------------------------
  {
    const unit = (name, n) => {
      const [num, agree] = fig(n);
      return [num, L.plural(name, agree)];
    };
    const cells = [unit('message', S.totals.messages), unit('word', S.totals.words), [L.num(S.range.activeDays), T('story.outro.days', { unit: L.plural('day', S.range.activeDays) })]];
    if (S.records.streak) cells.push([L.num(S.records.streak.days), T('story.outro.streak', { unit: L.plural('day', S.records.streak.days) })]);
    if (S.totals.emojis) cells.push(unit('emoji', S.totals.emojis));
    if (S.totals.voiceSec >= 60) cells.push([L.dur(S.totals.voiceSec), T('story.media.voice')]);
    else if (S.totals.media) cells.push([fig(S.totals.media)[0], T('dash.kinds.media').toLowerCase()]);
    const grid = cells.slice(0, 6);
    add('summary', P.blue, 7, (c, t, pal) => {
      kicker(c, pal, t, T('story.outro.kicker'));
      reveal(c, prog(t, 0.2, 0.5), () => {
        fit(c, title, 'display', 700, 56, CW, 40);
        label(c, ellipsize(c, title, CW), X0, 440, pal.fg);
      });
      const cw = CW / 2;
      grid.forEach((cell, i) => {
        const x = X0 + (i % 2) * cw;
        const y = 540 + Math.floor(i / 2) * 236;
        reveal(c, prog(t, 0.4 + i * 0.1, 0.5), () => {
          fit(c, cell[0], 'display', 800, 86, cw - 40);
          label(c, cell[0], x, y + 86, pal.fg);
          setFont(c, 'text', 600, 34);
          label(c, ellipsize(c, cell[1], cw - 40), x, y + 140, alpha(pal.fg, 0.82));
        });
      });
      reveal(c, prog(t, 1.2, 0.6, ease.back), () => {
        const ink = '#14142B';
        // Without an address to print, the card is shorter and sits lower.
        const top = site ? 1320 : 1400;
        box(c, X0, top, CW, 1720 - top, 52, pal.a1);
        burst(c, X1 - 90, top + 10, 92, 70, 12, pal.a2, t >= FINAL ? 0.2 : t * 0.25);
        setFont(c, 'display', 800, 50);
        const lines = wrap(c, T('story.outro.cta'), CW - 220, 3);
        lines.forEach((l, i) => label(c, l, X0 + 48, top + 92 + i * 62, ink));
        const y = top + 92 + lines.length * 62 + 22;
        if (site) {
          fit(c, site, 'display', 700, 40, CW - 96);
          label(c, site, X0 + 48, y, '#2B2BE8');
        }
        setFont(c, 'text', 500, 30);
        wrap(c, T('story.outro.free'), CW - 96, 2).forEach((l, i) => label(c, l, X0 + 48, y + (site ? 62 : 6) + i * 40, alpha(ink, 0.75)));
      }, 50);
    });
  }

  // What each card is about, for screen readers: the picture itself is a canvas.
  const names = {
    cover: tag, messages: T('story.messages.kicker'), who: T('story.who.kicker'), months: T('story.months.kicker'), clock: T('story.clock.kicker'),
    streak: T('story.streak.kicker'), speed: T('story.speed.kicker'), words: T('story.words.kicker'), emoji: T('story.emoji.kicker'),
    media: T('story.media.kicker'), awards: T('story.awards.kicker'), summary: T('story.outro.kicker'),
  };
  for (const s of slides) s.label = names[s.id] || '';
  return slides;
}

/** Paint one slide onto a canvas of any size. */
export function renderSlide(canvas, slide, t) {
  const c = canvas.getContext('2d');
  const k = canvas.width / W;
  c.setTransform(k, 0, 0, k, 0, 0);
  slide.draw(c, t);
}
