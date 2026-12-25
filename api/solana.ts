const SOLANA_RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana-rpc.publicnode.com',
  'https://rpc.ankr.com/solana',
];

const KNOWN_MINTS: Record<string, { symbol: string; name: string; fallbackUsd?: number }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', fallbackUsd: 1 },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD', fallbackUsd: 1 },
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', name: 'Wrapped SOL' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade SOL' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL' },
};

async function solanaRpc<T = any>(method: string, params: unknown[]): Promise<T> {
  let lastErr: Error | null = null;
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
      lastErr = err as Error;
    }
  }
  throw lastErr || new Error('All Solana RPC endpoints failed');
}

async function fetchSolPrice(): Promise<number> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd'
    );
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.solana?.usd === 'number') return data.solana.usd;
    }
  } catch {
    // try fallback
  }
  try {
    const res = await fetch('https://api.coinbase.com/v2/prices/SOL-USD/spot');
    if (res.ok) {
      const data = await res.json();
      const p = parseFloat(data?.data?.amount);
      if (!isNaN(p) && p > 0) return p;
    }
  } catch {
    // fallback below
  }
  return 170;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await request.json();
    const wallets: { address: string; label: string }[] = Array.isArray(body?.wallets)
      ? body.wallets
      : [];

    const solUsdPrice = await fetchSolPrice();

    const results = await Promise.all(
      wallets.map(async (w) => {
        try {
          const [balRes, splRes, spl2022Res] = await Promise.all([
            solanaRpc<{ value: number }>('getBalance', [w.address]),
            solanaRpc<{ value: any[] }>('getTokenAccountsByOwner', [
              w.address,
              { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
              { encoding: 'jsonParsed' },
            ]),
            solanaRpc<{ value: any[] }>('getTokenAccountsByOwner', [
              w.address,
              { programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
              { encoding: 'jsonParsed' },
            ]).catch(() => ({ value: [] })),
          ]);

          const solBalance = (balRes?.value ?? 0) / 1e9;
          const allAccounts = [...(splRes?.value ?? []), ...(spl2022Res?.value ?? [])];
          const tokens: any[] = [];

          for (const acc of allAccounts) {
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
            ok: true,
            wallet: {
              address: w.address,
              label: w.label,
              network: 'solana',
              solBalance,
              tokens,
              totalUsd: solBalance * solUsdPrice + tokensUsd,
              recentTxCount: 0,
              lastUpdated: new Date().toISOString(),
            },
          };
        } catch (err: any) {
          return {
            ok: false,
            address: w.address,
            error: err?.message || 'RPC unavailable',
          };
        }
      })
    );

    return new Response(JSON.stringify({ solUsdPrice, results }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
      },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Bad request' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
