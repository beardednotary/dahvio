// Vercel Edge Function — deploys automatically with the rest of the site.
// No separate service, no separate account: this file living at /api/
// is all Vercel needs to route GET /api/local-schema-helper-check-visibility to it.
//
// Why this needs a backend at all: robots.txt and arbitrary page HTML aren't
// readable from client-side JS on a different origin (no CORS headers on most
// robots.txt files), so the fetch has to happen server-side. This does exactly
// two fetches per request, both to the URL the visitor supplied, and returns a
// JSON report. No database, no accounts, no LLM calls, nothing stored.

export const config = { runtime: 'edge' };

const BOTS = [
  { token: 'GPTBot', label: 'OpenAI — GPTBot (ChatGPT training/browsing)' },
  { token: 'OAI-SearchBot', label: 'OpenAI — Search (ChatGPT search results)' },
  { token: 'ChatGPT-User', label: 'OpenAI — ChatGPT (user-triggered browsing)' },
  { token: 'ClaudeBot', label: 'Anthropic — ClaudeBot' },
  { token: 'Claude-Web', label: 'Anthropic — Claude (user-triggered browsing)' },
  { token: 'PerplexityBot', label: 'Perplexity — crawler' },
  { token: 'Perplexity-User', label: 'Perplexity — user-triggered browsing' },
  { token: 'Google-Extended', label: 'Google — Gemini & AI Overviews training' },
  { token: 'Googlebot', label: 'Google Search (for comparison)' },
  { token: 'Bingbot', label: 'Bing / Microsoft Copilot' },
  { token: 'CCBot', label: 'Common Crawl (feeds many third-party LLMs)' },
  { token: 'Applebot-Extended', label: 'Apple Intelligence' },
  { token: 'Amazonbot', label: 'Amazon (Alexa / AI features)' },
  { token: 'Bytespider', label: 'ByteDance (TikTok / Doubao AI)' }
];

const FETCH_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 3_000_000;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

function normalizeUrl(raw) {
  let value = (raw || '').trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = 'https://' + value;

  let parsed;
  try {
    parsed = new URL(value);
  } catch (err) {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase();
  const blocked = ['localhost', '127.0.0.1', '0.0.0.0', '::1'];
  const isPrivate =
    blocked.includes(host) ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host);

  if (isPrivate) return null;

  return parsed;
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'LocalSchemaHelper-AIVisibilityChecker/1.0 (+https://dahvio.com/local-schema-helper/ai-visibility-checker)' }
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;

  text.split(/\r?\n/).forEach(raw => {
    const line = raw.split('#')[0].trim();
    if (!line) return;
    const idx = line.indexOf(':');
    if (idx === -1) return;

    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === 'allow' || field === 'disallow') {
      if (!current) {
        current = { agents: ['*'], rules: [] };
        groups.push(current);
      }
      current.rules.push({ type: field, path: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  });

  return groups;
}

function statusForBot(groups, token) {
  const wanted = token.toLowerCase();
  let group = groups.find(g => g.agents.includes(wanted));
  if (!group) group = groups.find(g => g.agents.includes('*'));
  if (!group) return 'allowed'; // no robots.txt guidance for this bot at all

  let best = null;
  for (const rule of group.rules) {
    if (rule.path === '') continue; // an empty Disallow means "disallow nothing"
    if ('/'.startsWith(rule.path) || rule.path === '/') {
      if (!best || rule.path.length > best.path.length) best = rule;
    }
  }
  if (!best) return 'allowed';
  return best.type === 'disallow' ? 'blocked' : 'allowed';
}

function collectJsonLdTypes(node, list) {
  if (!node) return;
  if (Array.isArray(node)) { node.forEach(item => collectJsonLdTypes(item, list)); return; }
  if (typeof node !== 'object') return;
  const type = node['@type'];
  if (Array.isArray(type)) type.forEach(t => list.push(String(t)));
  else if (type) list.push(String(type));
  if (node['@graph']) collectJsonLdTypes(node['@graph'], list);
  Object.values(node).forEach(v => { if (typeof v === 'object') collectJsonLdTypes(v, list); });
}

function extractPageSignals(html) {
  const ldScripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const types = [];
  let validJsonLd = 0;

  ldScripts.forEach(match => {
    try {
      const json = JSON.parse(match[1].trim());
      collectJsonLdTypes(json, types);
      validJsonLd += 1;
    } catch (err) {
      // invalid JSON-LD block — counted as present but not valid
    }
  });

  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  const hasSubheadings = /<h2[\s>]/i.test(html);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const hasDescription = /<meta[^>]+name=["']description["'][^>]*>/i.test(html);

  return {
    structuredDataBlocks: ldScripts.length,
    structuredDataValidBlocks: validJsonLd,
    structuredDataTypes: [...new Set(types)],
    h1Count,
    hasSubheadings,
    hasTitle: !!titleMatch && !!titleMatch[1].trim(),
    hasDescription
  };
}

export default async function handler(request) {
  const requestUrl = new URL(request.url);
  const target = normalizeUrl(requestUrl.searchParams.get('url'));

  if (!target) {
    return jsonResponse({ error: 'Enter a valid public website address, e.g. yourbusiness.com' }, 400);
  }

  const origin = `${target.protocol}//${target.hostname}`;
  const result = {
    checkedUrl: target.toString(),
    origin,
    robots: { fetched: false, bots: [] },
    page: { fetched: false }
  };

  // --- robots.txt ---
  try {
    const res = await fetchWithTimeout(`${origin}/robots.txt`, FETCH_TIMEOUT_MS);
    if (res.ok) {
      const text = (await res.text()).slice(0, 200_000);
      const groups = parseRobots(text);
      result.robots.fetched = true;
      result.robots.bots = BOTS.map(bot => ({
        name: bot.label,
        token: bot.token,
        status: statusForBot(groups, bot.token)
      }));
    } else {
      // No robots.txt (404 etc.) means no restrictions — everything is allowed.
      result.robots.fetched = true;
      result.robots.missing = true;
      result.robots.bots = BOTS.map(bot => ({ name: bot.label, token: bot.token, status: 'allowed' }));
    }
  } catch (err) {
    result.robots.error = 'Could not fetch robots.txt (timed out or unreachable).';
  }

  // --- page itself ---
  try {
    const res = await fetchWithTimeout(target.toString(), FETCH_TIMEOUT_MS);
    const lengthHeader = Number(res.headers.get('content-length') || 0);

    if (lengthHeader && lengthHeader > MAX_HTML_BYTES) {
      result.page.error = 'Page is too large to analyze in this checker.';
    } else if (res.ok) {
      const html = (await res.text()).slice(0, MAX_HTML_BYTES);
      result.page.fetched = true;
      result.page.status = res.status;
      Object.assign(result.page, extractPageSignals(html));
    } else {
      result.page.error = `Page responded with HTTP ${res.status}.`;
    }
  } catch (err) {
    result.page.error = 'Could not fetch the page (timed out or unreachable).';
  }

  return jsonResponse(result);
}
