// The first screen: what this is, where to drop the file, and a live example.

import { h, fill, icon, ICONS, logoSvg } from './dom.js';
import { renderSlide, FINAL } from '../story/slides.js';
import { STANDALONE, REPO, reducedMotion } from './platform.js';

/** Logo, language switch and (when configured) a link to the source. */
export function topBar(app, onHome) {
  const L = app.L;
  return h(
    'header.top.wrap',
    h('button.logo', { type: 'button', onclick: onHome || (() => window.scrollTo({ top: 0 })) }, logoSvg(), L.dict.brand),
    h(
      'div.top-actions',
      REPO ? h('a.btn.btn-ghost.btn-sm.top-source', { href: REPO, target: '_blank', rel: 'noopener' }, L.t('common.source')) : null,
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => app.setLang(app.lang === 'ru' ? 'en' : 'ru'), 'aria-label': L.t('common.lang'), title: L.t('common.lang') }, L.t('common.langCode'))
    )
  );
}

const STRIPES = ['#2b2be8', '#ff5a36', '#12c29b', '#ffd43a'];

// Folders that hold media in an export: never worth walking into.
const SKIP_DIRS = /^(photos|video_files|voice_messages|round_video_messages|stickers|files|images|css|js|profile_pictures|stories|__MACOSX)$/i;
const CHAT_FILE = /^(result\.json|messages\d*\.html|message_\d+\.json|[^/]*\.txt|[^/]*\.zip)$/i;

/**
 * Files from a drop. People drag the whole export folder ("ChatExport_2026-11-29"),
 * so folders are walked for the chat files inside. The entries must be taken
 * synchronously, while the drop event is still alive; reading them can wait.
 */
export function dropReader(dataTransfer) {
  const plain = [...(dataTransfer.files || [])];
  const entries = [...(dataTransfer.items || [])].map((it) => (it.kind === 'file' && typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null));
  if (!entries.some((e) => e && e.isDirectory)) return () => Promise.resolve(plain);
  return async () => {
    const out = [];
    const walk = async (entry, depth) => {
      if (out.length >= 500) return;
      if (entry.isFile) {
        if (CHAT_FILE.test(entry.name)) out.push(await new Promise((resolve, reject) => entry.file(resolve, reject)));
        return;
      }
      if (!entry.isDirectory || depth > 5 || SKIP_DIRS.test(entry.name)) return;
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const child of batch) await walk(child, depth + 1);
      }
    };
    for (const entry of entries) if (entry) await walk(entry, 0).catch(() => {});
    return out.length ? out : plain;
  };
}

