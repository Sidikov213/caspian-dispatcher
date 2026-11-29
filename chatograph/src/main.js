// Chatograph — app shell: state, screens, routing.

import { makeI18n, detectLang } from './i18n/index.js';
import { loadInputs } from './core/load.js';
import { analyze, defaultRange, yearCounts } from './core/analyze.js';
import { demoChat } from './core/demo.js';
import { searchWord } from './core/search.js';
import { peopleCsv, statsJson } from './core/export.js';
import { localEpoch } from './core/time.js';
import { buildSlides } from './story/slides.js';
import { clearTextCache } from './story/draw.js';
import { openPlayer } from './story/player.js';
import { h, nextFrame } from './ui/dom.js';
import { renderLanding, topBar, dropReader } from './ui/landing.js';
import { renderDashboard } from './ui/dashboard.js';
import { siteLabel, saveBlob, store, STANDALONE } from './ui/platform.js';

const root = document.getElementById('app');
const site = siteLabel();

const state = {
  lang: 'en',
  L: null,
  screen: 'landing', // landing | loading | picker | dashboard
  loadingText: '',
  errors: [],
  chats: [],
  chat: null,
  isDemo: false,
  years: [],
  range: { year: null, from: -Infinity, to: Infinity },
  stats: null,
  anon: false,
  demo: null, // {chat, stats, slides, title} for the landing preview
};

let view = null; // {node, dispose, setDemo?}
let player = null;
let playerKind = '';

// ---- names -------------------------------------------------------------------

function namer(chat, stats, anon) {
  if (!anon) return (idx) => chat.participants[idx].name;
  const order = new Map(stats.people.map((p, i) => [p.idx, i + 1]));
  return (idx) => state.L.t('common.anon', { n: order.get(idx) || idx + 1 });
}
const titleOf = (chat, anon) => (anon ? state.L.t('common.anonTitle') : chat.title);

function slidesFor(chat, stats, anon) {
  return buildSlides(stats, { L: state.L, nameOf: namer(chat, stats, anon), title: titleOf(chat, anon), site });
}

// ---- demo --------------------------------------------------------------------

function buildDemo() {
  const chat = demoChat(state.lang);
  const stats = analyze(chat, defaultRange(chat));
  state.demo = { chat, stats, title: chat.title, slides: slidesFor(chat, stats, false) };
  return state.demo;
}

// ---- rendering ---------------------------------------------------------------

function app() {
  const { L, chat, stats } = state;
  return {
    L,
    lang: state.lang,
    setLang,
    errors: state.errors,
    demo: state.demo,
    loadFiles,
    openDemo,
    openDemoStory: () => setHash('demo'),
    // dashboard
    chat,
    stats,
    range: state.range,
    years: state.years,
    anon: state.anon,
    isDemo: state.isDemo,
    title: chat ? titleOf(chat, state.anon) : '',
    nameOf: chat && stats ? namer(chat, stats, state.anon) : null,
    setRange,
    setAnon,
    openStory: () => setHash('story'),
    reset,
    search: (q) => searchWord(chat, q, state.range),
    exportCsv: () => saveBlob('chatograph.csv', new Blob([peopleCsv(stats, namer(chat, stats, state.anon))], { type: 'text/csv' })),
    exportJson: () => saveBlob('chatograph.json', new Blob([statsJson(stats, state.anon ? namer(chat, stats, true) : null)], { type: 'application/json' })),
  };
}

function render() {
  const scroll = state.screen === 'dashboard' && view && view.kind === 'dashboard' ? window.scrollY : 0;
  if (view && view.dispose) view.dispose();
  const a = app();
  const L = state.L;
  if (state.screen === 'dashboard' && state.stats) {
    view = renderDashboard(a);
    view.kind = 'dashboard';
  } else if (state.screen === 'loading') {
    view = { node: h('div', topBar(a, reset), h('main.wrap.center', { role: 'status' }, h('div.spinner'), h('p', state.loadingText))) };
  } else if (state.screen === 'picker') {
    view = {
      node: h(
        'div',
        topBar(a, reset),
        h(
          'main.wrap.center',
          h('h1.h2', L.t('picker.title')),
          h('p.sub', L.t('picker.sub')),
          h('div.picker', state.chats.slice(0, 200).map((c) => h('button', { type: 'button', onclick: () => openChat(c, false) }, h('b', c.title), h('span', `${L.t('chatType.' + c.type)} · ${L.count('message', c.messages.length)}`)))),
          h('button.btn', { type: 'button', onclick: reset }, L.t('errors.retry'))
        )
      ),
    };
  } else {
    view = renderLanding(a);
    view.kind = 'landing';
  }
  root.replaceChildren(view.node);
  window.scrollTo(0, scroll);
}

// ---- actions -----------------------------------------------------------------

function setLang(lang) {
  state.lang = lang;
  state.L = makeI18n(lang);
  store.set('chatograph.lang', lang);
  document.documentElement.lang = lang;
  if (STANDALONE) document.title = state.L.dict.pageTitle;
  clearTextCache();
  if (state.isDemo && state.chat) {
    // The demo chat is written in the interface language.
    const range = state.range;
    state.chat = demoChat(lang);
    state.stats = analyze(state.chat, range);
  }
  buildDemo();
  render();
  if (player) player.rebuild();
}

async function loading(text) {
  state.screen = 'loading';
  state.loadingText = text;
  render();
  await nextFrame();
}

