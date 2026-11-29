// End-to-end smoke test: drives the built page in headless Chromium.
//
//   node build.mjs && node e2e/smoke.mjs            everything except video
//   node e2e/smoke.mjs --video                      also records the story (≈ 1 min)
//
// Needs Playwright (`npm i -D playwright && npx playwright install chromium`,
// or a global install). Exits non-zero on the first failed check.

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { demoChat } from '../src/core/demo.js';
import { analyze, defaultRange } from '../src/core/analyze.js';
import { readZip } from '../src/core/zip.js';
import { toTelegramJson, toWhatsAppTxt, toTelegramHtmlPages, deflatedZip } from '../tools/fixtures.mjs';
import { serve } from '../tools/serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const tmp = path.join(os.tmpdir(), 'chatograph-e2e-' + process.pid);
await mkdir(tmp, { recursive: true });
const withVideo = process.argv.includes('--video');

let passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (err) {
    console.error('FAIL  ' + name + '\n' + (err && err.stack ? err.stack : err));
    process.exitCode = 1;
    throw err;
  }
};

// ---- fixtures ----------------------------------------------------------------
const demoRu = demoChat('ru');
const demoEn = demoChat('en');
const statsRu = analyze(demoRu, defaultRange(demoRu));
const ruNum = (n) => new Intl.NumberFormat('ru-RU').format(n);
const enNum = (n) => new Intl.NumberFormat('en-US').format(n);
const files = {
  telegram: path.join(tmp, 'result.json'),
  whatsappZip: path.join(tmp, 'WhatsApp Chat - Pizza & Deadlines.zip'),
  whatsappTxt: path.join(tmp, 'Чат WhatsApp с Шашлыки и дедлайны.txt'),
  full: path.join(tmp, 'full-export.json'),
  junk: path.join(tmp, 'notes.txt'),
};
await writeFile(files.telegram, JSON.stringify(toTelegramJson(demoRu)));
await writeFile(files.whatsappZip, await deflatedZip([{ name: '_chat.txt', data: toWhatsAppTxt(demoEn, 'ios-us') }]));
await writeFile(files.whatsappTxt, toWhatsAppTxt(demoRu, 'android-ru'));
const small = { name: 'Катя', type: 'personal_chat', id: 7, messages: toTelegramJson(demoRu).messages.slice(0, 400) };
await writeFile(files.full, JSON.stringify({ about: 'x', chats: { list: [toTelegramJson(demoRu), small] } }));
await writeFile(files.junk, 'shopping list\nmilk\neggs\n');

// ---- helpers -----------------------------------------------------------------
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const server = await serve(dist, 0);
const http = `http://127.0.0.1:${server.address().port}/`;
const fileUrl = pathToFileURL(path.join(dist, 'index.html')).href;

