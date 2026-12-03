import { describe, expect, it } from 'vitest';
import {
  getChainTvlRankings,
  getProtocolTvl,
  getStablecoinDetails,
  InputError,
  listStablecoinsPeg,
  listTopProtocols,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const mockRoutes: Record<string, unknown> = {
  'https://api.llama.fi/protocol/aave': {
    name: 'Aave',
    symbol: 'AAVE',
    category: 'Lending',
    url: 'https://aave.com',
    twitter: 'aave',
    mcap: 4500000000,
    currentChainTvls: {
      Ethereum: 12000000000,
      Arbitrum: 1500000000,
      'Ethereum-borrowed': 6000000000,
      staking: 400000000,
    },
    tvl: [
      { date: 1796169600, totalLiquidityUSD: 13200000000 },
      { date: 1796256000, totalLiquidityUSD: 13500000000 },
    ],
  },
  'https://api.llama.fi/protocols': [
    { name: 'Lido', slug: 'lido', symbol: 'LDO', category: 'Liquid Staking', tvl: 25000000000, change_1d: 1.2, change_7d: 4.5, mcap: 2000000000, chain: 'Ethereum', chains: ['Ethereum', 'Polygon'] },
    { name: 'Aave', slug: 'aave', symbol: 'AAVE', category: 'Lending', tvl: 13500000000, change_1d: -0.5, change_7d: 2.1, mcap: 4500000000, chain: 'Ethereum', chains: ['Ethereum', 'Arbitrum', 'Solana'] },
    { name: 'Raydium', slug: 'raydium', symbol: 'RAY', category: 'Dexs', tvl: 1800000000, change_1d: 3.1, change_7d: 9.2, mcap: 900000000, chain: 'Solana', chains: ['Solana'] },
  ],
  'https://api.llama.fi/v2/chains': [
    { name: 'Ethereum', tokenSymbol: 'ETH', chainId: 1, tvl: 60000000000 },
    { name: 'Solana', tokenSymbol: 'SOL', chainId: null, tvl: 10000000000 },
    { name: 'Arbitrum', tokenSymbol: 'ARB', chainId: 42161, tvl: 4000000000 },
  ],
  'https://stablecoins.llama.fi/stablecoins?includePrices=true': {
    peggedAssets: [
      {
        id: '1',
        name: 'Tether',
        symbol: 'USDT',
        pegType: 'peggedUSD',
        pegMechanism: 'fiat-backed',
        price: 1.0002,
        circulating: { peggedUSD: 170000000000 },
        circulatingPrevDay: { peggedUSD: 169500000000 },
        circulatingPrevWeek: { peggedUSD: 168000000000 },
        chains: ['Ethereum', 'Tron', 'Solana'],
      },
      {
        id: '2',
        name: 'USD Coin',
        symbol: 'USDC',
        pegType: 'peggedUSD',
        pegMechanism: 'fiat-backed',
        price: 0.9999,
        circulating: { peggedUSD: 60000000000 },
        circulatingPrevDay: { peggedUSD: 60100000000 },
        circulatingPrevWeek: { peggedUSD: 59000000000 },
        chains: ['Ethereum', 'Solana', 'Base'],
      },
      {
        id: '50',
        name: 'EURC',
        symbol: 'EURC',
        pegType: 'peggedEUR',
        pegMechanism: 'fiat-backed',
        price: 1.08,
        circulating: { peggedEUR: 200000000 },
        circulatingPrevDay: { peggedEUR: 198000000 },
        circulatingPrevWeek: { peggedEUR: 195000000 },
        chains: ['Ethereum', 'Base'],
      },
    ],
  },
  'https://stablecoins.llama.fi/stablecoin/1': {
    id: '1',
    name: 'Tether',
    symbol: 'USDT',
    pegType: 'peggedUSD',
    pegMechanism: 'fiat-backed',
    price: 1.0002,
    url: 'https://tether.to/',
    twitter: 'Tether_to',
    description: 'USD pegged fiat-backed stablecoin.',
    currentChainBalances: {
      Ethereum: { peggedUSD: 85000000000 },
      Tron: { peggedUSD: 75000000000 },
      Solana: { peggedUSD: 10000000000 },
    },
  },
};

const mockFetch: FetchText = async (url) => {
  const hit = mockRoutes[url];
  if (!hit) throw new Error(`HTTP 404 for ${url}`);
  return JSON.stringify(hit);
};

describe('defillama-tvl-stablecoins-mcp', () => {
  it('getProtocolTvl returns TVL, top chains, and extensions', async () => {
    const res = await getProtocolTvl(mockFetch, { protocol: 'aave' });
    expect(res.name).toBe('Aave');
    expect(res.tvlUsd).toBe(13500000000);
    expect(res.activeChainCount).toBe(2);
    expect((res.topChains as any[])[0].chain).toBe('Ethereum');
    expect((res.extensions as any)['Ethereum-borrowed']).toBe(6000000000);
  });

  it('getProtocolTvl rejects invalid slug characters', async () => {
    await expect(getProtocolTvl(mockFetch, { protocol: '../bad slug!' })).rejects.toThrow(InputError);
  });

  it('listTopProtocols ranks protocols by TVL', async () => {
    const res = await listTopProtocols(mockFetch, { limit: 2 });
    expect((res.protocols as any[]).length).toBe(2);
    expect((res.protocols as any[])[0].name).toBe('Lido');
  });

  it('listTopProtocols filters by category and chain', async () => {
    const res = await listTopProtocols(mockFetch, { category: 'Lending', chain: 'Solana' });
    expect(res.totalMatched).toBe(1);
    expect((res.protocols as any[])[0].slug).toBe('aave');
  });

  it('getChainTvlRankings calculates share percentages', async () => {
    const res = await getChainTvlRankings(mockFetch, { limit: 3 });
    expect(res.totalChainsMatched).toBe(3);
    expect((res.chains as any[])[0].name).toBe('Ethereum');
    expect((res.chains as any[])[0].sharePct).toBeCloseTo(81.08, 1);
  });

  it('getChainTvlRankings supports symbol substring search', async () => {
    const res = await getChainTvlRankings(mockFetch, { query: 'SOL' });
    expect(res.totalChainsMatched).toBe(1);
    expect((res.chains as any[])[0].name).toBe('Solana');
  });

  it('listStablecoinsPeg computes peg deviation in basis points', async () => {
    const res = await listStablecoinsPeg(mockFetch, { limit: 5 });
    const usdt = (res.stablecoins as any[])[0];
    expect(usdt.symbol).toBe('USDT');
    expect(usdt.pegDeviationBps).toBe(2);
  });

  it('listStablecoinsPeg filters by peg_type', async () => {
    const res = await listStablecoinsPeg(mockFetch, { peg_type: 'peggedEUR' });
    expect(res.totalStablecoinsMatched).toBe(1);
    expect((res.stablecoins as any[])[0].symbol).toBe('EURC');
  });

  it('getStablecoinDetails resolves numeric ID directly', async () => {
    const res = await getStablecoinDetails(mockFetch, { stablecoin: '1' });
    expect(res.symbol).toBe('USDT');
    expect(res.totalCirculatingUsd).toBe(170000000000);
    expect((res.topChains as any[])[0].chain).toBe('Ethereum');
  });

  it('getStablecoinDetails resolves symbol lookup to numeric ID', async () => {
    const res = await getStablecoinDetails(mockFetch, { stablecoin: 'USDT' });
    expect(res.id).toBe('1');
    expect(res.activeChainCount).toBe(3);
  });

  it('normalizeProtocolVersion clamps future 2026-07-28 header down to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
