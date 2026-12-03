// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getChainTvlRankings,
  getProtocolTvl,
  getStablecoinDetails,
  InputError,
  listStablecoinsPeg,
  listTopProtocols,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'defillama-tvl-stablecoins',
  metaDescription:
    'Live DeFiLlama protocol TVL, chain rankings, stablecoin peg monitoring, and circulating supply intelligence over MCP.',
  intro:
    'Live DeFiLlama protocol TVL, blockchain rankings, and stablecoin peg analytics for treasury, risk, and DeFi research teams.',
};

export const TOOL_INFO = [
  {
    name: 'get_protocol_tvl',
    blurb: 'Fetch current TVL, per-chain breakdown, market cap, and 7-day trend for a DeFi protocol slug.',
  },
  {
    name: 'list_top_protocols',
    blurb: 'Rank top DeFi protocols by Total Value Locked with optional category or chain filters.',
  },
  {
    name: 'get_chain_tvl_rankings',
    blurb: 'Rank blockchain networks by TVL and market share with optional name or symbol filtering.',
  },
  {
    name: 'list_stablecoins_peg',
    blurb: 'List top stablecoins by circulating supply with live USD price, peg deviation in bps, and 1d/7d supply changes.',
  },
  {
    name: 'get_stablecoin_details',
    blurb: 'Retrieve stablecoin peg mechanism, live price, total supply, and chain distribution by ID or symbol.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream DeFiLlama API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_protocol_tvl',
    {
      title: 'Get DeFi protocol TVL and chain breakdown',
      description: 'Fetch live Total Value Locked, per-chain TVL breakdown, market cap, and 7-day TVL history for a DeFiLlama protocol slug.',
      inputSchema: {
        protocol: z.string().min(1).describe('DeFiLlama protocol slug (e.g. "aave", "lido", "uniswap", "makerdao").'),
      },
      annotations: { title: 'Get DeFi protocol TVL and chain breakdown', ...RO },
    },
    wrap((a: any) => getProtocolTvl(fetchText, a))
  );

  server.registerTool(
    'list_top_protocols',
    {
      title: 'List top DeFi protocols by TVL',
      description: 'List top DeFi protocols ranked by TVL, optionally filtered by category (e.g. "Lending", "Dexs") or chain (e.g. "Ethereum", "Solana").',
      inputSchema: {
        category: z.string().optional().describe('Optional category substring filter (e.g. "Lending", "Liquid Staking", "Dexs").'),
        chain: z.string().optional().describe('Optional chain name filter (e.g. "Ethereum", "Solana", "Arbitrum").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum protocols to return (default 20).'),
      },
      annotations: { title: 'List top DeFi protocols by TVL', ...RO },
    },
    wrap((a: any) => listTopProtocols(fetchText, a))
  );

  server.registerTool(
    'get_chain_tvl_rankings',
    {
      title: 'Get blockchain TVL rankings',
      description: 'Rank blockchain networks by Total Value Locked and percentage share across DeFi.',
      inputSchema: {
        query: z.string().optional().describe('Optional chain name or native token symbol filter (e.g. "Ethereum", "SOL", "Base").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum chains to return (default 25).'),
      },
      annotations: { title: 'Get blockchain TVL rankings', ...RO },
    },
    wrap((a: any) => getChainTvlRankings(fetchText, a))
  );

  server.registerTool(
    'list_stablecoins_peg',
    {
      title: 'List stablecoins supply and peg health',
      description: 'List top stablecoins by circulating supply with live USD prices, peg deviation in basis points, and 24h/7d supply trends.',
      inputSchema: {
        peg_type: z.string().optional().describe('Optional peg type filter (e.g. "peggedUSD", "peggedEUR").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum stablecoins to return (default 20).'),
      },
      annotations: { title: 'List stablecoins supply and peg health', ...RO },
    },
    wrap((a: any) => listStablecoinsPeg(fetchText, a))
  );

  server.registerTool(
    'get_stablecoin_details',
    {
      title: 'Get stablecoin details and chain distribution',
      description: 'Fetch detailed peg mechanism, live price, circulating supply, and per-chain breakdown for a stablecoin by DeFiLlama ID or symbol.',
      inputSchema: {
        stablecoin: z.string().min(1).describe('DeFiLlama stablecoin numeric ID (e.g. "1") or symbol/name (e.g. "USDT", "USDC", "DAI").'),
      },
      annotations: { title: 'Get stablecoin details and chain distribution', ...RO },
    },
    wrap((a: any) => getStablecoinDetails(fetchText, a))
  );

  return server;
}