async function open(url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU', acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  const problems = [];
  const requests = [];
  page.on('console', (m) => (m.type() === 'error' || /refused|violat/i.test(m.text())) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('request', (r) => !/^(file|data|blob):/.test(r.url()) && requests.push(r.url()));
  await page.goto(url);
  await page.waitForSelector('.hero h1');
  return { ctx, page, problems, requests };
}
const noOverflow = async (page, label) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 0, `${label}: page scrolls sideways by ${over}px`);
};
const download = async (page, action) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), action()]);
  const file = path.join(tmp, 'dl-' + Date.now() + '-' + dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), data: await readFile(file) };
};
const pngSize = (buf) => ({ sig: buf.subarray(1, 4).toString('latin1'), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
// Hand files over as bytes, not paths: a path with non-ASCII letters is unreadable for Chromium under a POSIX locale.
const upload = async (page, file) => page.locator('#chat-file').setInputFiles({ name: path.basename(file), mimeType: 'application/octet-stream', buffer: await readFile(file) });

// ---- 1. standalone file, offline, Russian ---------------------------------------
console.log('standalone (file://, offline)');
{
  const { ctx, page, problems, requests } = await open(fileUrl);
  await ctx.setOffline(true);

  await step('landing renders, preview canvas is painted', async () => {
    assert.equal(await page.locator('.hero h1').innerText(), 'Сколько вы наболтали за год?');
    await page.waitForFunction(() => {
      const c = document.querySelector('.phone canvas');
      if (!c || c.width < 100) return false;
      const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return d[3] === 255;
    });
    await noOverflow(page, 'landing');
  });

  await step('demo chat opens the dashboard with the expected numbers', async () => {
    await page.getByRole('button', { name: 'Посмотреть на демо-чате' }).click();
    await page.waitForSelector('.kpi-hero b');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), ruNum(statsRu.totals.messages).replace(/\s/g, ' '));
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Шашлыки и дедлайны');
    assert.equal(await page.locator('#people-none, .rank-row').first().locator('.rank-name span').innerText(), 'Аня');
    assert.ok((await page.locator('.award').count()) >= 6);
    assert.equal(await page.locator('.cal i[data-d]').count(), statsRu.range.spanDays);
    assert.ok(!(await page.locator('main').innerText()).includes('null'), 'no stray "null" in the page');
    await noOverflow(page, 'dashboard');
  });

  await step('tooltip on the calendar, word search, table sort', async () => {
    await page.locator('.cal i[data-d]').nth(80).hover();
    assert.match(await page.locator('.tip').innerText(), /сообщени|нет сообщений/);
    await page.locator('#word-search').fill('пельмен');
    await page.waitForSelector('.search .rank-row');
    assert.equal(await page.locator('.search .rank-row').first().locator('.rank-name span').innerText(), 'Аня');
    await page.locator('.table th button', { hasText: 'Слов в сообщении' }).click();
    assert.equal(await page.locator('.table tbody tr').first().locator('th').innerText(), 'Лёша');
  });

  await step('hide names: no real name is left on the page', async () => {
    await page.locator('#anon').check();
    const text = await page.locator('#app').innerText();
    for (const name of ['Аня', 'Макс', 'Катя', 'Лёша', 'Тимур', 'Шашлыки']) assert.ok(!text.includes(name), name + ' is still visible');
    assert.ok(text.includes('Участник 1'));
    await page.locator('#anon').uncheck();
  });

  await step('period switch recomputes', async () => {
    await page.locator('#period').selectOption('all');
    await page.waitForSelector('.kpi-hero b');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), ruNum(demoRu.messages.length).replace(/\s/g, ' '));
    await page.locator('#period').selectOption('2026');
  });

  await step('CSV export downloads the people table', async () => {
    const { name, data } = await download(page, () => page.getByRole('button', { name: 'Скачать таблицу (CSV)' }).click());
    assert.equal(name, 'chatograph.csv');
    const rows = data.toString('utf8').trim().split('\r\n');
    assert.equal(rows.length, 6);
    assert.ok(rows[1].includes('Аня'));
  });

  let slideCount = 0;
  await step('story plays, flips with keys and taps, and exports a 1080×1920 PNG', async () => {
    await page.locator('.bar .btn-hot').click();
    await page.waitForSelector('.player canvas');
    assert.equal(new URL(page.url()).hash, '#story');
    slideCount = await page.locator('.player-progress i').count();
    assert.ok(slideCount >= 10, 'slides: ' + slideCount);
    await page.keyboard.press('ArrowRight');
    await page.locator('.player-tap.next').click();
    await page.waitForTimeout(400);
    assert.match(await page.locator('.player .sr-only').innerText(), /Карточка 3 из/);
    const { name, data } = await download(page, () => page.getByRole('button', { name: 'Сохранить картинку' }).click());
    assert.match(name, /^chatograph-03-who\.png$/);
    assert.deepEqual(pngSize(data), { sig: 'PNG', w: 1080, h: 1920 });
    assert.ok(data.length > 30000);
  });

  await step('ZIP holds every card', async () => {
    const { name, data } = await download(page, () => page.getByRole('button', { name: 'Все карточки (ZIP)' }).click());
    assert.equal(name, 'chatograph-2026.zip');
    const entries = await readZip(new Blob([data]));
    assert.equal(entries.length, slideCount);
    assert.deepEqual(pngSize(Buffer.from(await entries[0].bytes())), { sig: 'PNG', w: 1080, h: 1920 });
  });

  if (withVideo) {
    await step('video recording produces a playable file', async () => {
      const { name, data } = await download(page, () => page.getByRole('button', { name: 'Записать видео' }).click());
      assert.match(name, /^chatograph-2026\.(mp4|webm)$/);
      assert.ok(data.length > 200000, 'video is only ' + data.length + ' bytes');
      const head = data.subarray(0, 64).toString('latin1');
      // An MP4 starts with an "ftyp" box, a WebM with the EBML magic number.
      assert.ok(name.endsWith('.mp4') ? head.slice(4, 8) === 'ftyp' : data.readUInt32BE(0) === 0x1a45dfa3, 'not a video container: ' + JSON.stringify(head.slice(0, 16)));
      console.log(`        ${name}, ${(data.length / 1e6).toFixed(1)} MB`);
    });
  }

  await step('Escape closes the story; Back returns to the start page', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
    await page.waitForFunction(() => location.hash === '#chat');
    assert.equal(await page.locator('.player').count(), 0);
    await page.goBack();
    await page.waitForSelector('.hero h1');
    await page.goForward(); // the chat is still in memory, so Forward brings the dashboard back
    await page.waitForSelector('.kpi-hero b');
    await page.goBack();
    await page.waitForSelector('.hero h1');
  });

  await step('no console errors, no CSP violations, not a single network request', async () => {
    assert.deepEqual(problems, []);
    assert.deepEqual(requests, []);
  });
  await ctx.close();
}

