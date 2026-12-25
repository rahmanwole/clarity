import { BankTransaction, CryptoWallet } from '../types/finance';
import { isSelfTransfer } from './analytics';

/**
 * Extracts the counterparty name/label from Nigerian bank narrations
 * (AltBank, GTBank, MoMo PSB) so different account formats for the same
 * person can be grouped cleanly.
 */
export function extractCounterparty(tx: BankTransaction): string {
  let s = tx.description.trim();

  // PocketApp outgoing & incoming
  s = s.replace(/^PocketApp (?:Transfer|Fee for transfer) to\s+/i, '');
  s = s.replace(/^Reversal \([^)]*\) for transfer to\s+/i, '');
  s = s.replace(/\s+Sent\s+₦.*$/i, '');
  s = s.replace(/^Credit\s*from\s*\|\s*/i, '');
  s = s.replace(/^Transfer\s+FROM\s+/i, '');
  // AltBank outgoing
  s = s.replace(/^AltBank Transfer from .+? to\s+/i, '');
  // AltBank incoming
  s = s.replace(/^NIP transfer from\s+/i, '');
  s = s.replace(/\.\s*NIP Transfer from.*$/i, '');
  // GTBank outgoing / between customers
  s = s.replace(/^.*?\bOUTWARD TRANSFER TO\s+/i, '');
  s = s.replace(/^.*?\bNIP TRANSFER TO\s+/i, '');
  s = s.replace(/^.*?\bBETWEEN CUSTOMERS\s+FROM\s+.+?\s+TO\s+/i, '');
  s = s.replace(/^.*?\bVIA GTWORLD FROM\s+/i, '');
  // MoMo PSB
  s = s.replace(/^TRF TO\s+/i, '');
  s = s.replace(/^NIP TRF FROM\s+/i, '');
  s = s.replace(/\s*\|.*$/, '');

  // Strip leading bank codes like "FCMB - ", "OPAY - ", "ALT - ", "MONIEMFB - "
  s = s.replace(/^[A-Z0-9]{2,12}\s*-\s*/i, '');
  // Strip trailing long reference numbers (never strip names!)
  s = s.replace(/\b\d{10,}\b/g, '');

  return s.replace(/[,\s]+/g, ' ').trim();
}

const NAME_NOISE_WORDS = new Set([
  // Connectors & banking words
  'to', 'from', 'the', 'via', 'nip', 'trf', 'pos', 'pur', 'posweb', 'web',
  'ltd', 'limited', 'bank', 'mfb', 'microfinance', 'bill', 'payment', 'payments',
  'purchase', 'transaction', 'transactions', 'transfer', 'transfers', 'inward',
  'outward', 'instant', 'nibss', 'customers', 'between', 'sent', 'credit',
  'debit', 'card', 'atm', 'ussd', 'mob', 'uto', 'cash', 'ref', 'frm', 'on',
  'for', 'and', 'with', 'charge', 'charges', 'commission', 'vat', 'stamp',
  'duty', 'sms', 'alert', 'dispense', 'error', 'reversal', 'refund', 'fee',
  'fees', 'levy', 'tax', 'interest', 'bonus', 'daily', 'nigeria', 'nig',
  'lagos', 'lang', 'ng', 'abegapp', 'pocketapp', 'pocket', 'abeg',
  // Bank names
  'sterling', 'gtbank', 'altbank', 'gtworld', 'opay', 'paycom', 'moniemfb',
  'moniepoint', 'palmpay', 'kuda', 'fcmb', 'uba', 'firstbank', 'access',
  'zenith', 'stanbic', 'ibtc', 'wema', 'fidelity', 'keystone', 'momo', 'psb',
]);

function tokenizeName(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !NAME_NOISE_WORDS.has(w));
}

function tokensOverlap(a: string[], b: string[]): number {
  let count = 0;
  for (const ta of a) {
    if (
      b.some(
        (tb) =>
          tb === ta ||
          (ta.length >= 6 && tb.startsWith(ta.slice(0, 6))) ||
          (tb.length >= 6 && ta.startsWith(tb.slice(0, 6)))
      )
    ) {
      count++;
    }
  }
  return count;
}

