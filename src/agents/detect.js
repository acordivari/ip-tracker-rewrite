// Identifies AI agents from a User-Agent string.
//
// This module is deliberately dependency-free and environment-agnostic: it runs
// unchanged in a Cloudflare Worker, a Node server, or a test. Nothing here
// touches the network or the DOM.
//
// A User-Agent is a self-reported string and trivially spoofable, so `identify`
// only tells you what a request *claims* to be. Proving the claim requires
// matching the source IP against the vendor's published ranges — see verify.js.

// Vendors split their crawlers by purpose, and the distinction is the whole
// point of the breakdown we show: "training" means the fetch may feed a
// foundation model, "search" means it builds an index used to cite you, and
// "user-triggered" means a human asked an assistant to open this page right now.
export const PURPOSE = {
  TRAINING: 'training',
  SEARCH: 'search',
  USER: 'user-triggered',
  ADS: 'ads',
};

// Ordered most-specific first: "Claude-SearchBot" must be tested before a
// looser "Claude" style token would swallow it. Tokens are matched
// case-insensitively as substrings, which is how vendors document them — the
// surrounding UA boilerplate and version numbers change without notice.
export const AGENTS = [
  // --- OpenAI ---------------------------------------------------------------
  {
    id: 'oai-searchbot',
    token: 'OAI-SearchBot',
    vendor: 'OpenAI',
    product: 'OAI-SearchBot',
    purpose: PURPOSE.SEARCH,
    ipFeed: 'https://openai.com/searchbot.json',
  },
  {
    id: 'oai-adsbot',
    token: 'OAI-AdsBot',
    vendor: 'OpenAI',
    product: 'OAI-AdsBot',
    purpose: PURPOSE.ADS,
    ipFeed: 'https://openai.com/adsbot.json',
  },
  {
    id: 'chatgpt-user',
    token: 'ChatGPT-User',
    vendor: 'OpenAI',
    product: 'ChatGPT-User',
    purpose: PURPOSE.USER,
    ipFeed: 'https://openai.com/chatgpt-user.json',
  },
  {
    id: 'gptbot',
    token: 'GPTBot',
    vendor: 'OpenAI',
    product: 'GPTBot',
    purpose: PURPOSE.TRAINING,
    ipFeed: 'https://openai.com/gptbot.json',
  },

  // --- Anthropic ------------------------------------------------------------
  // All three share one prefix feed rather than publishing one per crawler.
  {
    id: 'claude-searchbot',
    token: 'Claude-SearchBot',
    vendor: 'Anthropic',
    product: 'Claude-SearchBot',
    purpose: PURPOSE.SEARCH,
    ipFeed: 'https://claude.com/crawling/bots.json',
  },
  {
    id: 'claude-user',
    token: 'Claude-User',
    vendor: 'Anthropic',
    product: 'Claude-User',
    purpose: PURPOSE.USER,
    ipFeed: 'https://claude.com/crawling/bots.json',
  },
  {
    id: 'claudebot',
    token: 'ClaudeBot',
    vendor: 'Anthropic',
    product: 'ClaudeBot',
    purpose: PURPOSE.TRAINING,
    ipFeed: 'https://claude.com/crawling/bots.json',
  },

  // --- Perplexity -----------------------------------------------------------
  {
    id: 'perplexity-user',
    token: 'Perplexity-User',
    vendor: 'Perplexity',
    product: 'Perplexity-User',
    purpose: PURPOSE.USER,
    ipFeed: 'https://www.perplexity.ai/perplexity-user.json',
  },
  {
    id: 'perplexitybot',
    token: 'PerplexityBot',
    vendor: 'Perplexity',
    product: 'PerplexityBot',
    purpose: PURPOSE.SEARCH,
    ipFeed: 'https://www.perplexity.ai/perplexitybot.json',
  },

  // --- Everyone else --------------------------------------------------------
  // No published prefix feed, so these can be named but never proven; they show
  // up in the UI as unverified.
  {
    id: 'meta-externalagent',
    token: 'meta-externalagent',
    vendor: 'Meta',
    product: 'Meta-ExternalAgent',
    purpose: PURPOSE.TRAINING,
  },
  {
    id: 'bytespider',
    token: 'Bytespider',
    vendor: 'ByteDance',
    product: 'Bytespider',
    purpose: PURPOSE.TRAINING,
  },
  {
    id: 'ccbot',
    token: 'CCBot',
    vendor: 'Common Crawl',
    product: 'CCBot',
    purpose: PURPOSE.TRAINING,
  },
  {
    id: 'amazonbot',
    token: 'Amazonbot',
    vendor: 'Amazon',
    product: 'Amazonbot',
    purpose: PURPOSE.SEARCH,
  },
  {
    id: 'duckassistbot',
    token: 'DuckAssistBot',
    vendor: 'DuckDuckGo',
    product: 'DuckAssistBot',
    purpose: PURPOSE.SEARCH,
  },
  {
    id: 'mistralai-user',
    token: 'MistralAI-User',
    vendor: 'Mistral',
    product: 'MistralAI-User',
    purpose: PURPOSE.USER,
  },
  {
    id: 'cohere',
    token: 'cohere-ai',
    vendor: 'Cohere',
    product: 'cohere-ai',
    purpose: PURPOSE.TRAINING,
  },
  {
    id: 'applebot',
    token: 'Applebot',
    vendor: 'Apple',
    product: 'Applebot',
    purpose: PURPOSE.SEARCH,
  },
];

const BY_ID = new Map(AGENTS.map((agent) => [agent.id, agent]));

export function agentById(id) {
  return BY_ID.get(id) ?? null;
}

// Returns the matching agent descriptor, or null for ordinary traffic.
export function identify(userAgent) {
  if (!userAgent) return null;

  const haystack = userAgent.toLowerCase();
  return (
    AGENTS.find((agent) => haystack.includes(agent.token.toLowerCase())) ?? null
  );
}
