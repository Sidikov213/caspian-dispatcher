// Turns whatever the user dropped into normalised chats.

import { ParseError } from './model.js';
import { readZip, looksLikeZip } from './zip.js';
import { parseTelegram, isTelegram } from './parse-telegram.js';
import { parseTelegramHtml, isTelegramHtml, htmlChatTitle } from './parse-telegram-html.js';
import { parseWhatsApp, isWhatsApp } from './parse-whatsapp.js';
import { parseMeta, isMeta } from './parse-meta.js';

const baseName = (p) => p.replace(/^.*[\\/]/, '');
const dirName = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/**
 * @param {Array<{name: string, blob: Blob}>} inputs files the user picked or dropped
 * @returns {Promise<{chats: import('./model.js').Chat[], errors: Array<{name: string, code: string, detail: string}>}>}
 */
export async function loadInputs(inputs) {
  /** @type {import('./model.js').Chat[]} */
  const chats = [];
  const errors = [];
  /** Meta threads are split across files: thread key -> parsed JSON parts */
  const metaThreads = new Map();
  /** Telegram HTML exports are split across messages.html, messages2.html, … */
  const htmlPages = new Map();

  const fail = (name, err) => {
    const code = err instanceof ParseError ? err.code : err instanceof SyntaxError ? 'bad_json' : 'unknown';
    errors.push({ name, code, detail: err instanceof ParseError ? err.detail : String(err && err.message) });
  };

  const takeText = (name, text, group) => {
    const head = text.slice(0, 2048).trimStart();
    // An iOS WhatsApp export also starts with "[" — "[12/1/25, 2:05:33 PM] …".
    if (head.startsWith('{') || (head.startsWith('[') && !isWhatsApp(text))) {
      const json = JSON.parse(text);
      if (isTelegram(json)) {
        const found = parseTelegram(json);
        if (!found.length) throw new ParseError('empty_chat');
        chats.push(...found);
      } else if (isMeta(json)) {
        const key = group + '|' + (json.thread_path || json.title || '');
        if (!metaThreads.has(key)) metaThreads.set(key, []);
        metaThreads.get(key).push(json);
      } else {
        throw new ParseError('unknown_json');
      }
      return;
    }
    if (isTelegramHtml(text)) {
      // Pages of one chat share a header; two chats dropped together must not merge.
      const key = group + '|' + htmlChatTitle(text);
      if (!htmlPages.has(key)) htmlPages.set(key, []);
      htmlPages.get(key).push({ name, text });
      return;
    }
    if (isWhatsApp(text)) {
      chats.push(parseWhatsApp(text, { fileName: name }));
      return;
    }
    throw new ParseError('unknown_format');
  };

  for (const input of inputs) {
    const { name, blob } = input;
    try {
      if (/\.zip$/i.test(name) || (await looksLikeZip(blob))) {
        const entries = await readZip(blob);
        const wanted = entries.filter((e) => {
          const b = baseName(e.name).toLowerCase();
          if (e.name.startsWith('__MACOSX/')) return false;
          return b === 'result.json' || /^message_\d+\.json$/.test(b) || /^messages\d*\.html$/.test(b) || b.endsWith('.txt');
        });
        if (!wanted.length) throw new ParseError('zip_nothing');
        let ok = 0;
        for (const e of wanted) {
          try {
            const b = baseName(e.name);
            // The archive's own name carries the chat title for iOS WhatsApp exports ("_chat.txt" inside).
            const label = /^_chat\.txt$/i.test(b) ? name : b;
            takeText(label, await e.text(), name + '/' + dirName(e.name));
            ok++;
          } catch (err) {
            // A stray readme.txt next to the export is not an error worth showing.
            if (wanted.length === 1) throw err;
          }
        }
        if (!ok) throw new ParseError('zip_nothing');
      } else {
        takeText(name, await blob.text(), '');
      }
    } catch (err) {
      fail(name, err);
    }
  }

  for (const parts of metaThreads.values()) {
    try {
      chats.push(parseMeta(parts));
    } catch (err) {
      fail('message.json', err);
    }
  }
  const htmlErrors = [];
  let htmlChats = 0;
  for (const pages of htmlPages.values()) {
    try {
      chats.push(parseTelegramHtml(pages));
      htmlChats++;
    } catch (err) {
      htmlErrors.push([pages[0].name, err]);
    }
  }
  // An index page (export_results.html) next to real chat pages is not worth an error.
  for (const [name, err] of htmlErrors) {
    if (htmlChats && err instanceof ParseError && err.code === 'not_telegram_html') continue;
    fail(name, err);
  }

  const nonEmpty = chats.filter((c) => c.messages.length > 0);
  nonEmpty.sort((a, b) => b.messages.length - a.messages.length);
  if (!nonEmpty.length && !errors.length) errors.push({ name: inputs[0] ? inputs[0].name : '', code: 'empty_chat', detail: '' });
  return { chats: nonEmpty, errors };
}