function matchesDateRange(date: string, startDate?: string, endDate?: string): boolean {
  if (startDate && date < startDate) return false;
  if (endDate && date > endDate) return false;
  return true;
}

/**
 * Checks if `needle` matches a word in `haystackWords`.
 * Short words (<= 3 chars like "pos") MUST match as a whole word (never inside "deposit").
 */
function fuzzyTokenMatch(needle: string, haystackWords: string[]): boolean {
  if (needle.length <= 3) {
    return haystackWords.some((w) => w === needle);
  }
  for (const w of haystackWords) {
    if (w === needle) return true;
    if (needle.length >= 5 && w.includes(needle)) return true;
    if (needle.length >= 5 && w.startsWith(needle.slice(0, 4)) && Math.abs(w.length - needle.length) <= 3) {
      return true;
    }
    // Ordered subsequence check (e.g. "mrkt" matches "market", requires same first char & len >= 4)
    if (needle.length >= 4 && w.length >= needle.length && w[0] === needle[0] && w.length <= needle.length + 5) {
      let ni = 0;
      for (let wi = 0; wi < w.length && ni < needle.length; wi++) {
        if (w[wi] === needle[ni]) ni++;
      }
      if (ni === needle.length) return true;
    }
  }
  return false;
}

function matchesSingleQuery(query: string, hay: string, allowFuzzy = true): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return true;
  // Whole-word check for short single-word queries (e.g. "atm" shouldn't match "atmosphere")
  if (!q.includes(' ') && q.length <= 3) {
    const hayWords = hay.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    return hayWords.includes(q);
  }
  if (hay.includes(q)) return true;
  if (!allowFuzzy) return false;
  const tokens = q.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return false;
  const hayWords = hay.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  return tokens.every((tok) => fuzzyTokenMatch(tok, hayWords));
}