async function loadFiles(files) {
  state.errors = [];
  await loading(state.L.t('loading.reading'));
  let result;
  try {
    result = await loadInputs(files.map((f) => ({ name: f.name, blob: f })));
  } catch (err) {
    result = { chats: [], errors: [{ name: files[0] ? files[0].name : '', code: 'unknown', detail: String(err && err.message) }] };
  }
  if (!result.chats.length) {
    state.errors = result.errors;
    state.screen = 'landing';
    setHash('');
    render();
    return;
  }
  if (result.chats.length > 1) {
    state.chats = result.chats;
    state.screen = 'picker';
    render();
    return;
  }
  await openChat(result.chats[0], false);
}

async function openChat(chat, isDemo) {
  if (!isDemo && chat.messages.length > 40000) await loading(state.L.t('loading.counting'));
  state.chat = chat;
  state.isDemo = isDemo;
  state.anon = false;
  state.years = yearCounts(chat);
  state.range = defaultRange(chat);
  state.stats = analyze(chat, state.range);
  state.screen = 'dashboard';
  if (currentHash() === 'chat') render();
  else setHash('chat');
  window.scrollTo(0, 0);
}

function openDemo() {
  return openChat(demoChat(state.lang), true);
}

async function setRange(year) {
  state.range = year === null ? { year: null, from: -Infinity, to: Infinity } : { year, from: localEpoch(year, 1, 1), to: localEpoch(year + 1, 1, 1) - 1 };
  if (state.chat.messages.length > 40000) await loading(state.L.t('loading.counting'));
  state.stats = analyze(state.chat, state.range);
  state.screen = 'dashboard';
  render();
}

function setAnon(value) {
  state.anon = value;
  render();
}

function reset() {
  state.chat = null;
  state.stats = null;
  state.chats = [];
  state.errors = [];
  state.isDemo = false;
  state.anon = false;
  state.screen = 'landing';
  if (currentHash()) setHash('');
  else render();
  window.scrollTo(0, 0);
}

// ---- routing: #chat is the dashboard, #story and #demo open the player --------

const currentHash = () => window.location.hash.replace(/^#/, '');

function setHash(name) {
  if (currentHash() === name) route();
  else window.location.hash = name;
}

/**
 * The viewer closed the player with its own button: step out of #story so that
 * Back does not reopen it. On our own page that is a plain history step; inside
 * a host frame we replace the entry instead of traversing history we do not own.
 */
function leavePlayer(to) {
  if (STANDALONE && window.history.length > 1) window.history.back();
  else window.location.replace('#' + to);
}

function closePlayer() {
  if (!player) return;
  const p = player;
  player = null;
  p.close();
}

function route() {
  const hash = currentHash();
  const hasChat = Boolean(state.chat && state.stats);

  if (hash === 'story' && hasChat && state.stats.totals.messages) {
    if (state.screen !== 'dashboard') {
      state.screen = 'dashboard';
      render();
    }
    if (!player || playerKind !== 'story') {
      closePlayer();
      playerKind = 'story';
      player = openPlayer({
        L: state.L,
        getSlides: () => slidesFor(state.chat, state.stats, state.anon),
        anon: state.anon,
        onAnon: (v) => {
          state.anon = v;
          render();
        },
        onClose: () => {
          player = null;
          if (currentHash() === 'story') leavePlayer('chat');
        },
        fileStem: 'chatograph' + (state.range.year ? '-' + state.range.year : ''),
      });
    }
    return;
  }

  if (hash === 'demo' && state.demo) {
    if (state.screen !== 'landing' && !hasChat) {
      state.screen = 'landing';
      render();
    }
    if (!player || playerKind !== 'demo') {
      closePlayer();
      playerKind = 'demo';
      let anon = false;
      player = openPlayer({
        L: state.L,
        getSlides: () => slidesFor(state.demo.chat, state.demo.stats, anon),
        anon,
        onAnon: (v) => (anon = v),
        onClose: () => {
          player = null;
          if (currentHash() === 'demo') leavePlayer(hasChat ? 'chat' : '');
        },
      });
    }
    return;
  }

  closePlayer();
  if (hash === 'chat' && hasChat) {
    state.screen = 'dashboard';
    render();
    return;
  }
  // A link to #chat or #story without a loaded chat lands on the start page.
  if (hash && hash !== 'how') {
    window.location.hash = '';
    return;
  }
  if (state.screen === 'dashboard' || (state.screen !== 'loading' && state.screen !== 'picker')) {
    state.screen = 'landing';
    render();
  }
}

// ---- boot --------------------------------------------------------------------

function boot() {
  const saved = store.get('chatograph.lang');
  state.lang = saved === 'ru' || saved === 'en' ? saved : detectLang(navigator.languages || [navigator.language]);
  state.L = makeI18n(state.lang);
  document.documentElement.lang = state.lang;
  if (STANDALONE) document.title = state.L.dict.pageTitle;
  render();
  window.addEventListener('hashchange', route);

  // The start page has its own drop zone; everywhere else a dropped file must not
  // make the browser navigate to it, and opens as the next chat instead.
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (state.screen === 'landing' || state.screen === 'loading' || player) return;
    dropReader(e.dataTransfer)().then((files) => files.length && loadFiles(files));
  });

  // The preview needs the fonts, the demo chat and its statistics: all after first paint.
  const fonts = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('900 100px Unbounded', 'AaЯя0'), document.fonts.load('600 40px Onest', 'AaЯя0')]).catch(() => {}) : Promise.resolve();
  const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
  Promise.race([fonts, timeout]).then(() => {
    clearTextCache();
    buildDemo();
    if (view && view.setDemo) view.setDemo(state.demo);
    if (currentHash()) route();
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(clearTextCache).catch(() => {});
}

boot();
