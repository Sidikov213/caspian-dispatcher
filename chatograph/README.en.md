# Chatograph

**A year in review for your chats.** Drop an export from Telegram, WhatsApp or Instagram and get statistics plus story-style cards. Everything is computed in the browser: your messages never leave your device.

**Open it:** https://sidikov213.github.io/Chatograf/ · [Русская версия](README.md)

![Cards from the demo chat](docs/img/cards-en.png)

## What it does

- **A 12-card story** at 1080×1920: how many messages, who writes most, month by month, peak hour, streaks and silence, reply speed, words and emoji of the year, media, awards, summary. Save any card as a PNG, or all of them as a ZIP or a video (MP4 where the browser can, WebM otherwise).
- **A dashboard**: activity calendar, messages by month and person, weekday × hour, reply time, who starts conversations and who has the last word, top and signature words, emoji and reactions, media, links, records, and a per-person table you can download as CSV or JSON.
- **25 awards**: Night Owl, Early Bird, Lightning, Voice of the Chat, Novelist and more. An award is given only for a clear lead over everyone else.
- **Word search**: who says "love", "deadline" or "pizza" more, and how that changed month by month.
- **Hide names**: cards and tables say "Person 1", "Person 2", and quoted messages disappear.
- Russian and English interface, light and dark themes, phone and desktop.

![Dashboard](docs/img/dashboard-en.png)

## Privacy

There is no server. The page is a single HTML file (about 400 KB including fonts) that reads your file through the File API and keeps everything in the tab's memory.

You can check this without trusting the author:

1. `dist/index.html` carries a Content-Security-Policy with `default-src 'none'` and `connect-src 'none'`. The browser itself blocks any network request from the page, and the one script allowed to run is pinned by its SHA-256.
2. Open the page, go offline, then load a chat. It works.
3. The automated test `e2e/smoke.mjs` runs the whole flow offline and fails if the page makes a single request.

Nothing is stored: close the tab and the data is gone. `localStorage` holds only the chosen language.

## Supported files

| From | What to export | How |
|---|---|---|
| Telegram | `result.json` | Telegram Desktop → chat → ⋮ → "Export chat history" → no media, format "Machine-readable JSON". A whole-account export works too: you get to pick the chat. |
| Telegram | `messages.html`, `messages2.html`… | The same export in HTML format. Select all the files at once. |
| WhatsApp | `.txt` or `.zip` | Chat → "Export chat" → "Without media". Android and iPhone, 12- and 24-hour clocks; day/month order is detected. |
| Instagram, Messenger | `message_1.json`… | "Download your information" in JSON format, folder `messages/inbox/<chat>`. |

Pick the file, drop it on the page or paste it from the clipboard. You can also drop the whole export folder: the right files are found inside. ZIP archives are read without unpacking them whole: from a multi-gigabyte export with media, only the chat file is extracted.

## Running it

A ready build is in the repository: open `dist/index.html` in a browser.

To build it yourself (Node 20+):

```bash
npm install
npm run build        # dist/index.html and dist/artifact.html
npm test             # 60+ unit tests
npm run serve        # http://localhost:4173
```

End-to-end test in a browser (needs Playwright with Chromium):

```bash
npm i -D playwright && npx playwright install chromium
npm run e2e          # 27 checks; add --video to record the story as well
```

## Deploying

It is a static site made of one file. GitHub Pages, Cloudflare Pages, Netlify, Vercel or any host will do.

```bash
CHATOGRAPH_SITE=example.com CHATOGRAPH_REPO=https://github.com/you/chatograph npm run build
```

- `CHATOGRAPH_SITE` is the address printed on the cards and used for `og:image`. Without it, the cards show the address the page was opened from.
- `CHATOGRAPH_REPO` is the "Source code" link in the header.

`dist/` also holds `og.png` and `og-en.png` (1200×630) for link previews; regenerate them with `node tools/media.mjs`.

A GitHub Pages workflow is included at `.github/workflows/pages.yml`. Enable Pages once in the repository settings (Settings → Pages → Source: GitHub Actions) and the site is rebuilt on every push to `main`. The address on the cards comes from the Pages URL; set the repository variable `CHATOGRAPH_SITE` for a custom domain. The launch plan and post drafts (in Russian) are in [docs/LAUNCH.md](docs/LAUNCH.md).

## How the numbers are counted

- **Time** is whatever the exporter's clock showed. Time zones are not converted, so the result does not depend on where the page is opened.
- **Words** are counted only in a person's own messages. A forward is a message, but not the sender's words. Links are not words.
- **A conversation** ends after six hours of silence. Whoever writes next "started" the new one; whoever wrote last "had the last word".
- **Reply time** is the gap between a message and the previous message from someone else, within a conversation. The median is shown.
- **A streak** is consecutive days with at least one message each.
- **Top words** exclude articles, prepositions and pronouns (Russian, English, Ukrainian, Uzbek). Laughter ("haha", "lol") is counted separately.
- **Signature words** are what a person uses far more than everyone else (a smoothed frequency ratio).
- **Awards** go to people with at least 20 messages and 1% of the total, and only with a clear lead over the runner-up.

## Layout

```
src/core/     DOM-free logic: parsers, ZIP, statistics, awards, demo chat
src/i18n/     ru/en dictionaries, plurals, number and date formats
src/story/    canvas cards, player, PNG / ZIP / video export
src/ui/       landing page, dashboard, HTML/CSS charts
test/         unit tests (node --test)
e2e/          end-to-end test in Chromium
tools/        export-file generator for tests, pictures, local server
build.mjs     single-file build: esbuild, fonts as base64, CSP with the script hash
```

There are no runtime dependencies. The build needs `esbuild` and two fonts from `@fontsource-variable`.

## What has not been verified

The project was built and tested in headless Chromium. Not checked on real devices:

- Safari on iPhone and macOS: layout, the system share sheet, video recording.
- WhatsApp exports in languages other than Russian and English: line headers are parsed by a general rule, but attachment placeholders ("image omitted" and the like) are known only for some languages.
- The Telegram HTML export was verified against the Telegram Desktop source code and one real file from 2020; reactions, forwards and media only against the source.
- Saving files inside a claude.ai Artifact was checked with a simulated host.

Known limitations:

- The HTML export has no user ids, so two people with the same name merge into one.
- WhatsApp does not mark forwarded messages, so their text counts as the sender's words.
- AM/PM markers in Chinese, Japanese and Korean are not recognised.

## Next

- Install as an app and accept a file from the Android share sheet, so WhatsApp's "Export chat" opens the recap directly.
- A Telegram Mini App on top of the same page.
- Discord and VK exports.
- More interface languages: the dictionaries are in `src/i18n/`.

## Licences

Code: MIT, see [LICENSE](LICENSE). The Unbounded and Onest fonts: SIL Open Font License 1.1, texts in [licenses/](licenses/).

Chatograph is not affiliated with Telegram, WhatsApp or Meta.