export function executeAITool(
  toolName: string,
  args: Record<string, any>,
  transactions: BankTransaction[],
  wallets: CryptoWallet[],
  ngnPerUsd: number
): Record<string, any> {
  const earliest = transactions[transactions.length - 1]?.date || '';
  const latest = transactions[0]?.date || '';

  // TOOL 1: find_person — clusters all accounts & name orderings of a person across ALL banks
  if (toolName === 'find_person') {
    const queryName = String(args.name || '').trim();
    const startDate = args.start_date ? String(args.start_date) : undefined;
    const endDate = args.end_date ? String(args.end_date) : undefined;
    const includeSelf = Boolean(args.include_self);

    const qTokens = tokenizeName(queryName);
    if (qTokens.length === 0) {
      return { error: 'Please provide a person name to search.' };
    }

    // Pass 1: Find initial transactions matching the query name (exclude pure bank fee/VAT lines)
    const initialMatched = transactions.filter((tx) => {
      if (!includeSelf && isSelfTransfer(tx)) return false;
      if (tx.category === 'Bank Fees') return false;
      if (!matchesDateRange(tx.date, startDate, endDate)) return false;
      const hay = tx.description.toLowerCase();
      return qTokens.every(
        (tok) =>
          hay.includes(tok) ||
          (tok.length >= 7 && hay.includes(tok.slice(0, tok.length - 1)))
      );
    });

    // Cluster initial matches into distinct people (merging reversed/truncated name variants)
    interface PersonCluster {
      canonicalName: string;
      tokenSet: string[];
      variants: Set<string>;
      txs: BankTransaction[];
      txIds: Set<string>;
    }
    const clusters: PersonCluster[] = [];

    for (const tx of initialMatched) {
      const cp = extractCounterparty(tx) || tx.description.slice(0, 48);
      let cpTokens = tokenizeName(cp);
      if (cpTokens.length < qTokens.length) {
        cpTokens = tokenizeName(tx.description);
      }
      // Keep only human-name tokens (preferring tokens that aren't random alphanumeric codes)
      cpTokens = cpTokens.filter((t) => /^[a-z]+$/.test(t));

      let placed = false;
      for (const cl of clusters) {
        const overlap = tokensOverlap(cpTokens, cl.tokenSet);
        const minLen = Math.min(cpTokens.length, cl.tokenSet.length);
        // Same person if they share >= 2 name tokens (name + surname), or all query tokens when query is 2+ words
        if (
          overlap >= 2 ||
          (qTokens.length >= 2 && qTokens.every((qt) => tokensOverlap([qt], cpTokens) > 0 && tokensOverlap([qt], cl.tokenSet) > 0)) ||
          (minLen === 1 && overlap === 1)
        ) {
          cl.txs.push(tx);
          cl.txIds.add(tx.id);
          cl.variants.add(cp);
          for (const t of cpTokens) {
            if (!cl.tokenSet.includes(t)) cl.tokenSet.push(t);
          }
          placed = true;
          break;
        }
      }
      if (!placed) {
        clusters.push({
          canonicalName: cp.slice(0, 48),
          tokenSet: [...cpTokens],
          variants: new Set([cp.slice(0, 48)]),
          txs: [tx],
          txIds: new Set([tx.id]),
        });
      }
    }

    // Pass 2: Name + Surname cross-account expansion (using ONLY core human name tokens!)
    // Only keep tokens appearing in >= 50% of a cluster's initial matches (max 3 tokens)
    const multiTokenClusters = clusters
      .map((cl) => {
        const freq = new Map<string, number>();
        for (const tx of cl.txs) {
          const toks = new Set(
            tokenizeName(extractCounterparty(tx) || tx.description).filter((t) => /^[a-z]+$/.test(t))
          );
          for (const tk of toks) freq.set(tk, (freq.get(tk) || 0) + 1);
        }
        const minFreq = Math.max(1, Math.ceil(cl.txs.length * 0.5));
        const coreTokens = Array.from(freq.entries())
          .filter(([, cnt]) => cnt >= minFreq)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([tk]) => tk);
        return { cl, coreTokens };
      })
      .filter(({ coreTokens }) => coreTokens.length >= 2);

    if (multiTokenClusters.length > 0) {
      for (const tx of transactions) {
        if (!includeSelf && isSelfTransfer(tx)) continue;
        if (tx.category === 'Bank Fees') continue;
        if (!matchesDateRange(tx.date, startDate, endDate)) continue;
        const cp = extractCounterparty(tx);
        if (!cp) continue;
        const cpTokens = tokenizeName(cp).filter((t) => /^[a-z]+$/.test(t));
        const trailingWord = (tx.description.toLowerCase().match(/([a-z]{6,})\s*$/) || [])[1] || '';
        if (cpTokens.length < 2 && trailingWord.length < 7) continue;

        for (const { cl, coreTokens } of multiTokenClusters) {
          if (cl.txIds.has(tx.id)) continue;
          const overlapMatch = cpTokens.length >= 2 && tokensOverlap(cpTokens, coreTokens) >= 2;
          // Also recover bank-truncated narrations (e.g. "...to POS Transfer - ALEXAND" -> "alexander")
          const truncatedNameMatch =
            Boolean(trailingWord) &&
            trailingWord.length >= 7 &&
            coreTokens.some((ct) => ct.length > trailingWord.length && ct.startsWith(trailingWord));

          if (overlapMatch || truncatedNameMatch) {
            cl.txs.push(tx);
            cl.txIds.add(tx.id);
            cl.variants.add(cp.slice(0, 48));
          }
        }
      }
      for (const { cl } of multiTokenClusters) {
        cl.txs.sort((a, b) => b.date.localeCompare(a.date));
      }
    }

    const people = clusters
      .map((cl) => {
        let totalSent = 0, sentCount = 0;
        let totalReceived = 0, receivedCount = 0;
        const byBank: Record<string, { sent: number; sentCount: number; received: number; receivedCount: number }> = {};
        const byMonth: Record<string, { sent: number; received: number; count: number }> = {};

        for (const t of cl.txs) {
          byBank[t.source] = byBank[t.source] || { sent: 0, sentCount: 0, received: 0, receivedCount: 0 };
          const ym = t.date.slice(0, 7);
          byMonth[ym] = byMonth[ym] || { sent: 0, received: 0, count: 0 };
          byMonth[ym].count++;
          if (t.type === 'debit') {
            totalSent += t.amount;
            sentCount++;
            byBank[t.source].sent += t.amount;
            byBank[t.source].sentCount++;
            byMonth[ym].sent += t.amount;
          } else {
            totalReceived += t.amount;
            receivedCount++;
            byBank[t.source].received += t.amount;
            byBank[t.source].receivedCount++;
            byMonth[ym].received += t.amount;
          }
        }

        return {
          name: cl.canonicalName,
          accountNameVariants: Array.from(cl.variants).slice(0, 6),
          totalTransactions: cl.txs.length,
          dateSpan: `${cl.txs[cl.txs.length - 1]?.date} to ${cl.txs[0]?.date}`,
          totalSentNgn: Math.round(totalSent),
          sentCount,
          totalReceivedNgn: Math.round(totalReceived),
          receivedCount,
          netNgn: Math.round(totalReceived - totalSent),
          byBank,
          byMonth,
          recentTransactions: cl.txs.slice(0, 15).map((t) => ({
            date: t.date,
            type: t.type,
            amountNgn: t.amount,
            bank: t.source,
            description: t.description.slice(0, 80),
          })),
        };
      })
      .sort((a, b) => b.totalSentNgn + b.totalReceivedNgn - (a.totalSentNgn + a.totalReceivedNgn));

    return {
      query: queryName,
      dateFilter: { startDate: startDate || earliest, endDate: endDate || latest },
      distinctPeopleFound: people.length,
      people: people.slice(0, 8),
    };
  }

  // TOOL 2: search_transactions — flexible granular filter + multi-entity OR queries + exact quarter/month rollups
  if (toolName === 'search_transactions') {
    const rawQueries: string[] = [];
    if (Array.isArray(args.queries)) {
      for (const q of args.queries) {
        if (String(q || '').trim()) rawQueries.push(String(q).trim());
      }
    }
    if (args.query && String(args.query).trim()) {
      rawQueries.push(String(args.query).trim());
    }

    const startDate = args.start_date ? String(args.start_date) : undefined;
    const endDate = args.end_date ? String(args.end_date) : undefined;
    const type = args.type === 'credit' || args.type === 'debit' ? args.type : undefined;
    const bank = args.bank ? String(args.bank).toLowerCase() : undefined;
    const category = args.category ? String(args.category).toLowerCase() : undefined;
    const minAmount = typeof args.min_amount === 'number' ? args.min_amount : undefined;
    const maxAmount = typeof args.max_amount === 'number' ? args.max_amount : undefined;
    const includeSelf = Boolean(args.include_self);
    const limit = Math.min(30, Math.max(5, Number(args.limit) || 15));

    // Determine per-query whether exact match succeeds; only use fuzzy fallback for queries with 0 exact hits
    const queryFuzzyFlag = new Map<string, boolean>();
    for (const q of rawQueries) {
      const hasExact = transactions.some((tx) => {
        if (!includeSelf && isSelfTransfer(tx)) return false;
        const hay = `${tx.description} ${tx.category} ${tx.source}`.toLowerCase();
        return matchesSingleQuery(q, hay, false);
      });
      queryFuzzyFlag.set(q, !hasExact);
    }

    const matched = transactions.filter((tx) => {
      if (!includeSelf && isSelfTransfer(tx)) return false;
      if (!matchesDateRange(tx.date, startDate, endDate)) return false;
      if (type && tx.type !== type) return false;
      if (bank && !tx.source.toLowerCase().includes(bank)) return false;
      if (category && !tx.category.toLowerCase().includes(category)) return false;
      if (minAmount !== undefined && tx.amount < minAmount) return false;
      if (maxAmount !== undefined && tx.amount > maxAmount) return false;
      if (rawQueries.length > 0) {
        const hay = `${tx.description} ${tx.category} ${tx.source}`.toLowerCase();
        if (!rawQueries.some((q) => matchesSingleQuery(q, hay, queryFuzzyFlag.get(q) ?? false))) {
          return false;
        }
      }
      return true;
    });

    let totalOut = 0, outCount = 0, totalIn = 0, inCount = 0;
    const byMonth: Record<string, { sent: number; received: number; count: number }> = {};
    const byQuarter: Record<string, { sent: number; received: number; count: number }> = {};
    const byYear: Record<string, { sent: number; received: number; count: number }> = {};
    const byBank: Record<string, { sent: number; received: number; count: number }> = {};
    const matchedPerQuery: Record<string, number> = {};
    for (const q of rawQueries) matchedPerQuery[q] = 0;

    for (const t of matched) {
      const ym = t.date.slice(0, 7);
      const y = t.date.slice(0, 4);
      const qNum = Math.ceil(parseInt(t.date.slice(5, 7), 10) / 3);
      const qKey = `${y}-Q${qNum}`;

      byMonth[ym] = byMonth[ym] || { sent: 0, received: 0, count: 0 };
      byQuarter[qKey] = byQuarter[qKey] || { sent: 0, received: 0, count: 0 };
      byYear[y] = byYear[y] || { sent: 0, received: 0, count: 0 };
      byBank[t.source] = byBank[t.source] || { sent: 0, received: 0, count: 0 };

      byMonth[ym].count++;
      byQuarter[qKey].count++;
      byYear[y].count++;
      byBank[t.source].count++;

      if (t.type === 'debit') {
        totalOut += t.amount; outCount++;
        byMonth[ym].sent += t.amount;
        byQuarter[qKey].sent += t.amount;
        byYear[y].sent += t.amount;
        byBank[t.source].sent += t.amount;
      } else {
        totalIn += t.amount; inCount++;
        byMonth[ym].received += t.amount;
        byQuarter[qKey].received += t.amount;
        byYear[y].received += t.amount;
        byBank[t.source].received += t.amount;
      }

      if (rawQueries.length > 0) {
        const hay = `${t.description} ${t.category} ${t.source}`.toLowerCase();
        for (const q of rawQueries) {
          if (matchesSingleQuery(q, hay, queryFuzzyFlag.get(q) ?? false)) matchedPerQuery[q]++;
        }
      }
    }

    // Round rollups cleanly & sort chronologically for chart accuracy
    const sortChrono = (obj: Record<string, { sent: number; received: number; count: number }>) =>
      Object.entries(obj)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([period, v]) => ({
          period,
          sentNgn: Math.round(v.sent),
          receivedNgn: Math.round(v.received),
          count: v.count,
        }));

    return {
      queriesUsed: rawQueries,
      matchedPerQuery,
      totalMatched: matched.length,
      totalSentNgn: Math.round(totalOut),
      sentCount: outCount,
      totalReceivedNgn: Math.round(totalIn),
      receivedCount: inCount,
      dateSpan: matched.length ? `${matched[matched.length - 1].date} to ${matched[0].date}` : 'none',
      byQuarter: sortChrono(byQuarter),
      byYear: sortChrono(byYear),
      byMonth: sortChrono(byMonth),
      byBank,
      transactions: matched.slice(0, limit).map((t) => ({
        date: t.date,
        type: t.type,
        amountNgn: t.amount,
        bank: t.source,
        category: t.category,
        description: t.description.slice(0, 85),
      })),
    };
  }

  // TOOL 3: get_summary — exact rollups by month, year, bank, category, or top people
  if (toolName === 'get_summary') {
    const startDate = args.start_date ? String(args.start_date) : undefined;
    const endDate = args.end_date ? String(args.end_date) : undefined;
    const groupBy = String(args.group_by || 'month');

    const pool = transactions.filter(
      (tx) => !isSelfTransfer(tx) && matchesDateRange(tx.date, startDate, endDate)
    );

    const groups = new Map<string, { inNgn: number; outNgn: number; count: number }>();
    let grandIn = 0, grandOut = 0;

    for (const tx of pool) {
      if (tx.type === 'credit') grandIn += tx.amount;
      else grandOut += tx.amount;

      let key = tx.date.slice(0, 7);
      if (groupBy === 'year') key = tx.date.slice(0, 4);
      else if (groupBy === 'bank') key = tx.source;
      else if (groupBy === 'category') key = tx.category;
      else if (groupBy === 'top_recipients') {
        if (tx.type !== 'debit') continue;
        key = extractCounterparty(tx) || tx.description.slice(0, 36);
      } else if (groupBy === 'top_senders') {
        if (tx.type !== 'credit') continue;
        key = extractCounterparty(tx) || tx.description.slice(0, 36);
      }

      const g = groups.get(key) || { inNgn: 0, outNgn: 0, count: 0 };
      g.count++;
      if (tx.type === 'credit') g.inNgn += tx.amount;
      else g.outNgn += tx.amount;
      groups.set(key, g);
    }

    let rows = Array.from(groups.entries()).map(([key, v]) => ({
      key,
      inNgn: Math.round(v.inNgn),
      outNgn: Math.round(v.outNgn),
      netNgn: Math.round(v.inNgn - v.outNgn),
      count: v.count,
    }));

    if (groupBy === 'month' || groupBy === 'year') {
      rows.sort((a, b) => b.key.localeCompare(a.key));
    } else if (groupBy === 'top_senders') {
      rows.sort((a, b) => b.inNgn - a.inNgn);
    } else {
      rows.sort((a, b) => b.outNgn - a.outNgn);
    }

    return {
      datasetRange: `${earliest} to ${latest}`,
      filterRange: `${startDate || earliest} to ${endDate || latest}`,
      totalTransactions: pool.length,
      totalInNgn: Math.round(grandIn),
      totalOutNgn: Math.round(grandOut),
      netNgn: Math.round(grandIn - grandOut),
      breakdown: rows.slice(0, 24),
    };
  }

  // TOOL 4: get_wallets — live Solana wallets + per-bank latest balances
  if (toolName === 'get_wallets') {
    const latestByBank: Record<string, { balanceNgn: number; asOf: string }> = {};
    for (const tx of transactions) {
      if (!latestByBank[tx.source] && typeof tx.balance === 'number') {
        latestByBank[tx.source] = { balanceNgn: tx.balance, asOf: tx.date };
      }
    }
    return {
      banks: latestByBank,
      solanaWallets: wallets.map((w) => ({
        label: w.label,
        address: w.address,
        solBalance: w.solBalance,
        tokens: w.tokens,
        totalUsd: Number(w.totalUsd.toFixed(2)),
        totalNgnApprox: Math.round(w.totalUsd * ngnPerUsd),
      })),
    };
  }

  return { error: `Unknown tool: ${toolName}` };
}

