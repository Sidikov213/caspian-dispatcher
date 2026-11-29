// Renders the pictures that live next to the code:
//   dist/og.png            1200 × 630 link preview (Telegram, WhatsApp, X, …)
//   docs/img/cards-*.png   the story cards, for the README
//   docs/img/dashboard.png the top of the dashboard, for the README
//
// Usage: node build.mjs && node tools/media.mjs
// Needs Playwright with Chromium (see e2e/smoke.mjs).

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fontsCss, ICON } from '../build.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = pathToFileURL(path.join(root, 'dist', 'index.html')).href;
await mkdir(path.join(root, 'docs', 'img'), { recursive: true });

const browser = await chromium.launch();

/** Finished story cards of the demo chat as data URLs, straight from the app's own renderer. */
async function cards(locale) {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, locale })).newPage();
  await page.goto(app);
  await page.waitForSelector('.phone canvas');
  await page.locator('.phone').click();
  await page.waitForSelector('.player canvas');
  const n = await page.locator('.player-progress i').count();
  const out = [];
  for (let i = 0; i < n; i++) {
    await page.waitForTimeout(3800); // every animation has settled by then
    out.push('data:image/png;base64,' + (await page.locator('.player-frame canvas').screenshot()).toString('base64'));
    await page.keyboard.press('ArrowRight');
  }
  await page.close();
  return out;
}

async function shoot(html, width, height, file, scale = 1) {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale })).newPage();
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.screenshot({ path: file });
  await page.close();
}

const fonts = await fontsCss();
const ru = await cards('ru-RU');
const en = await cards('en-US');

// ---- link preview ----------------------------------------------------------------
const og = (brand, title, sub, imgs) => `<style>${fonts}
  body{margin:0;width:1200px;height:630px;background:#2B2BE8;color:#fff;font-family:Onest,sans-serif;overflow:hidden;position:relative}
  .t{position:absolute;left:64px;top:64px;width:560px}
  .b{display:flex;align-items:center;gap:14px;font:700 26px Unbounded;letter-spacing:.02em}
  .b img{position:static;width:46px;height:46px;border-radius:11px;box-shadow:0 0 0 2px rgba(255,255,255,.9)}
  h1{font:800 62px/1.04 Unbounded;letter-spacing:-.025em;margin:92px 0 22px}
  p{font:500 25px/1.4 Onest;opacity:.9;margin:0}
  img{position:absolute;width:262px;border-radius:24px;box-shadow:0 24px 60px rgba(0,0,0,.35)}
  .sun{position:absolute;right:-90px;top:-110px;width:340px;height:340px;border-radius:50%;background:#FFD43A}
</style><div class="sun"></div>
<div class="t"><div class="b"><img src="${ICON}">${brand}</div><h1>${title}</h1><p>${sub}</p></div>
<img src="${imgs[0]}" style="left:650px;top:150px;transform:rotate(-9deg)">
<img src="${imgs[1]}" style="left:790px;top:96px;transform:rotate(-1deg)">
<img src="${imgs[2]}" style="left:928px;top:140px;transform:rotate(8deg)">`;
await shoot(og('Чатограф', 'Сколько вы наболтали за год?', 'Итоги года вашего чата. Переписка не покидает устройство.', [ru[2], ru[1], ru[10]]), 1200, 630, path.join(root, 'dist', 'og.png'));
await shoot(og('Chatograph', 'How much did you talk this year?', 'A year in review for your chats. Nothing leaves your device.', [en[2], en[1], en[10]]), 1200, 630, path.join(root, 'dist', 'og-en.png'));

// ---- README pictures ---------------------------------------------------------------
const sheet = (imgs) => `<body style="margin:0;background:#EEF0F7;display:grid;grid-template-columns:repeat(6,300px);gap:16px;padding:16px;width:max-content">${imgs.map((s) => `<img src="${s}" style="width:300px;border-radius:20px;display:block">`).join('')}</body>`;
await shoot(sheet(ru), 6 * 316 + 16, 2 * 549 + 32, path.join(root, 'docs', 'img', 'cards-ru.png'));
await shoot(sheet(en), 6 * 316 + 16, 2 * 549 + 32, path.join(root, 'docs', 'img', 'cards-en.png'));

for (const [locale, name, button] of [['ru-RU', 'dashboard-ru.png', 'Посмотреть на демо-чате'], ['en-US', 'dashboard-en.png', 'Try it on a demo chat']]) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1500 }, locale })).newPage();
  await page.goto(app);
  await page.waitForSelector('.phone canvas');
  if (name === 'dashboard-ru.png') await page.screenshot({ path: path.join(root, 'docs', 'img', 'landing-ru.png'), clip: { x: 0, y: 0, width: 1280, height: 820 } });
  await page.getByRole('button', { name: button }).click();
  await page.waitForSelector('.kpi-hero b');
  await page.screenshot({ path: path.join(root, 'docs', 'img', name) });
  await page.close();
}

await browser.close();
console.log('dist/og.png, dist/og-en.png, docs/img/*.png written');
