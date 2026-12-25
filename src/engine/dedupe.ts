import { BankTransaction, TxCategory, TxType } from '../types/finance';

export function categorizeTransaction(description: string, type: TxType): TxCategory {
  const d = description.toLowerCase();

  if (type === 'credit') {
    if (/(salary|payroll|wage|dividend|freelance|invoice|payout|upwork|fiverr|stripe|paystack)/.test(d)) {
      return 'Income';
    }
    if (/(usdc|usdt|binance|bybit|solana|crypto|quidax|luno|fx|usd)/.test(d)) {
      return 'Crypto & FX';
    }
    if (/(transfer|nip|trf|from|inward|credit)/.test(d)) {
      return 'Income';
    }
    return 'Income';
  }

  if (/(stamp duty|vat|sms|charge|fee|commission|levy|maintenance|emtl|electronic money transfer)/.test(d)) {
    return 'Bank Fees';
  }
  if (/(uber|bolt|indrive|fuel|petrol|filling station|total|mobil|nnpc|transport|bus|brt|flight|arik|air peace)/.test(d)) {
    return 'Transport';
  }
  if (/(chicken|pizza|shawarma|restaurant|cafe|coffee|chowdeck|glovo|jumia food|dominos|kfc|eatery|grocery|supermarket|shoprite|spar|justrite|market|food)/.test(d)) {
    return 'Food & Dining';
  }
  if (/(mtn|airtel|glo|9mobile|starlink|spectranet|ekedc|ikedc|aedc|nepa|phcn|electricity|power|water|dstv|gotv|cable|airtime|data|vtu|bill)/.test(d)) {
    return 'Bills & Data';
  }
  if (/(netflix|spotify|apple|icloud|google|youtube|openai|chatgpt|claude|amazon prime|canva|figma|notion|subscription|recurring)/.test(d)) {
    return 'Subscriptions';
  }
  if (/(binance|bybit|okx|solana|phantom|usdc|usdt|crypto|quidax|yellow card|fx|dollar|grey|geegpay|payoneer)/.test(d)) {
    return 'Crypto & FX';
  }
  if (/(piggyvest|cowrywise|savings|stash|vault|invest|bamboo|risevest|trove|treasury)/.test(d)) {
    return 'Savings';
  }
  if (/(jumia|konga|amazon|aliexpress|pos|store|mall|pharmacy|medplus|clothing|shoe|shop)/.test(d)) {
    return 'Shopping';
  }
  if (/(nip|trf|transfer|opay|palmpay|kuda|gtb|access|zenith|uba|firstbank|moniepoint|to )/.test(d)) {
    return 'Transfers';
  }

  return 'Other';
}

export function buildTxFingerprint(tx: Pick<BankTransaction, 'date' | 'amount' | 'type' | 'description' | 'reference'>): string {
  const normDate = tx.date.trim().slice(0, 10);
  const normAmt = Math.round(Math.abs(tx.amount) * 100);
  const normDesc = tx.description
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .slice(0, 48);
  const ref = (tx.reference || '').toLowerCase().trim();
  return ref ? `${normDate}|${tx.type}|${normAmt}|${ref}` : `${normDate}|${tx.type}|${normAmt}|${normDesc}`;
}

export function mergeAndDeduplicate(
  existing: BankTransaction[],
  incoming: BankTransaction[]
): { merged: BankTransaction[]; duplicatesRemoved: number; addedCount: number } {
  const seen = new Map<string, BankTransaction>();

  for (const tx of existing) {
    seen.set(buildTxFingerprint(tx), tx);
  }

  let duplicatesRemoved = 0;
  let addedCount = 0;

  for (const tx of incoming) {
    const fp = buildTxFingerprint(tx);
    if (seen.has(fp)) {
      duplicatesRemoved++;
    } else {
      seen.set(fp, tx);
      addedCount++;
    }
  }

  const merged = Array.from(seen.values()).sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.id.localeCompare(a.id);
  });

  return { merged, duplicatesRemoved, addedCount };
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  // DD-MMM-YYYY or DD MMM YYYY (common in Nigerian bank statements like AltBank)
  const months: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const dMonY = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})$/);
  if (dMonY) {
    const m = months[dMonY[2].toLowerCase()];
    if (m) {
      const day = dMonY[1].padStart(2, '0');
      const year = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
      return `${year}-${m}-${day}`;
    }
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[₦$£€,\s]/g, '').replace(/\((.+)\)/, '-$1');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