export function renderLanding(app) {
  const L = app.L;
  const T = L.t;
  const disposers = [];

  // ---- drop zone ---------------------------------------------------------------
  const input = h('input.sr-only', { type: 'file', id: 'chat-file', multiple: true });
  input.addEventListener('change', () => {
    if (input.files && input.files.length) app.loadFiles([...input.files]);
    input.value = '';
  });
  const dropTitle = h('div.drop-title', T('landing.dropTitle'));
  const drop = h(
    'div.drop',
    dropTitle,
    h('div.drop-actions', input, h('label.btn.btn-hot', { for: 'chat-file' }, icon(ICONS.upload), T('landing.dropButton')), h('button.btn', { type: 'button', onclick: () => app.openDemo() }, T('landing.dropDemo'))),
    h('div.drop-formats', T('landing.dropFormats')),
    h('button.link-btn.drop-how', { type: 'button', onclick: () => howSection.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }) }, T('landing.howLink'))
  );

  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  const over = (on) => {
    // The prompt is shorter than the title: in a narrow window it would take one line
    // instead of two and pull the zone out from under the file being dragged.
    dropTitle.style.minHeight = on ? dropTitle.offsetHeight + 'px' : '';
    drop.classList.toggle('is-over', on);
    dropTitle.textContent = T(on ? 'landing.dropActive' : 'landing.dropTitle');
  };
  const onEnter = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    over(true);
  };
  const onOver = (e) => hasFiles(e) && e.preventDefault();
  const onLeave = (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) over(false);
  };
  const onDrop = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    over(false);
    dropReader(e.dataTransfer)().then((files) => files.length && app.loadFiles(files));
  };
  // Ctrl+V with a copied file works too.
  const onPaste = (e) => {
    const files = e.clipboardData ? [...e.clipboardData.files] : [];
    if (files.length) {
      e.preventDefault();
      app.loadFiles(files);
    }
  };
  window.addEventListener('paste', onPaste);
  disposers.push(() => window.removeEventListener('paste', onPaste));
  for (const [type, fn] of [['dragenter', onEnter], ['dragover', onOver], ['dragleave', onLeave], ['drop', onDrop]]) {
    window.addEventListener(type, fn);
    disposers.push(() => window.removeEventListener(type, fn));
  }

  const errors = app.errors && app.errors.length
    ? h(
        'div.alert',
        { role: 'alert' },
        h('strong', T('errors.title')),
        h('ul', app.errors.map((e) => {
          const key = 'errors.' + e.code;
          const msg = T(key) === key ? T('errors.unknown') : T(key);
          return h('li', e.name ? h('b', e.name + ': ') : null, msg);
        }))
      )
    : null;

  // ---- live preview --------------------------------------------------------------
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const caption = h('p.caption');
  const phone = h('button.phone', { type: 'button', 'aria-label': T('landing.previewOpen'), title: T('landing.previewOpen'), onclick: () => app.openDemoStory() }, canvas);
  let slides = [];
  let idx = 0;
  let t = 0;
  let last = 0;
  let raf = 0;
  let visible = true;
  const still = reducedMotion();
  const PER = 3.4;

  const size = () => {
    const w = phone.clientWidth || 300;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(w * dpr);
    const ch = Math.round((cw * 16) / 9);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  };
  const tick = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (visible && slides.length) {
      t += dt;
      if (t > PER) {
        t = 0;
        idx = (idx + 1) % slides.length;
      }
      renderSlide(canvas, slides[idx], t);
    }
    raf = requestAnimationFrame(tick);
  };
  const setDemo = (demo) => {
    if (!demo) return;
    slides = demo.slides;
    caption.textContent = T('landing.previewCaption', { title: demo.title });
    size();
    cancelAnimationFrame(raf);
    // Paint something at once: the loop only runs while the preview is on screen.
    renderSlide(canvas, slides[0], FINAL);
    if (!still) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
  };
  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver((entries) => (visible = entries[0].isIntersecting));
    io.observe(phone);
    disposers.push(() => io.disconnect());
  }
  const onResize = () => {
    size();
    if (still && slides.length) renderSlide(canvas, slides[0], FINAL);
  };
  window.addEventListener('resize', onResize);
  disposers.push(() => window.removeEventListener('resize', onResize), () => cancelAnimationFrame(raf));

  // ---- sections ------------------------------------------------------------------
  const hero = h(
    'section.hero.wrap',
    h(
      'div.hero-copy',
      h('p.eyebrow', T('landing.eyebrow')),
      h('h1', T('landing.h1')),
      h('p.lead', T('landing.lead')),
      errors,
      drop
    ),
    h('div.hero-preview', phone, caption),
    h('ul.trust', L.dict.landing.trust.map((x) => h('li', h('strong', icon(ICONS.check), x.t), x.d)))
  );

  const inside = h(
    'section.section.wrap',
    h('div.section-head', h('h2', T('landing.insideTitle'))),
    h('ul.inside', L.dict.landing.inside.map((x, i) => h('li', h('i', { style: { background: STRIPES[i % STRIPES.length] } }), h('h3', x.t), h('p', x.d))))
  );

  const tabsDef = [['telegram', 'Telegram'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram']];
  let tab = 'telegram';
  const stepsBox = h('div', { id: 'how-panel' });
  const tabButtons = tabsDef.map(([key, name]) =>
    h('button.tab', { type: 'button', 'aria-controls': 'how-panel', onclick: () => showTab(key) }, name)
  );
  function showTab(key) {
    tab = key;
    tabButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(tabsDef[i][0] === tab)));
    fill(stepsBox, h('ol.steps', L.dict.how[key].map((s) => h('li', h('span', s)))), key === 'telegram' ? h('p.note', T('how.telegramNote')) : null);
  }
  showTab(tab);
  const howSection = h('section.section.wrap', { id: 'how' }, h('div.section-head', h('h2', T('how.title'))), h('div.tabs', { role: 'group', 'aria-label': T('how.title') }, tabButtons), stepsBox);

  const faqItems = L.dict.faq.items.map((x, i) => h('details', i === 0 ? { open: true } : null, h('summary', x.q), h('p', x.a + (i === 0 && STANDALONE ? ' ' + T('faq.standalone') : ''))));
  const faq = h('section.section.wrap', h('div.section-head', h('h2', T('faq.title'))), h('div.faq', faqItems));

  const foot = h('footer.foot.wrap', h('p', T('footer.disclaimer')), h('p', T('footer.privacy'), REPO ? [' ', h('a', { href: REPO, target: '_blank', rel: 'noopener' }, T('common.source'))] : null));

  const node = h('div', topBar(app), h('main', hero, inside, howSection, faq), foot);
  if (app.demo) setDemo(app.demo);

  return {
    node,
    setDemo,
    dispose() {
      disposers.forEach((fn) => fn());
    },
  };
}
