# IP Tracker

**Live site:** https://ip-tracker.acordivari.workers.dev

A tiny single-page app that shows the geolocation metadata attached to your
public IP address — city, region, country, coordinates, and ISP — alongside a
short, educational write-up on how IP addresses are used to track you online.

It also counts the AI agents that crawl it, and shows the tally on the page.

Originally written in 2016 with AngularJS 1.x and Bower
([original repo](https://github.com/andrewdc92/ip-tracker)), it has been
rebuilt from scratch as a dependency-free **vanilla JavaScript** app bundled
with [Vite](https://vitejs.dev/).

## How it works

There is no browser API that returns your *public* IP address. The app makes a
single HTTPS request to [ipwho.is](https://ipwho.is) — a free, keyless
geolocation service that echoes back the IP it sees plus its metadata. If that
lookup fails, it falls back to [ipify](https://www.ipify.org) for the IP alone.
User-controlled values are HTML-escaped before rendering.

## Counting AI crawlers

The page shows how many AI agents have crawled it, broken down by vendor, by
purpose (model training / search indexing / user-triggered fetch), and as a feed
of recent visits.

The counting **cannot** happen in the browser. AI crawlers issue a single HTTP
request, read the raw HTML, and move on — a
[Vercel/MERJ analysis of over 500 million fetches](https://vercel.com/blog/the-rise-of-the-ai-crawler)
found no evidence of JavaScript execution by GPTBot, ClaudeBot, PerplexityBot,
Bytespider, or Meta's crawler. A client-side counter would sit at zero forever.

So detection lives in a Cloudflare Worker (`worker/`) that serves the site:

1. `src/agents/detect.js` matches the `User-Agent` against a registry of known
   agents, recording which vendor and what the fetch is *for*.
2. `src/agents/verify.js` checks the source IP against the vendor's published
   prefix feed — [OpenAI](https://openai.com/gptbot.json),
   [Anthropic](https://claude.com/crawling/bots.json),
   [Perplexity](https://www.perplexity.ai/perplexitybot.json). A user agent is
   just a header, and `curl -A GPTBot` forges one in a second, so each visit is
   labelled **verified**, **spoofed**, or **unverified** (vendor publishes no
   ranges). Feeds are fetched live, since stale ranges would report real
   crawlers as fakes.
3. A Durable Object holds the tallies, and the page reads them from
   `/api/agent-stats`.

Two deliberate choices worth knowing about:

- **No IP addresses are stored** — only the verdict of the IP check. Logging
  visitor IPs on a site about the privacy cost of IP logging would be a bit rich.
- **`robots.txt` welcomes AI crawlers.** The counter only has anything to show
  if they are allowed to visit.

## Develop

Wrangler requires **Node 22 or newer**. You don't need it to be your default:
`scripts/with-node22.sh` finds a suitable Node (nvm or Homebrew) and puts it on
PATH for the Wrangler commands only, so the scripts below work whatever `node -v`
says. If no Node 22+ is installed anywhere, it says so and points at
`nvm install 22`.

```bash
npm install
npm run dev         # Vite dev server — fast, but no Worker, so no crawler stats
npm run worker:dev  # build + run the real Worker locally on :8787
npm run build       # production build into dist/
npm run cf -- <cmd> # any wrangler command, e.g. npm run cf -- tail
```

Use `npm run worker:dev` when touching anything under `worker/` or
`src/agents/`. Under plain `npm run dev` the stats panel says so rather than
showing an error.

You can exercise detection locally by forging a crawler request:

```bash
# verified — a real published Anthropic crawler IP
curl -s -o /dev/null -H 'user-agent: ClaudeBot/1.0' \
     -H 'cf-connecting-ip: 216.73.216.5' http://localhost:8787/

# spoofed — same claim, an IP Anthropic does not own
curl -s -o /dev/null -H 'user-agent: ClaudeBot/1.0' \
     -H 'cf-connecting-ip: 8.8.8.8' http://localhost:8787/

curl -s http://localhost:8787/api/agent-stats
```

## Deploy

The site is served by a Cloudflare Worker rather than a static host, because
counting crawlers requires seeing the request. Both the free-tier Workers and
Durable Objects allowances comfortably cover a site this size.

First deploy, from a checkout:

```bash
npm run cf -- login   # opens a browser for Cloudflare's OAuth consent
npm run deploy
```

After that it deploys automatically: the
[`Deploy to Cloudflare Workers`](.github/workflows/deploy.yml) workflow runs on
every push to `master`. It needs two repository secrets — `CLOUDFLARE_API_TOKEN`
(a token with the *Edit Cloudflare Workers* template) and `CLOUDFLARE_ACCOUNT_ID`.

The `CLOUDFLARE_ACCOUNT_ID` for this project is `374a92f64fd8092bb31a1141aa4e6f57`
(an account identifier, not a credential — the API token is the secret).

This replaced an earlier GitHub Pages deploy, which has been turned off.
