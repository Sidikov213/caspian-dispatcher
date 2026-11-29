// Builds the whole app into single self-contained HTML files:
//   dist/index.html     the standalone page (open from disk, or host anywhere)
//   dist/artifact.html  the same app as a fragment for a claude.ai Artifact
//
//   CHATOGRAPH_SITE=chatograph.app  address printed on the share cards
//   CHATOGRAPH_REPO=https://github.com/you/chatograph  "Source code" link
//
// Usage: node build.mjs

import { build, transform } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const r = (...p) => path.join(root, ...p);

// Fonts are inlined so the page needs no network at all. Both are SIL OFL 1.1.
const FONTS = [
  { family: 'Unbounded', pkg: 'unbounded', weight: '200 900', subsets: ['latin', 'cyrillic', 'cyrillic-ext'] },
  { family: 'Onest', pkg: 'onest', weight: '100 900', subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'] },
];

export async function fontsCss() {
  let css = '';
  for (const f of FONTS) {
    const dir = r('node_modules', '@fontsource-variable', f.pkg);
    const index = await readFile(path.join(dir, 'index.css'), 'utf8');
    for (const subset of f.subsets) {
      const re = new RegExp(`/\\* ${f.pkg}-${subset}-wght-normal \\*/[^}]*unicode-range:\\s*([^;]+);`);
      const m = re.exec(index);
      if (!m) throw new Error(`unicode-range not found for ${f.pkg}/${subset}`);
      const data = await readFile(path.join(dir, 'files', `${f.pkg}-${subset}-wght-normal.woff2`));
      css += `@font-face{font-family:"${f.family}";font-style:normal;font-display:swap;font-weight:${f.weight};` +
        `src:url(data:font/woff2;base64,${data.toString('base64')}) format("woff2");unicode-range:${m[1].trim()}}\n`;
    }
  }
  return css;
}

export async function bundleJs(entry, define = {}) {
  const out = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    write: false,
    define,
  });
  // A literal "</script" inside the bundle would end the inline script early.
  return out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

export const ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2B2BE8"/>' +
      '<path d="M14 16a6 6 0 0 1 6-6h24a6 6 0 0 1 6 6v20a6 6 0 0 1-6 6H26l-12 9z" fill="#fff"/>' +
      '<rect x="21" y="27" width="5" height="9" rx="1.5" fill="#2B2BE8"/><rect x="29.5" y="21" width="5" height="15" rx="1.5" fill="#FF5A36"/><rect x="38" y="16" width="5" height="20" rx="1.5" fill="#2B2BE8"/></svg>'
  );

async function main() {
  const site = (process.env.CHATOGRAPH_SITE || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const repo = process.env.CHATOGRAPH_REPO || '';
  const css = (await transform((await fontsCss()) + (await readFile(r('src', 'styles.css'), 'utf8')), { loader: 'css', minify: true })).code;
  const define = (standalone) => ({
    __STANDALONE__: String(standalone),
    __SITE__: JSON.stringify(site),
    __REPO__: JSON.stringify(repo),
  });
  const [jsStandalone, jsArtifact] = await Promise.all([bundleJs(r('src', 'main.js'), define(true)), bundleJs(r('src', 'main.js'), define(false))]);

  const title = 'Chatograph';
  const descRu = 'Итоги года вашего чата: Telegram, WhatsApp, Instagram. Всё считается в браузере — переписка не покидает устройство.';
  const descEn = 'A year in review for your chats. Telegram, WhatsApp and Instagram exports analysed entirely in your browser.';
  const shell = '<div id="app"></div>';

  // The hash pins the one script the page may run; nothing may connect anywhere.
  const hash = createHash('sha256').update(jsStandalone).digest('base64');
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'media-src blob:',
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');

  const standalone =
    `<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">\n` +
    `<title>${title} — итоги года вашего чата</title>\n` +
    `<meta name="description" content="${descRu} ${descEn}">\n` +
    `<meta property="og:title" content="${title} — итоги года вашего чата">\n` +
    `<meta property="og:description" content="${descRu}">\n` +
    `<meta property="og:type" content="website">\n` +
    (site ? `<meta property="og:image" content="https://${site.replace(/\/$/, '')}/og.png">\n<meta name="twitter:card" content="summary_large_image">\n` : '') +
    `<meta name="theme-color" content="#2B2BE8">\n` +
    `<link rel="icon" href="${ICON}">\n` +
    `<style>${css}</style>\n</head>\n<body>\n${shell}\n<script>${jsStandalone}</script>\n</body>\n</html>\n`;

  // An Artifact is wrapped in its own document skeleton, so no <html>/<head>/<body> here.
  const artifact =
    `<title>${title}</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n` +
    `<style>${css}</style>\n${shell}\n<script>${jsArtifact}</script>\n`;

  await mkdir(r('dist'), { recursive: true });
  await writeFile(r('dist', 'index.html'), standalone);
  await writeFile(r('dist', 'artifact.html'), artifact);
  const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
  console.log(`dist/index.html ${kb(standalone)} · dist/artifact.html ${kb(artifact)} · js ${kb(jsStandalone)} · css ${kb(css)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
