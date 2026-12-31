# Magpie

Save anything you see. Paste a link, a caption or a screenshot; AI turns it into a tidy card, files it in a list and pins places on a map.

It is a web take on the kind of app shown in the SaveToList reel, with its own name, artwork and code.

## Run it

Needs Node 22.13 or newer.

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
| `sync-store.js` | Keeps encrypted synced saves in one SQLite file |
| `geocode.js` | Exact positions from OpenStreetMap, one lookup a second |
| `public/shared.js` | Lists, AI instructions and the no-AI sorter, used by browser and server |
| `public/sync.js` | Sync codes, encryption and merging edits from several devices |
| `public/app.js` | The interface |

## Put it on Railway

Check Railway's pricing page for a plan that includes a volume. Railway finds the `Dockerfile` by itself.

1. In Railway, choose **New Project**, then **Deploy from GitHub repo**, and pick this repository.
2. Open the service's **Variables** and add:

   | Name | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | your key |
   | `CLIENT_IP_HEADER` | `x-real-ip` |
   | `DAILY_LIMIT` | `100` (AI saves a day, for everyone together) |

3. Attach a **Volume** to the service with the mount path `/data`. Without one the site runs with sync turned off, so nobody's saves are lost on a deploy.
4. In **Settings**, set the healthcheck path to `/api/status`, keep it at one replica, and leave serverless sleeping off.
5. In **Settings → Networking**, choose **Generate Domain**.
6. Open `https://<your-domain>/api/status`. It should say `{"ai":true,"sync":true}`.

Leave `PORT` alone, since Railway sets it. There is no `railway.json` because Railway stops reading those files on 1 January 2027.

If separate visitors seem to share one limit, `x-real-ip` isn't carrying their address: remove `CLIENT_IP_HEADER` and set `TRUST_PROXY` instead.

## Put it on another host

The `Dockerfile` runs on any host that takes containers:

```bash
docker build -t magpie .
docker run -p 3000:3000 -v magpie-data:/data -e ANTHROPIC_API_KEY=... magpie
```

- **HTTPS is required** for sync, screenshots on phones and installing the site. Most hosts provide it.
- **Keep `/data` on a persistent disk**, or synced copies vanish on every deploy. Without one, set `SYNC=0`.
- **Run one instance.** Limits and sync live in that one process and its disk.
- **Set `TRUST_PROXY`** to the number of proxies in front of the site (often 1). If it's wrong, visitors share one limit or can dodge it.
- **Health check:** `/api/status`.
- The limits in `.env.example` cap API spending. They reset when the server restarts, so also set a spend limit in the Claude Console.

## Good to know

- **Instagram and some other sites block link reading.** Magpie then asks for the caption or a screenshot.
- **Saves live in the visitor's browser, with optional sync.** There are no accounts: turning on sync creates a private code to enter on other devices. Saves are encrypted in the browser, so the server can't read them, and a lost code can't be recovered.
- **Phone share menu:** on Android, install the site from Chrome and it appears in the share menu. iPhone browsers don't support this, so paste instead.
- **Model:** `claude-opus-5-6`, set in `ai.js`. It requires 30-day data retention. If it declines a request, the API retries on a fallback model.
- **Maps:** OpenStreetMap's free tiles and search suit light use; a busy site needs a paid provider. The offline world outline is from Natural Earth (public domain).