// ---- 2. real export files over http, phone-sized ----------------------------------
console.log('uploads (http://, 390 px wide)');
{
  const { ctx, page, problems } = await open(http, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const total = (await import('../src/core/parse-telegram.js')).parseTelegram(JSON.parse(await readFile(files.telegram, 'utf8')))[0].messages.length;

  await step('Telegram result.json', async () => {
    await upload(page, files.telegram);
    await page.waitForSelector('.kpi-hero b');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), ruNum(statsRu.totals.messages).replace(/\s/g, ' '));
    assert.match(await page.locator('.bar-title span').innerText(), /^Telegram/);
    assert.equal(total, demoRu.messages.length);
    await noOverflow(page, 'phone dashboard');
  });

  await step('story fits a phone screen', async () => {
    await page.locator('.fab .btn-hot').click();
    await page.waitForSelector('.player canvas');
    const box = await page.locator('.player-frame').boundingBox();
    assert.ok(box.width <= 390 && box.height <= 844 && Math.abs(box.height / box.width - 16 / 9) < 0.02, JSON.stringify(box));
    await page.locator('.player-close').click();
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('WhatsApp .zip from an iPhone', async () => {
    await page.locator('.logo').first().click();
    await page.waitForSelector('#chat-file', { state: 'attached' });
    await upload(page, files.whatsappZip);
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Pizza & Deadlines');
    assert.match(await page.locator('.bar-title span').innerText(), /^WhatsApp/);
  });

  await step('WhatsApp .txt from Android, Russian locale', async () => {
    await page.locator('.logo').first().click();
    await upload(page, files.whatsappTxt);
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Шашлыки и дедлайны');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), ruNum(statsRu.totals.messages).replace(/\s/g, ' '));
  });

  await step('Telegram HTML export, three pages picked at once in the wrong order', async () => {
    await page.locator('.logo').first().click();
    const pages = toTelegramHtmlPages({ ...demoRu, messages: demoRu.messages.slice(0, 2600) });
    assert.equal(pages.length, 3);
    await page.locator('#chat-file').setInputFiles(pages.reverse().map((p) => ({ name: p.name, mimeType: 'text/html', buffer: Buffer.from(p.text) })));
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Шашлыки и дедлайны');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), ruNum(2600).replace(/\s/g, ' '));
  });

  await step('Instagram thread split across two JSON files, with Meta\'s broken encoding', async () => {
    await page.locator('.logo').first().click();
    const moji = (str) => Array.from(new TextEncoder().encode(str), (b) => String.fromCharCode(b)).join('');
    const part = (from, n) => JSON.stringify({
      participants: [{ name: moji('Катя') }, { name: 'Max' }],
      title: moji('Катя'),
      thread_path: 'inbox/katya_1',
      messages: Array.from({ length: n }, (_, i) => ({ sender_name: i % 3 ? moji('Катя') : 'Max', timestamp_ms: 1767268800000 + (from + i) * 600000, content: moji('привет, это сообщение номер ' + (from + i) + ' 😂') })),
    });
    await page.locator('#chat-file').setInputFiles([
      { name: 'message_1.json', mimeType: 'application/json', buffer: Buffer.from(part(0, 300)) },
      { name: 'message_2.json', mimeType: 'application/json', buffer: Buffer.from(part(300, 200)) },
    ]);
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Катя');
    assert.match(await page.locator('.bar-title span').innerText(), /^Instagram/);
    assert.equal(await page.locator('.kpi-hero b').innerText(), '500');
    assert.equal(await page.locator('.rank-row').first().locator('.rank-name span').innerText(), 'Катя');
  });

  await step('a full account export asks which chat to open', async () => {
    await page.locator('.logo').first().click();
    await upload(page, files.full);
    await page.waitForSelector('.picker button');
    assert.equal(await page.locator('.picker button').count(), 2);
    await page.locator('.picker button', { hasText: 'Катя' }).click();
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Катя');
  });

  await step('a file that is not a chat gets a clear message', async () => {
    await page.locator('.logo').first().click();
    await upload(page, files.junk);
    await page.waitForSelector('.alert');
    assert.match(await page.locator('.alert').innerText(), /notes\.txt/);
    assert.match(await page.locator('.alert').innerText(), /Не узнаём этот файл/);
  });

  await step('dropping a file onto the page works', async () => {
    const data = await readFile(files.whatsappTxt, 'utf8');
    await page.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'Чат WhatsApp с Дача.txt', { type: 'text/plain' }));
      for (const type of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, data);
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Дача');
  });

  await step('dropping the whole export folder finds result.json inside', async () => {
    await page.locator('.logo').first().click();
    await page.waitForSelector('#chat-file', { state: 'attached' });
    await page.evaluate((json) => {
      const fileEntry = (f) => ({ isFile: true, isDirectory: false, name: f.name, file: (ok) => ok(f) });
      const dir = (name, children) => ({
        isFile: false,
        isDirectory: true,
        name,
        createReader: () => {
          let done = false;
          return { readEntries: (ok) => { ok(done ? [] : children); done = true; } };
        },
      });
      const tree = dir('ChatExport_2026-11-29', [
        dir('photos', [fileEntry(new File(['not a chat'], 'caption.txt'))]),
        fileEntry(new File(['x'], 'photo_1.jpg')),
        fileEntry(new File([json], 'result.json')),
      ]);
      const dt = { types: ['Files'], files: [new File([], 'ChatExport_2026-11-29')], items: [{ kind: 'file', webkitGetAsEntry: () => tree }] };
      for (const type of ['dragenter', 'dragover', 'drop']) {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'dataTransfer', { value: dt });
        window.dispatchEvent(ev);
      }
    }, await readFile(files.telegram, 'utf8'));
    await page.waitForSelector('.kpi-hero b');
    assert.equal(await page.locator('.bar-title h1').innerText(), 'Шашлыки и дедлайны');
    assert.equal(await page.locator('.alert').count(), 0);
  });

  await step('language switch', async () => {
    await page.locator('.bar-actions .btn-ghost').click();
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.match(await page.locator('.fab .btn-hot').innerText(), /Watch the recap/);
    assert.match(await page.locator('.kpi-hero em').innerText(), /messages/);
  });

  assert.deepEqual(problems, []);
  await ctx.close();
}

