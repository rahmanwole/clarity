import { CryptoWallet, TokenHolding } from '../types/finance';

const isWebRuntime = () =>
  typeof window !== 'undefined' && typeof document !== 'undefined';

export const INITIAL_WALLETS: CryptoWallet[] = [];

const KNOWN_MINTS: Record<string, { symbol: string; name: string; fallbackUsd?: number }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', fallbackUsd: 1 },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD', fallbackUsd: 1 },
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', name: 'Wrapped SOL' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade SOL' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL' },
};

const SOLANA_RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
];

async function solanaRpc<T = any>(method: string, params: unknown[]): Promise<T> {
  let lastError: Error | null = null;
  for (const endpoint of SOLANA_RPCS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || 'RPC error');
      return json.result as T;
    } catch (err) {
      lastError = err as Error;
    }
  }
  throw lastError || new Error('Unable to reach Solana RPC');
}

export async function fetchSolUsdPrice(): Promise<number> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd'
    );
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.solana?.usd === 'number') return data.solana.usd;
    }
  } catch {
    // Fallback below
  }
  return 170;
}

export async function fetchSolanaWallet(
  existing: CryptoWallet,
  solUsdPrice: number
): Promise<CryptoWallet> {
  try {
    const [balRes, splRes, spl2022Res] = await Promise.all([
      solanaRpc<{ value: number }>('getBalance', [existing.address]),
      solanaRpc<{ value: any[] }>('getTokenAccountsByOwner', [
        existing.address,
        { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
        { encoding: 'jsonParsed' },
      ]),
      solanaRpc<{ value: any[] }>('getTokenAccountsByOwner', [
        existing.address,
        { programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
        { encoding: 'jsonParsed' },
      ]).catch(() => ({ value: [] })),
    ]);

    const solBalance = (balRes?.value ?? 0) / 1e9;
    const tokens: TokenHolding[] = [];

    for (const acc of [...(splRes?.value ?? []), ...(spl2022Res?.value ?? [])]) {
      const info = acc?.account?.data?.parsed?.info;
      const amount = Number(info?.tokenAmount?.uiAmount ?? 0);
      if (!amount || amount <= 0) continue;
      const mint = String(info?.mint ?? '');
      const meta = KNOWN_MINTS[mint];
      const symbol = meta?.symbol ?? `${mint.slice(0, 4)}…`;
      const name = meta?.name ?? 'SPL Token';
      const usdPrice = meta?.symbol === 'wSOL' ? solUsdPrice : meta?.fallbackUsd ?? 0;

      tokens.push({
        mint,
        symbol,
        name,
        amount,
        usdPrice,
        usdValue: amount * usdPrice,
      });
    }

    const tokensUsd = tokens.reduce((sum, t) => sum + t.usdValue, 0);
    return {
      ...existing,
      solBalance,
      tokens,
      totalUsd: solBalance * solUsdPrice + tokensUsd,
      lastUpdated: new Date().toISOString(),
      error: undefined,
    };
  } catch (err: any) {
    // CRITICAL: Preserve previously known balances instead of wiping to 0 on transient error
    return {
      ...existing,
      error: err?.message || 'Sync unavailable',
    };
  }
}

/**
 * Syncs all Solana wallets. On web, routes through the server-side
 * `/api/solana` proxy to avoid browser CORS & RPC limits.
 * Never zeroes out cached balances if an RPC call fails.
 */
export async function syncAllSolanaWallets(
  wallets: CryptoWallet[]
): Promise<{ wallets: CryptoWallet[]; solUsdPrice: number; hadError: boolean }> {
  if (isWebRuntime()) {
    try {
      const res = await fetch('/api/solana', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wallets: wallets.map((w) => ({ address: w.address, label: w.label })),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const solUsdPrice = typeof data?.solUsdPrice === 'number' ? data.solUsdPrice : 170;
      const results: any[] = Array.isArray(data?.results) ? data.results : [];

      let hadError = false;
      const merged = wallets.map((existing) => {
        const match = results.find(
          (r) => (r.ok ? r.wallet?.address : r.address) === existing.address
        );
        if (match?.ok && match.wallet) {
          return { ...match.wallet, error: undefined } as CryptoWallet;
        }
        hadError = true;
        return {
          ...existing,
          error: match?.error || 'Sync failed (showing cached balance)',
        };
      });

      return { wallets: merged, solUsdPrice, hadError };
    } catch (err: any) {
      return {
        wallets: wallets.map((w) => ({
          ...w,
          error: err?.message || 'Offline (showing cached balance)',
        })),
        solUsdPrice: 170,
        hadError: true,
      };
    }
  }

  // Native (Expo Go / iOS): direct RPC
  const solUsdPrice = await fetchSolUsdPrice();
  const updated = await Promise.all(wallets.map((w) => fetchSolanaWallet(w, solUsdPrice)));
  return {
    wallets: updated,
    solUsdPrice,
    hadError: updated.some((w) => Boolean(w.error)),
  };
}

export function isValidSolanaAddress(address: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address.trim());
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 5)}…${address.slice(-4)}`;
}
