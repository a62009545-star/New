# Magpie

Save anything you see. Paste a link, a caption or a screenshot; AI turns it into a tidy card, files it in a list and pins places on a map.

It is a web take on the kind of app shown in the SaveToList reel, with its own name, artwork and code.

## Run it

Needs Node 22.9 or newer.

```bash
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000. For AI, put an `ANTHROPIC_API_KEY` in `.env`. Without one the site still works, but sorts by keywords and simple parsing.

`npm test` runs the tests.

## How it works

| File | Job |
|---|---|
| `server.js` | Serves the site and `POST /api/extract`, with per-visitor and daily limits |
| `fetch-page.js` | Reads a link's title, caption, cover and recipe data; refuses private network addresses |
| `ai.js` | One Claude request that returns a structured card |
| `geocode.js` | Exact positions from OpenStreetMap, one lookup a second |
| `public/shared.js` | Lists, AI instructions and the no-AI sorter, used by browser and server |
| `public/app.js` | The interface |

## Good to know

- **Instagram and some other sites block link reading.** Magpie then asks for the caption or a screenshot.
- **Saves live in the visitor's browser.** There are no accounts or sync; use Back up and Restore to move them.
- **Hosting:** set `HOST=0.0.0.0`, use HTTPS, and set `TRUST_PROXY=1` only behind a proxy that sets `X-Forwarded-For`. The limits in `.env.example` cap API spending and reset when the server restarts.
- **Phone share menu:** on Android, install the site from Chrome and it appears in the share menu. iPhone browsers don't support this, so paste instead.
- **Model:** `claude-opus-5-6`, set in `ai.js`. It requires 30-day data retention. If it declines a request, the API retries on a fallback model.
- **Maps:** OpenStreetMap's free tiles and search suit light use; a busy site needs a paid provider. The offline world outline is from Natural Earth (public domain).
