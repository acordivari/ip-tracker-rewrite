// Proves (or fails to prove) that a request claiming to be an AI crawler
// actually came from that vendor.
//
// A User-Agent header is just text — `curl -A GPTBot` is enough to forge one.
// OpenAI, Anthropic, and Perplexity each publish the IP prefixes their crawlers
// egress from, so the check is: does the UA name a known agent, and did the
// request arrive from one of that vendor's published ranges?
//
// Feeds are fetched live rather than vendored into the repo, because vendors
// rotate ranges without warning and a stale hardcoded list silently starts
// reporting real crawlers as fakes.

const FEED_TTL_MS = 6 * 60 * 60 * 1000; // Ranges change on the order of weeks.
const cache = new Map(); // feed URL -> { expires, prefixes }

// --- Address parsing --------------------------------------------------------
// Both families are normalised to BigInt so one comparison path covers each.

function parseIpv4(address) {
  const parts = address.split('.');
  if (parts.length !== 4) return null;

  let value = 0n;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = (value << 8n) | BigInt(octet);
  }
  return value;
}

function parseIpv6(address) {
  // Split on the "::" run-of-zeroes marker, which may appear at most once.
  const halves = address.split('::');
  if (halves.length > 2) return null;

  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  // An embedded IPv4 tail ("::ffff:1.2.3.4") occupies the last two groups.
  const last = tail.length ? tail[tail.length - 1] : head[head.length - 1];
  if (last && last.includes('.')) {
    const embedded = parseIpv4(last);
    if (embedded === null) return null;
    const groups = [
      (embedded >> 16n).toString(16),
      (embedded & 0xffffn).toString(16),
    ];
    if (tail.length) tail.splice(-1, 1, ...groups);
    else head.splice(-1, 1, ...groups);
  }

  const missing = 8 - (head.length + tail.length);
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;

  const groups = [...head, ...Array(missing).fill('0'), ...tail];

  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

// Returns { value, bits } so a v4 address is never matched against a v6 prefix.
export function parseIp(address) {
  if (typeof address !== 'string') return null;

  const trimmed = address.trim();
  if (!trimmed) return null;

  if (trimmed.includes(':')) {
    const value = parseIpv6(trimmed);
    return value === null ? null : { value, bits: 128 };
  }

  const value = parseIpv4(trimmed);
  return value === null ? null : { value, bits: 32 };
}

export function inCidr(address, cidr) {
  const [network, lengthPart] = cidr.split('/');
  const parsedAddress = parseIp(address);
  const parsedNetwork = parseIp(network);
  if (!parsedAddress || !parsedNetwork) return false;
  if (parsedAddress.bits !== parsedNetwork.bits) return false;

  const length = Number(lengthPart);
  if (!Number.isInteger(length) || length < 0 || length > parsedAddress.bits) {
    return false;
  }

  // Zero-length host mask would shift by the full width, so special-case /0.
  const hostBits = BigInt(parsedAddress.bits - length);
  const mask = hostBits === 0n ? ~0n : ~((1n << hostBits) - 1n);
  return (parsedAddress.value & mask) === (parsedNetwork.value & mask);
}

// --- Feeds ------------------------------------------------------------------

async function loadPrefixes(feedUrl) {
  const cached = cache.get(feedUrl);
  if (cached && cached.expires > Date.now()) return cached.prefixes;

  const response = await fetch(feedUrl);
  if (!response.ok) throw new Error(`${feedUrl} responded ${response.status}`);

  const body = await response.json();
  const prefixes = (body.prefixes ?? [])
    .map((entry) => entry.ipv4Prefix ?? entry.ipv6Prefix)
    .filter(Boolean);

  cache.set(feedUrl, { expires: Date.now() + FEED_TTL_MS, prefixes });
  return prefixes;
}

// 'verified'   — UA names this agent and the IP is in the vendor's ranges.
// 'spoofed'    — UA names this agent but the IP is not. Someone is lying.
// 'unverified' — vendor publishes no ranges, so the claim can't be tested.
export async function verifyAgent(agent, ip) {
  if (!agent.ipFeed) return 'unverified';

  try {
    const prefixes = await loadPrefixes(agent.ipFeed);
    return prefixes.some((cidr) => inCidr(ip, cidr)) ? 'verified' : 'spoofed';
  } catch {
    // A feed outage must not turn honest crawlers into accusations of spoofing.
    return 'unverified';
  }
}
