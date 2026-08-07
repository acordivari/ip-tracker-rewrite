import { escapeHtml } from './escape.js';

// Renders the AI-crawler panel from /api/agent-stats.
//
// The counting happens in the Cloudflare Worker, not here: AI crawlers issue a
// single HTTP request and read the raw HTML without ever executing JavaScript,
// so a crawler will never run this file. What it renders is the Worker's record
// of visits that already happened.

const STATS_URL = 'api/agent-stats';
const REFRESH_MS = 60_000;

const PURPOSE_LABELS = {
  training: 'Model training',
  search: 'Search indexing',
  'user-triggered': 'User-triggered',
  ads: 'Ad review',
};

const STATUS_LABELS = {
  verified: 'Verified against the vendor’s published IP ranges',
  spoofed: 'Claimed this identity from an IP the vendor does not own',
  unverified: 'This vendor publishes no IP ranges, so the claim can’t be tested',
};

const panel = document.querySelector('#crawlers');

export function startCrawlerPanel() {
  refresh();
  setInterval(refresh, REFRESH_MS);
}

async function refresh() {
  try {
    const res = await fetch(STATS_URL);
    if (!res.ok) throw new Error(`stats endpoint responded ${res.status}`);
    render(await res.json());
  } catch (err) {
    // The likeliest cause by far is running `npm run dev`, where Vite serves the
    // static site with no Worker behind it. Say so rather than showing an error.
    console.error('Crawler stats unavailable:', err);
    panel.innerHTML = `
      <h2 class="panel-title">AI agent activity</h2>
      <p class="status">
        Crawler stats aren’t available here — they come from the Cloudflare
        Worker that serves the deployed site.
      </p>`;
  }
}

function render(stats) {
  if (!stats.total) {
    panel.innerHTML = `
      <h2 class="panel-title">AI agent activity</h2>
      <p class="status">No AI agents have crawled this page yet.</p>`;
    return;
  }

  panel.innerHTML = `
    <h2 class="panel-title">AI agent activity</h2>
    <p class="crawl-count">${stats.total.toLocaleString()}</p>
    <p class="crawl-caption">
      recorded AI agent ${stats.total === 1 ? 'visit' : 'visits'}${
        stats.since ? ` since ${escapeHtml(formatDate(stats.since))}` : ''
      }
    </p>
    ${renderPurposes(stats.byPurpose)}
    ${renderBots(stats.bots, stats.total)}
    ${renderRecent(stats.recent)}`;
}

function renderPurposes(byPurpose) {
  const entries = Object.entries(byPurpose ?? {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';

  return `
    <dl class="facts">
      ${entries
        .map(
          ([purpose, count]) => `
        <div class="fact">
          <dt>${escapeHtml(PURPOSE_LABELS[purpose] ?? purpose)}</dt>
          <dd>${count.toLocaleString()}</dd>
        </div>`
        )
        .join('')}
    </dl>`;
}

function renderBots(bots, total) {
  if (!bots?.length) return '';

  return `
    <h3 class="panel-subtitle">Which agents</h3>
    <ul class="bots">
      ${bots
        .map((bot) => {
          const share = total ? Math.round((bot.count / total) * 100) : 0;
          return `
        <li class="bot">
          <div class="bot-head">
            <span class="bot-name">${escapeHtml(bot.product)}</span>
            <span class="bot-vendor">${escapeHtml(bot.vendor)}</span>
            <span class="bot-count">${bot.count.toLocaleString()}</span>
          </div>
          <div class="bar" role="presentation">
            <span class="bar-fill" style="width: ${share}%"></span>
          </div>
          <p class="bot-meta">
            ${escapeHtml(PURPOSE_LABELS[bot.purpose] ?? bot.purpose)}
            ${bot.verified ? ` · ${bot.verified} verified` : ''}
            ${bot.spoofed ? ` · <span class="flag-spoofed">${bot.spoofed} spoofed</span>` : ''}
            ${bot.lastSeen ? ` · last seen ${escapeHtml(timeAgo(bot.lastSeen))}` : ''}
          </p>
        </li>`;
        })
        .join('')}
    </ul>`;
}

function renderRecent(recent) {
  if (!recent?.length) return '';

  return `
    <h3 class="panel-subtitle">Recent visits</h3>
    <ol class="recent">
      ${recent
        .map(
          (hit) => `
        <li class="hit">
          <span class="badge badge-${escapeHtml(hit.status)}"
                title="${escapeHtml(STATUS_LABELS[hit.status] ?? '')}">
            ${escapeHtml(hit.status)}
          </span>
          <span class="hit-name">${escapeHtml(hit.product)}</span>
          <span class="hit-path">${escapeHtml(hit.path)}</span>
          <span class="hit-time">${escapeHtml(timeAgo(hit.at))}</span>
        </li>`
        )
        .join('')}
    </ol>`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function timeAgo(iso) {
  const seconds = Math.round((Date.now() - new Date(iso)) / 1000);
  const units = [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];

  for (const [unit, size] of units) {
    if (seconds >= size) {
      const value = Math.floor(seconds / size);
      return `${value} ${unit}${value === 1 ? '' : 's'} ago`;
    }
  }
  return 'just now';
}
