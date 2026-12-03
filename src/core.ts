// Core business logic for DeFiLlama TVL and stablecoins intelligence.
import type { FetchText } from './types.js';

export const REPO = 'defillama-tvl-stablecoins-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

const LLAMA_API = 'https://api.llama.fi';
const STABLE_API = 'https://stablecoins.llama.fi';

export class InputError extends Error {}

function cleanSlug(raw: string, label: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) throw new InputError(`${label} is required.`);
  if (!/^[a-z0-9._-]+$/.test(s)) {
    throw new InputError(`${label} "${raw}" contains unsupported characters. Use lowercase letters, digits, hyphens, dots, or underscores.`);
  }
  return s;
}

function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return 'n/a';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function parseJson<T>(raw: string, context: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Invalid JSON from DeFiLlama (${context}).`);
  }
}

function sumPegged(obj: Record<string, number> | undefined): number {
  if (!obj || typeof obj !== 'object') return 0;
  return Object.values(obj).reduce((acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0), 0);
}

const EXTRA_SUFFIX_RE = /-(borrowed|staking|pool2|vesting|treasury|offers|dcAndLsOverlap)$/i;
const EXTRA_KEYS = new Set(['borrowed', 'staking', 'pool2', 'vesting', 'treasury', 'offers', 'dcAndLsOverlap']);

export async function getProtocolTvl(
  fetchText: FetchText,
  args: { protocol: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const slug = cleanSlug(args.protocol, 'protocol');
  const raw = await fetchText(`${LLAMA_API}/protocol/${encodeURIComponent(slug)}`, { cacheTtl: 300 });
  const data = parseJson<Record<string, any>>(raw, `protocol/${slug}`);

  const currentChainTvls: Record<string, number> = data.currentChainTvls ?? {};
  const chainBreakdown: Array<{ chain: string; tvlUsd: number }> = [];
  const extensions: Record<string, number> = {};

  for (const [k, v] of Object.entries(currentChainTvls)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (EXTRA_KEYS.has(k) || EXTRA_SUFFIX_RE.test(k)) {
      extensions[k] = Math.round(v);
    } else {
      chainBreakdown.push({ chain: k, tvlUsd: Math.round(v) });
    }
  }
  chainBreakdown.sort((a, b) => b.tvlUsd - a.tvlUsd);

  const tvlHistory = Array.isArray(data.tvl) ? data.tvl : [];
  const latestEntry = tvlHistory.length > 0 ? tvlHistory[tvlHistory.length - 1] : null;
  const totalTvl =
    typeof latestEntry?.totalLiquidityUSD === 'number'
      ? latestEntry.totalLiquidityUSD
      : chainBreakdown.reduce((sum, c) => sum + c.tvlUsd, 0);

  const recent7d = tvlHistory.slice(-7).map((pt: any) => ({
    date: typeof pt.date === 'number' ? new Date(pt.date * 1000).toISOString().slice(0, 10) : String(pt.date),
    tvlUsd: Math.round(Number(pt.totalLiquidityUSD ?? 0)),
  }));

  const topChain = chainBreakdown[0];
  const summary = `${data.name ?? slug} (${data.symbol ?? 'n/a'}) TVL is ${fmtUsd(totalTvl)} across ${chainBreakdown.length} active chains${topChain ? ` (largest: ${topChain.chain} at ${fmtUsd(topChain.tvlUsd)})` : ''}.`;

  return {
    summary,
    slug,
    name: data.name ?? slug,
    symbol: data.symbol ?? null,
    category: data.category ?? null,
    url: data.url ?? null,
    twitter: data.twitter ?? null,
    mcapUsd: typeof data.mcap === 'number' ? Math.round(data.mcap) : null,
    tvlUsd: Math.round(totalTvl),
    activeChainCount: chainBreakdown.length,
    topChains: chainBreakdown.slice(0, 15),
    extensions,
    recent7dTvl: recent7d,
  };
}

export async function listTopProtocols(
  fetchText: FetchText,
  args: { category?: string; chain?: string; limit?: number }
): Promise<Record<string, unknown> & { summary: string }> {
  const limit = Math.min(Math.max(args.limit ?? 20, 1), 100);
  const catFilter = args.category?.trim().toLowerCase() || '';
  const chainFilter = args.chain?.trim().toLowerCase() || '';

  const raw = await fetchText(`${LLAMA_API}/protocols`, { cacheTtl: 300 });
  const list = parseJson<Array<Record<string, any>>>(raw, 'protocols');

  let filtered = list.filter((p) => typeof p.tvl === 'number' && p.tvl > 0);
  if (catFilter) {
    filtered = filtered.filter((p) => String(p.category ?? '').toLowerCase().includes(catFilter));
  }
  if (chainFilter) {
    filtered = filtered.filter(
      (p) =>
        String(p.chain ?? '').toLowerCase() === chainFilter ||
        (Array.isArray(p.chains) && p.chains.some((c: string) => String(c).toLowerCase() === chainFilter))
    );
  }

  filtered.sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
  const sliced = filtered.slice(0, limit).map((p, idx) => ({
    rank: idx + 1,
    slug: p.slug ?? null,
    name: p.name ?? null,
    symbol: p.symbol ?? null,
    category: p.category ?? null,
    tvlUsd: Math.round(p.tvl),
    change1dPct: typeof p.change_1d === 'number' ? Number(p.change_1d.toFixed(2)) : null,
    change7dPct: typeof p.change_7d === 'number' ? Number(p.change_7d.toFixed(2)) : null,
    mcapUsd: typeof p.mcap === 'number' ? Math.round(p.mcap) : null,
    chainsCount: Array.isArray(p.chains) ? p.chains.length : 0,
  }));

  const leader = sliced[0];
  const filterNote = [catFilter && `category "${args.category}"`, chainFilter && `chain "${args.chain}"`]
    .filter(Boolean)
    .join(', ');
  const summary = leader
    ? `Returned top ${sliced.length} of ${filtered.length} protocols${filterNote ? ` (${filterNote})` : ''}. #1 is ${leader.name} at ${fmtUsd(leader.tvlUsd)}.`
    : `No protocols matched${filterNote ? ` (${filterNote})` : ''}.`;

  return {
    summary,
    totalMatched: filtered.length,
    filters: { category: args.category ?? null, chain: args.chain ?? null },
    protocols: sliced,
  };
}