/**
 * Parses CSV or pasted statement lines into normalized BankTransaction[].
 * Supports standard bank CSVs (Date, Description, Debit, Credit, Balance)
 * as well as simple 3-column CSV (Date, Description, +/-Amount).
 */
export function parseStatementTextOrCsv(
  rawText: string,
  source = 'Imported Statement',
  currency = 'NGN'
): BankTransaction[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // JSON array support
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : parsed.transactions;
      if (Array.isArray(list)) {
        return list
          .filter((item) => item && item.date && item.amount)
          .map((item, idx) => {
            const type: TxType = item.type === 'credit' ? 'credit' : 'debit';
            const desc = String(item.description || 'Transaction');
            return {
              id: String(item.id || `imp-${Date.now()}-${idx}`),
              date: parseFlexibleDate(String(item.date)) || new Date().toISOString().slice(0, 10),
              description: desc,
              amount: Math.abs(Number(item.amount)),
              type,
              balance: typeof item.balance === 'number' ? item.balance : undefined,
              category: item.category || categorizeTransaction(desc, type),
              currency: item.currency || currency,
              source: item.source || source,
              reference: item.reference,
            };
          });
      }
    } catch {
      // Fall through to CSV parser
    }
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if ((ch === ',' || ch === '\t') && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.some((c) => /(date|narration|description|debit|credit|amount)/.test(c));

  let dateIdx = 0;
  let descIdx = 1;
  let debitIdx = -1;
  let creditIdx = -1;
  let amountIdx = 2;
  let balanceIdx = -1;

  if (hasHeader) {
    dateIdx = Math.max(0, firstCols.findIndex((c) => c.includes('date')));
    descIdx = firstCols.findIndex((c) => /(desc|narrat|detail|remark|memo|particular)/.test(c));
    if (descIdx === -1) descIdx = 1;
    debitIdx = firstCols.findIndex((c) => /(debit|withdraw|out|dr)/.test(c));
    creditIdx = firstCols.findIndex((c) => /(credit|deposit|in|cr)/.test(c));
    amountIdx = firstCols.findIndex((c) => c.includes('amount'));
    balanceIdx = firstCols.findIndex((c) => c.includes('bal'));
  }

  const startRow = hasHeader ? 1 : 0;
  const results: BankTransaction[] = [];

  for (let i = startRow; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 3) continue;

    const date = parseFlexibleDate(cols[dateIdx] || '');
    if (!date) continue;

    const description = (cols[descIdx] || 'Bank Transaction').replace(/^"|"$/g, '').trim();
    let amount = 0;
    let type: TxType = 'debit';

    if (debitIdx !== -1 && creditIdx !== -1) {
      const dr = Math.abs(parseAmount(cols[debitIdx] || ''));
      const cr = Math.abs(parseAmount(cols[creditIdx] || ''));
      if (cr > 0) {
        amount = cr;
        type = 'credit';
      } else if (dr > 0) {
        amount = dr;
        type = 'debit';
      }
    } else {
      const rawAmt = parseAmount(cols[amountIdx !== -1 ? amountIdx : 2] || '');
      amount = Math.abs(rawAmt);
      type = rawAmt >= 0 ? 'credit' : 'debit';
    }

    if (amount <= 0) continue;

    const balance = balanceIdx !== -1 ? parseAmount(cols[balanceIdx] || '') || undefined : undefined;

    results.push({
      id: `tx-${date}-${i}-${Math.round(amount)}`,
      date,
      description,
      amount,
      type,
      balance,
      category: categorizeTransaction(description, type),
      currency,
      source,
    });
  }

  return results;
}
