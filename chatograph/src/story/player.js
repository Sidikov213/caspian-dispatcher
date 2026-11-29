// The story player: a full-screen dialog that flips through the cards the way
// phone stories do — tap the edges, hold to pause — and saves them as files.

import { h, icon, ICONS } from '../ui/dom.js';
import { saveBlob, shareBlob, canShareFiles, reducedMotion } from '../ui/platform.js';
import { renderSlide, FINAL } from './slides.js';
import { slidePng, slidesZip, slideFileName, recordVideo, videoSupport } from './export.js';

/**
 * @param {{
 *   L: any,
 *   getSlides: () => Array<{id: string, dur: number, draw: Function}>,
 *   anon: boolean,
 *   onAnon: (value: boolean) => void,
 *   onClose: () => void,
 *   fileStem?: string,
 * }} opts
 */
export function openPlayer(opts) {
  const { L } = opts;
  const T = L.t;
  let slides = opts.getSlides();
  if (!slides.length) return null;

  const still = reducedMotion();
  const opener = document.activeElement;
  let index = 0;
  let t = 0;
  let playing = !still;
  let last = performance.now();
  let raf = 0;
  let closed = false;
  let busy = false;
  let recording = null;
  let toastTimer = 0;
  let prerenderTimer = 0;
  const pngCache = new Map();

  // ---- DOM ---------------------------------------------------------------------
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const progress = h('div.player-progress');
  const live = h('div.sr-only', { 'aria-live': 'polite' });
  // Pointer-only: the bar below has real Back / Next buttons, and the arrow keys work everywhere.
  const tapPrev = h('button.player-tap.prev', { type: 'button', tabindex: '-1', 'aria-hidden': 'true' });
  const tapNext = h('button.player-tap.next', { type: 'button', tabindex: '-1', 'aria-hidden': 'true' });
  const frame = h('div.player-frame', canvas, progress, tapPrev, tapNext);
  const toast = h('div.player-toast', { role: 'status', hidden: true });
  const closeBtn = h('button.pbtn.icon.player-close', { type: 'button', 'aria-label': T('common.close'), title: T('common.close') }, icon(ICONS.close));
  const stage = h('div.player-stage', frame, closeBtn);

  const btn = (cls, label, ico, onclick, long = true) =>
    h('button.pbtn' + cls, { type: 'button', onclick, title: label, 'aria-label': label }, icon(ico), long ? h('span.long', label) : null);
  const prevBtn = btn('.icon', T('player.prev'), ICONS.prev, () => go(index - 1), false);
  const playBtn = h('button.pbtn.icon', { type: 'button', onclick: () => setPlaying(!playing) });
  const nextBtn = btn('.icon', T('player.next'), ICONS.next, () => go(index + 1), false);
  const saveBtn = btn('.primary', T('player.save'), ICONS.download, () => act(savePng));
  const shareBtn = canShareFiles() ? btn('', T('player.share'), ICONS.share, () => act(sharePng)) : null;
  const zipBtn = btn('', T('player.saveAll'), ICONS.stack, () => act(saveZip));
  const videoBtn = videoSupport() ? btn('', T('player.video'), ICONS.video, () => act(saveVideo)) : null;
  const anonBox = h('input', { type: 'checkbox', id: 'player-anon', checked: Boolean(opts.anon) });
  anonBox.addEventListener('change', () => {
    opts.onAnon(anonBox.checked);
    rebuild();
  });
  const anon = h('label.ptoggle', { for: 'player-anon' }, anonBox, T('player.anonymize'));
  const bar = h('div.player-bar', prevBtn, playBtn, nextBtn, saveBtn, shareBtn, zipBtn, videoBtn, anon);
  const root = h('div.player', { role: 'dialog', 'aria-modal': 'true', 'aria-label': T('dash.watch'), tabindex: '-1' }, stage, bar, toast, live);

  function buildProgress() {
    progress.replaceChildren(...slides.map(() => h('i', h('b'))));
  }

  function updatePlayBtn() {
    const label = T(playing ? 'player.pause' : 'player.play');
    playBtn.replaceChildren(icon(playing ? ICONS.pause : ICONS.play));
    playBtn.title = label;
    playBtn.setAttribute('aria-label', label);
    playBtn.hidden = still;
  }

  function layout() {
    const sw = stage.clientWidth - 20;
    const sh = stage.clientHeight - 10;
    if (sw <= 0 || sh <= 0) return;
    const w = Math.floor(Math.min(sw, (sh * 9) / 16));
    frame.style.width = w + 'px';
    frame.style.height = Math.floor((w * 16) / 9) + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cw = Math.min(1080, Math.round(w * dpr));
    const ch = Math.round((cw * 16) / 9);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  // ---- playback ----------------------------------------------------------------
  function announce() {
    const label = slides[index].label;
    live.textContent = T('player.slideOf', { i: index + 1, n: slides.length }) + (label ? ': ' + label : '');
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === slides.length - 1;
    clearTimeout(prerenderTimer);
    // Have the PNG ready before anyone taps "Share": the share sheet needs a fresh user gesture.
    prerenderTimer = setTimeout(() => png(index).catch(() => {}), 900);
  }

  function go(i) {
    const next = Math.max(0, Math.min(slides.length - 1, i));
    if (next === index && i >= slides.length) return;
    index = next;
    t = 0;
    if (!still) playing = true;
    updatePlayBtn();
    announce();
  }

  function setPlaying(value) {
    playing = value && !still;
    if (playing && t >= slides[index].dur) t = 0;
    updatePlayBtn();
  }

  function tick(now) {
    if (closed) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!recording) {
      if (playing) t += dt;
      const slide = slides[index];
      renderSlide(canvas, slide, still ? FINAL : t);
      const bars = progress.children;
      for (let i = 0; i < bars.length; i++) {
        const p = i < index ? 1 : i > index ? 0 : still ? 1 : Math.min(1, t / slide.dur);
        bars[i].firstChild.style.width = p * 100 + '%';
      }
      if (playing && t >= slide.dur) {
        if (index < slides.length - 1) go(index + 1);
        else setPlaying(false);
      }
    }
    raf = requestAnimationFrame(tick);
  }

  function rebuild() {
    slides = opts.getSlides();
    pngCache.clear();
    index = Math.min(index, slides.length - 1);
    buildProgress();
    announce();
  }

  // ---- saving ------------------------------------------------------------------
  function say(text, ms = 3200) {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => (toast.hidden = true), ms);
  }
  const report = (result) => say(T(result === 'saved' ? 'common.saved' : result === 'declined' ? 'player.declined' : 'player.failed'));

  function png(i) {
    if (!pngCache.has(i)) pngCache.set(i, slidePng(slides[i]));
    return pngCache.get(i);
  }

  async function act(fn) {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch {
      say(T('player.failed'));
    } finally {
      busy = false;
    }
  }

  async function savePng() {
    report(await saveBlob(slideFileName(index, slides[index]), await png(index)));
  }

  async function sharePng() {
    const result = await shareBlob(slideFileName(index, slides[index]), await png(index), '');
    if (result !== 'declined') report(result);
  }

  async function saveZip() {
    say(T('player.preparing'), 0);
    const blob = await slidesZip(slides);
    report(await saveBlob(`${opts.fileStem || 'chatograph'}.zip`, blob));
  }

  async function saveVideo() {
    const wasPlaying = playing;
    setPlaying(false);
    const abort = new AbortController();
    const meter = h('i');
    const text = h('div');
    const overlay = h('div.player-rec', text, h('div.meter', meter), h('button.pbtn', { type: 'button', onclick: () => abort.abort() }, T('player.cancel')));
    const show = (p) => {
      text.textContent = T('player.recording', { pct: L.pct(p) });
      meter.style.width = p * 100 + '%';
    };
    show(0);
    frame.append(overlay);
    recording = abort;
    try {
      const { blob, ext } = await recordVideo(slides, { onProgress: show, signal: abort.signal });
      report(await saveBlob(`${opts.fileStem || 'chatograph'}.${ext}`, blob));
    } catch (err) {
      if (!err || err.message !== 'aborted') say(T(err && err.message === 'no_video' ? 'player.noVideo' : 'player.failed'));
    } finally {
      recording = null;
      overlay.remove();
      setPlaying(wasPlaying);
    }
  }

  // ---- input -------------------------------------------------------------------
  // Hold to pause, like phone stories: playback stops while a finger is down and
  // resumes on release. A short press is a tap and flips the card instead.
  let downAt = 0;
  let held = false;
  let wasPlaying = false;
  const press = (e) => {
    if (e.button) return;
    downAt = performance.now();
    held = false;
    wasPlaying = playing;
    playing = false;
  };
  const release = () => {
    if (!downAt) return;
    held = performance.now() - downAt > 320;
    downAt = 0;
    if (wasPlaying && !still) playing = true;
  };
  for (const [el, dir] of [[tapPrev, -1], [tapNext, 1]]) {
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
    el.addEventListener('click', () => {
      if (held) {
        held = false;
        return;
      }
      if (dir > 0 && index === slides.length - 1) {
        t = slides[index].dur;
        setPlaying(false);
        return;
      }
      go(index + dir);
    });
  }

  const onKey = (e) => {
    if (recording) return;
    const onControl = e.target instanceof Element && e.target.closest('button, input, label');
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') go(index + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') go(index - 1);
    else if ((e.key === ' ' || e.key === 'k') && !onControl) setPlaying(!playing);
    else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const items = [...root.querySelectorAll('button:not([disabled]):not([hidden]), input')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        lastEl.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        first.focus();
        e.preventDefault();
      }
      return;
    } else return;
    e.preventDefault();
  };
  const onVisibility = () => {
    if (document.hidden && !recording) setPlaying(false);
  };
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;

  function close() {
    if (closed) return;
    closed = true;
    if (recording) recording.abort();
    cancelAnimationFrame(raf);
    clearTimeout(toastTimer);
    clearTimeout(prerenderTimer);
    if (resize) resize.disconnect();
    window.removeEventListener('resize', layout);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('visibilitychange', onVisibility);
    document.documentElement.style.overflow = '';
    root.remove();
    if (opener && typeof opener.focus === 'function') opener.focus();
    opts.onClose();
  }
  closeBtn.addEventListener('click', close);

  // ---- go ----------------------------------------------------------------------
  document.body.append(root);
  document.documentElement.style.overflow = 'hidden';
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', layout);
  if (resize) resize.observe(stage);
  buildProgress();
  updatePlayBtn();
  layout();
  announce();
  root.focus({ preventScroll: true });
  raf = requestAnimationFrame(tick);

  return { close, rebuild };
}