// ---- 3. layout at several widths, both themes ---------------------------------------
console.log('layout');
for (const [width, scheme] of [[360, 'dark'], [768, 'light'], [1024, 'dark'], [1440, 'light']]) {
  const { ctx, page, problems } = await open(fileUrl, { viewport: { width, height: 900 }, colorScheme: scheme, locale: 'en-US' });
  await step(`${width}px ${scheme}: nothing overflows`, async () => {
    assert.equal(await page.locator('.hero h1').innerText(), 'How much did you talk this year?');
    await noOverflow(page, 'landing');
    for (const tab of ['WhatsApp', 'Instagram']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      assert.ok(!(await page.locator('#how-panel').innerText()).includes('null'));
    }
    await page.getByRole('button', { name: 'Try it on a demo chat' }).click();
    await page.waitForSelector('.kpi-hero b');
    assert.equal((await page.locator('.kpi-hero b').innerText()).replace(/\s/g, ' '), enNum(statsRu.totals.messages));
    await noOverflow(page, 'dashboard');
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.kpi b, .tile b, .record b, .award b')].filter((el) => el.scrollWidth > el.clientWidth + 1).length);
    assert.equal(clipped, 0, 'clipped figures');
    assert.deepEqual(problems, []);
  });
  await ctx.close();
}

// ---- 4. the Artifact build: wrapped in a host skeleton, saving through the host --------
console.log('artifact build');
{
  const fragment = await readFile(path.join(dist, 'artifact.html'), 'utf8');
  const wrapped = path.join(tmp, 'artifact-wrapped.html');
  const host = (downloads) => `<script>window.__saved=[];window.claude={use:async(n)=>n==='downloads'&&${downloads}?Object.freeze({save:async({filename,data})=>{window.__saved.push([filename,data.size||data.length]);return{status:'saved'}}}):null};</script>`;
  for (const downloads of [true, false]) {
    await writeFile(wrapped, `<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light}body{margin:0;font:14px system-ui}[hidden]{display:none!important}</style></head><body>${host(downloads)}${fragment}</body></html>`);
    const { ctx, page, problems } = await open(pathToFileURL(wrapped).href, { locale: 'en-US' });
    await step(downloads ? 'saves through the host downloads capability' : 'reports a failed save when the host offers no downloads', async () => {
      await page.locator('.phone').click();
      await page.waitForSelector('.player canvas');
      assert.equal(new URL(page.url()).hash, '#demo');
      await page.getByRole('button', { name: 'Save image' }).click();
      await page.waitForSelector('.player-toast:not([hidden])');
      const saved = await page.evaluate(() => window.__saved);
      if (downloads) {
        assert.equal(saved.length, 1);
        assert.match(saved[0][0], /^chatograph-01-cover\.png$/);
        assert.ok(saved[0][1] > 30000);
        assert.equal(await page.locator('.player-toast').innerText(), 'Saved');
      } else {
        assert.equal(saved.length, 0);
        assert.match(await page.locator('.player-toast').innerText(), /Could not save/);
      }
      assert.equal(await page.locator('.player .pbtn', { hasText: 'Share' }).count(), 0);
      assert.deepEqual(problems, []);
    });
    await ctx.close();
  }
}

await browser.close();
server.close();
console.log(`\n${passed} checks passed`);