export async function getChainTvlRankings(
  fetchText: FetchText,
  args: { query?: string; limit?: number }
): Promise<Record<string, unknown> & { summary: string }> {
  const limit = Math.min(Math.max(args.limit ?? 25, 1), 100);
  const q = args.query?.trim().toLowerCase() || '';

  const raw = await fetchText(`${LLAMA_API}/v2/chains`, { cacheTtl: 300 });
  const chains = parseJson<Array<Record<string, any>>>(raw, 'v2/chains');

  let filtered = chains.filter((c) => typeof c.tvl === 'number' && c.tvl >= 0);
  if (q) {
    filtered = filtered.filter(
      (c) =>
        String(c.name ?? '').toLowerCase().includes(q) ||
        String(c.tokenSymbol ?? '').toLowerCase().includes(q)
    );
  }
  filtered.sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));

  const totalTvl = filtered.reduce((sum, c) => sum + (Number(c.tvl) || 0), 0);
  const ranked = filtered.slice(0, limit).map((c, i) => ({
    rank: i + 1,
    name: c.name,
    tokenSymbol: c.tokenSymbol ?? null,
    chainId: c.chainId ?? null,
    tvlUsd: Math.round(c.tvl),
    sharePct: totalTvl > 0 ? Number(((c.tvl / totalTvl) * 100).toFixed(2)) : 0,
  }));

  const top = ranked[0];
  const summary = top
    ? `Ranked ${ranked.length} of ${filtered.length} chains${q ? ` matching "${args.query}"` : ''}. #1 is ${top.name} with ${fmtUsd(top.tvlUsd)} (${top.sharePct}% share).`
    : `No chains matched "${args.query ?? ''}".`;

  return {
    summary,
    totalChainsMatched: filtered.length,
    combinedTvlUsd: Math.round(totalTvl),
    chains: ranked,
  };
}

