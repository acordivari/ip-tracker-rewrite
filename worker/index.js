import { identify, agentById } from '../src/agents/detect.js';
import { verifyAgent } from '../src/agents/verify.js';
import { AgentCounter } from './counter.js';

export { AgentCounter };

const STATS_PATH = '/api/agent-stats';

// One shared counter instance — this is a per-site tally, not a per-user one.
const COUNTER_KEY = 'global';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const counter = env.AGENT_COUNTER.getByName(COUNTER_KEY);

    if (url.pathname === STATS_PATH) {
      return statsResponse(await counter.stats());
    }

    const agent = identify(request.headers.get('user-agent'));
    if (agent) {
      // Recording happens off the response path: verifyAgent may need to fetch a
      // vendor's IP feed, and a crawler should never wait on our bookkeeping.
      ctx.waitUntil(
        record(counter, agent, request, url).catch((err) =>
          console.error('Failed to record crawl:', err)
        )
      );
    }

    return env.ASSETS.fetch(request);
  },
};

async function record(counter, agent, request, url) {
  const status = await verifyAgent(
    agent,
    request.headers.get('cf-connecting-ip') ?? ''
  );

  await counter.record({
    botId: agent.id,
    status,
    path: url.pathname,
    at: new Date().toISOString(),
  });
}

function statsResponse({ totals, recent, since }) {
  const byVendor = new Map();
  const byPurpose = new Map();

  const bots = totals.map((row) => {
    // A row can outlive its registry entry if an agent is renamed or removed.
    const agent = agentById(row.bot_id);
    const vendor = agent?.vendor ?? 'Unknown';
    const purpose = agent?.purpose ?? 'unknown';

    byVendor.set(vendor, (byVendor.get(vendor) ?? 0) + row.count);
    byPurpose.set(purpose, (byPurpose.get(purpose) ?? 0) + row.count);

    return {
      id: row.bot_id,
      product: agent?.product ?? row.bot_id,
      vendor,
      purpose,
      count: row.count,
      verified: row.verified,
      spoofed: row.spoofed,
      lastSeen: row.last_seen,
    };
  });

  const body = {
    total: bots.reduce((sum, bot) => sum + bot.count, 0),
    since,
    bots,
    byVendor: [...byVendor]
      .map(([vendor, count]) => ({ vendor, count }))
      .sort((a, b) => b.count - a.count),
    byPurpose: Object.fromEntries(byPurpose),
    recent: recent.map((row) => {
      const agent = agentById(row.bot_id);
      return {
        product: agent?.product ?? row.bot_id,
        vendor: agent?.vendor ?? 'Unknown',
        purpose: agent?.purpose ?? 'unknown',
        status: row.status,
        path: row.path,
        at: row.at,
      };
    }),
  };

  return Response.json(body, {
    headers: {
      // Short cache: the page polls this, and a crawl is not urgent news.
      'cache-control': 'public, max-age=30',
    },
  });
}