export const GEMINI_TOOL_DECLARATIONS = [
  {
    name: 'find_person',
    description:
      'Find all transactions sent to or received from a specific person across ALL bank accounts (AltBank, GTBank, MoMo PSB). Automatically groups different account/name orderings for the same person and returns exact combined totals, per-bank split, monthly split, and transactions.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: {
          type: 'STRING',
          description: 'First name, last name, or full name of the person (e.g. "Alex", "Sam", "Maya").',
        },
        start_date: {
          type: 'STRING',
          description: 'Optional inclusive start date in YYYY-MM-DD format.',
        },
        end_date: {
          type: 'STRING',
          description: 'Optional inclusive end date in YYYY-MM-DD format.',
        },
        include_self: {
          type: 'BOOLEAN',
          description: 'Set true only if searching for transfers between the user own accounts.',
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'search_transactions',
    description:
      'Search bank transactions across ALL accounts (with fuzzy spelling tolerance) and get EXACT pre-computed chronological rollups: byQuarter (3-month groups), byMonth, byYear, and byBank. Use `queries` (array) when combining multiple merchant names or aliases as one entity (e.g. ["greenleaf", "greenleaf market"]).',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Single keyword/merchant to match.' },
        queries: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Multiple keywords/aliases combined with OR into one unified rollup (use when user says "X + Y (same entity)").',
        },
        start_date: { type: 'STRING', description: 'Optional YYYY-MM-DD start date.' },
        end_date: { type: 'STRING', description: 'Optional YYYY-MM-DD end date.' },
        type: { type: 'STRING', enum: ['debit', 'credit'], description: 'Filter by outgoing (debit) or incoming (credit).' },
        bank: { type: 'STRING', description: 'Optional bank name filter (e.g. "AltBank", "GTBank", "MoMo", "PocketApp").' },
        category: { type: 'STRING', description: 'Optional category filter.' },
        min_amount: { type: 'NUMBER', description: 'Optional minimum amount in NGN.' },
        max_amount: { type: 'NUMBER', description: 'Optional maximum amount in NGN.' },
        limit: { type: 'NUMBER', description: 'Max sample transactions to return (default 15, max 30).' },
      },
    },
  },
  {
    name: 'get_summary',
    description:
      'Get exact aggregated totals (excluding internal self-transfers) over any date range, grouped by month, year, bank, category, top_recipients, or top_senders.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'Optional YYYY-MM-DD start date.' },
        end_date: { type: 'STRING', description: 'Optional YYYY-MM-DD end date.' },
        group_by: {
          type: 'STRING',
          enum: ['month', 'year', 'bank', 'category', 'top_recipients', 'top_senders'],
          description: 'Dimension to group totals by.',
        },
      },
      required: ['group_by'],
    },
  },
  {
    name: 'get_wallets',
    description: 'Get live Solana crypto wallet balances and latest per-bank balances.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'save_memory',
    description:
      'Persist a lasting personal fact, relationship, alias, or preference learned from the user in chat (e.g. "Alex is my brother", "Sam is a colleague", "Acme Payroll is freelance income") so Clarity remembers it in all future conversations.',
    parameters: {
      type: 'OBJECT',
      properties: {
        fact: {
          type: 'STRING',
          description: 'Concise, clear fact to remember across future conversations.',
        },
      },
      required: ['fact'],
    },
  },
  {
    name: 'forget_memory',
    description: 'Remove a previously saved memory matching a keyword if the user corrects or asks to forget it.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Keyword matching the memory fact to remove.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'render_chart',
    description:
      'Render a clean, animated Clarity-styled graph or diagram inside the chat reply (downloadable as PNG image or animated Video). Use whenever the user asks for a graph, chart, diagram, plot, or visual breakdown. ALWAYS fetch real numbers with search_transactions / find_person / get_summary first.',
    parameters: {
      type: 'OBJECT',
      properties: {
        type: {
          type: 'STRING',
          enum: ['bars', 'line', 'split', 'ring'],
          description: 'bars = monthly/category comparison, line = trend over time, split = proportional breakdown, ring = single ratio/total highlight.',
        },
        title: { type: 'STRING', description: 'Short crisp chart title (e.g. "Grocery Spending · 2026").' },
        subtitle: { type: 'STRING', description: 'Optional concise subtitle (e.g. "Monthly total: ₦42,500").' },
        unit: { type: 'STRING', enum: ['NGN', 'USD', 'pct'], description: 'Unit for formatting values.' },
        animated: { type: 'BOOLEAN', description: 'True to animate and enable Video download.' },
        points: {
          type: 'ARRAY',
          description: 'Up to 12 ordered data points.',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING', description: 'Short label (e.g. "Jan", "Feb", "Food").' },
              value: { type: 'NUMBER', description: 'Numeric value.' },
              highlight: { type: 'BOOLEAN', description: 'Optional highlight for peak or current bar.' },
            },
            required: ['label', 'value'],
          },
        },
      },
      required: ['type', 'title', 'points'],
    },
  },
];