export async function listStablecoinsPeg(
  fetchText: FetchText,
  args: { peg_type?: string; limit?: number }
): Promise<Record<string, unknown> & { summary: string }> {
  const limit = Math.min(Math.max(args.limit ?? 20, 1), 100);
  const pegFilter = args.peg_type?.trim().toLowerCase() || '';

  const raw = await fetchText(`${STABLE_API}/stablecoins?includePrices=true`, { cacheTtl: 300 });
  const payload = parseJson<{ peggedAssets?: Array<Record<string, any>> }>(raw, 'stablecoins');
  const assets = Array.isArray(payload.peggedAssets) ? payload.peggedAssets : [];

  let mapped = assets.map((a) => {
    const circ = sumPegged(a.circulating);
    const prevDay = sumPegged(a.circulatingPrevDay);
    const prevWeek = sumPegged(a.circulatingPrevWeek);
    const price = typeof a.price === 'number' && Number.isFinite(a.price) ? a.price : null;
    const isUsdPeg = String(a.pegType ?? '') === 'peggedUSD';
    const pegDeviationBps = isUsdPeg && price != null ? Number(((price - 1) * 10000).toFixed(1)) : null;
    return {
      id: String(a.id ?? ''),
      name: String(a.name ?? ''),
      symbol: String(a.symbol ?? ''),
      pegType: String(a.pegType ?? ''),
      pegMechanism: String(a.pegMechanism ?? ''),
      priceUsd: price != null ? Number(price.toFixed(4)) : null,
      pegDeviationBps,
      circulatingUsd: Math.round(circ),
      change1dPct: prevDay > 0 ? Number((((circ - prevDay) / prevDay) * 100).toFixed(2)) : null,
      change7dPct: prevWeek > 0 ? Number((((circ - prevWeek) / prevWeek) * 100).toFixed(2)) : null,
      chainsCount: Array.isArray(a.chains) ? a.chains.length : 0,
    };
  });

  if (pegFilter) {
    mapped = mapped.filter((a) => a.pegType.toLowerCase().includes(pegFilter));
  }
  mapped.sort((a, b) => b.circulatingUsd - a.circulatingUsd);

  const totalCirc = mapped.reduce((s, a) => s + a.circulatingUsd, 0);
  const sliced = mapped.slice(0, limit).map((a, idx) => ({ rank: idx + 1, ...a }));
  const top = sliced[0];
  const summary = top
    ? `Listed top ${sliced.length} of ${mapped.length} stablecoins (combined supply ${fmtUsd(totalCirc)}). #1 is ${top.name} (${top.symbol}) at ${fmtUsd(top.circulatingUsd)}, price ${top.priceUsd != null ? `$${top.priceUsd}` : 'n/a'}.`
    : `No stablecoins matched peg filter "${args.peg_type ?? ''}".`;

  return {
    summary,
    totalStablecoinsMatched: mapped.length,
    combinedCirculatingUsd: totalCirc,
    stablecoins: sliced,
  };
}

export async function getStablecoinDetails(
  fetchText: FetchText,
  args: { stablecoin: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const input = args.stablecoin.trim();
  if (!input) throw new InputError('stablecoin ID or symbol is required (e.g. "1", "USDT", "USDC").');

  let assetId = input;
  if (!/^\d+$/.test(input)) {
    const rawList = await fetchText(`${STABLE_API}/stablecoins?includePrices=true`, { cacheTtl: 300 });
    const payload = parseJson<{ peggedAssets?: Array<Record<string, any>> }>(rawList, 'stablecoins lookup');
    const assets = Array.isArray(payload.peggedAssets) ? payload.peggedAssets : [];
    const needle = input.toLowerCase();
    const match =
      assets.find((a) => String(a.symbol ?? '').toLowerCase() === needle) ??
      assets.find((a) => String(a.name ?? '').toLowerCase() === needle) ??
      assets.find((a) => String(a.name ?? '').toLowerCase().includes(needle));
    if (!match) {
      throw new InputError(`Stablecoin "${input}" not found on DeFiLlama.`);
    }
    assetId = String(match.id);
  }

  const raw = await fetchText(`${STABLE_API}/stablecoin/${encodeURIComponent(assetId)}`, { cacheTtl: 300 });
  const data = parseJson<Record<string, any>>(raw, `stablecoin/${assetId}`);

  const chainBalancesObj: Record<string, Record<string, number>> = data.currentChainBalances ?? {};
  const chainDistribution = Object.entries(chainBalancesObj)
    .map(([chain, balances]) => ({
      chain,
      circulatingUsd: Math.round(sumPegged(balances)),
    }))
    .filter((c) => c.circulatingUsd > 0)
    .sort((a, b) => b.circulatingUsd - a.circulatingUsd);

  const totalCirc = chainDistribution.reduce((s, c) => s + c.circulatingUsd, 0);
  const price = typeof data.price === 'number' && Number.isFinite(data.price) ? Number(data.price.toFixed(4)) : null;
  const topChain = chainDistribution[0];

  const summary = `${data.name ?? assetId} (${data.symbol ?? 'n/a'}) is a ${data.pegMechanism ?? 'stablecoin'} (${data.pegType ?? 'n/a'}) with ${fmtUsd(totalCirc)} across ${chainDistribution.length} chains${topChain ? ` (top chain: ${topChain.chain} at ${fmtUsd(topChain.circulatingUsd)})` : ''}.`;

  return {
    summary,
    id: String(data.id ?? assetId),
    name: data.name ?? null,
    symbol: data.symbol ?? null,
    pegType: data.pegType ?? null,
    pegMechanism: data.pegMechanism ?? null,
    priceUsd: price,
    url: data.url ?? null,
    twitter: data.twitter ?? null,
    description: typeof data.description === 'string' ? data.description.slice(0, 500) : null,
    totalCirculatingUsd: totalCirc,
    activeChainCount: chainDistribution.length,
    topChains: chainDistribution.slice(0, 15),
  };
}
