#!/usr/bin/env node
/**
 * Decrypts, parses, and merges all AltBank PDF statements in ~/Downloads
 * into src/data/seedStatements.json with exact column extraction and
 * automatic duplicate removal across overlapping date ranges.
 *
 * Usage:
 *   node scripts/import-statements.mjs <6-digit-password> [folderPath]
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const password = process.argv[2];
const folder = process.argv[3] || path.join(os.homedir(), 'Downloads');

if (!password) {
  console.error('Usage: node scripts/import-statements.mjs <6-digit-password> [folder]');
  process.exit(1);
}

const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function normalizeDate(str) {
  const s = str.trim();
  const dMonY = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})$/);
  if (dMonY && MONTHS[dMonY[2].toLowerCase()]) {
    const y = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
    return `${y}-${MONTHS[dMonY[2].toLowerCase()]}-${dMonY[1].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${y}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return null;
}

function parseNum(s) {
  const cleaned = String(s || '').replace(/[₦,\s]/g, '');
  if (!cleaned || cleaned === '-') return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return parseFloat(cleaned);
}

function categorize(desc, type) {
  const d = desc.toLowerCase();
  if (type === 'credit') {
    if (/(usdc|usdt|binance|bybit|solana|crypto|quidax|luno|fx|usd)/.test(d)) return 'Crypto & FX';
    return 'Income';
  }
  if (/(stamp duty|vat|sms|charge|fee|commission|levy|emtl|electronic money transfer|nip charge)/.test(d)) {
    return 'Bank Fees';
  }
  if (/(uber|bolt|indrive|fuel|petrol|filling station|mobil|total|nnpc|transport|flight)/.test(d)) {
    return 'Transport';
  }
  if (/(food|restaurant|chowdeck|glovo|supermarket|shoprite|spar|justrite|grocery|market|chicken|pizza|shawarma|eatery|cafe|coffee)/.test(d)) {
    return 'Food & Dining';
  }
  if (/(mtn|airtel|glo|9mobile|ekedc|ikedc|aedc|electricity|power|dstv|gotv|cable|airtime|data|vtu|starlink|spectranet|bill)/.test(d)) {
    return 'Bills & Data';
  }
  if (/(netflix|spotify|apple|icloud|google|youtube|openai|chatgpt|claude|canva|figma|notion|subscription)/.test(d)) {
    return 'Subscriptions';
  }
  if (/(binance|bybit|okx|solana|phantom|usdc|usdt|crypto|quidax|yellow card|fx|dollar|grey|geegpay|payoneer)/.test(d)) {
    return 'Crypto & FX';
  }
  if (/(piggyvest|cowrywise|savings|invest|stash|vault|bamboo|risevest|trove)/.test(d)) {
    return 'Savings';
  }
  if (/(jumia|konga|amazon|pos|store|mall|pharmacy|medplus|shop)/.test(d)) {
    return 'Shopping';
  }
  if (/(altbank transfer|nip|trf|transfer|opay|palmpay|kuda|gtb|access|zenith|uba|moniepoint|to )/.test(d)) {
    return 'Transfers';
  }
  return 'Other';
}

async function extractAltBankPdf(filePath) {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const doc = await pdfjs.getDocument({ data, password, verbosity: 0 }).promise;
  const allTxs = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();

    const items = tc.items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({
        x: it.transform[4],
        y: it.transform[5],
        str: it.str.trim(),
      }));

    // Find header y (if present on page) so we ignore everything above table header
    const headerItem = items.find((it) => it.str === 'MONEY IN' || it.str === 'Narration');
    const maxTableY = headerItem ? headerItem.y - 4 : 780;

    const tableItems = items.filter((it) => it.y < maxTableY && it.y > 24);

    // Every transaction has a Date anchor in x < 85
    const anchors = tableItems
      .filter((it) => it.x < 85 && normalizeDate(it.str))
      .sort((a, b) => b.y - a.y) // top to bottom
      .map((it) => ({
        y: it.y,
        date: normalizeDate(it.str),
        refs: [],
        narrations: [],
        moneyIn: null,
        moneyOut: null,
        balance: null,
      }));

    if (anchors.length === 0) continue;

    // Assign every other table item to its nearest Date anchor
    for (const it of tableItems) {
      if (it.x < 85) continue;

      let best = null;
      let bestDist = Infinity;
      for (const a of anchors) {
        const dist = Math.abs(it.y - a.y);
        if (dist < bestDist) {
          bestDist = dist;
          best = a;
        }
      }
      if (!best || bestDist > 28) continue;

      if (it.x >= 85 && it.x < 160) {
        best.refs.push(it);
      } else if (it.x >= 160 && it.x < 355) {
        best.narrations.push(it);
      } else if (it.x >= 355 && it.x < 432) {
        const v = parseNum(it.str);
        if (v !== null) best.moneyIn = v;
      } else if (it.x >= 432 && it.x < 504) {
        const v = parseNum(it.str);
        if (v !== null) best.moneyOut = v;
      } else if (it.x >= 504) {
        const v = parseNum(it.str);
        if (v !== null) best.balance = v;
      }
    }

    for (const a of anchors) {
      a.refs.sort((u, v) => v.y - u.y || u.x - v.x);
      a.narrations.sort((u, v) => v.y - u.y || u.x - v.x);

      const reference = a.refs.map((r) => r.str).join('').trim();
      const description =
        a.narrations.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() ||
        'AltBank Transaction';

      const isCredit = a.moneyIn !== null && a.moneyIn > 0;
      const amount = isCredit ? a.moneyIn : a.moneyOut ?? 0;
      if (!amount || amount <= 0) continue;

      const type = isCredit ? 'credit' : 'debit';

      allTxs.push({
        id: `alt-${a.date}-${reference.slice(0, 12) || allTxs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description,
        amount,
        type,
        balance: a.balance !== null ? a.balance : undefined,
        category: categorize(description, type),
        currency: 'NGN',
        source: 'AltBank',
        reference: reference || undefined,
      });
    }
  }

  return allTxs;
}

const files = fs
  .readdirSync(folder)
  .filter((f) => f.toLowerCase().endsWith('.pdf'))
  .sort()
  .map((f) => path.join(folder, f));

if (files.length === 0) {
  console.error('No .pdf files found in', folder);
  process.exit(1);
}

console.log(`Found ${files.length} AltBank PDFs. Decrypting & merging...`);

const seen = new Map();
let totalParsed = 0;
let duplicatesRemoved = 0;

let seq = 0;
for (const file of files) {
  const txs = await extractAltBankPdf(file);
  totalParsed += txs.length;
  for (const tx of txs) {
    const balKey = tx.balance !== undefined ? Math.round(tx.balance * 100) : 'nb';
    const refKey = (tx.reference || '').toLowerCase();
    const descKey = tx.description.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
    const fp = `${tx.date}|${tx.type}|${Math.round(tx.amount * 100)}|${balKey}|${refKey || descKey}`;
    if (seen.has(fp)) {
      duplicatesRemoved++;
    } else {
      seen.set(fp, { ...tx, _seq: seq++ });
    }
  }
  console.log(`  ✓ ${path.basename(file)}: ${txs.length} transactions`);
}

// Keep chronological order (newest first; preserve exact PDF intra-day order via _seq)
const merged = Array.from(seen.values())
  .sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b._seq - a._seq;
  })
  .map(({ _seq, ...rest }) => rest);

const outPath = path.resolve(process.cwd(), 'src/data/seedStatements.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      accountLabel: 'AltBank',
      accountHolder: process.env.ACCOUNT_HOLDER || 'Account Holder',
      currency: 'NGN',
      lastMergedAt: new Date().toISOString(),
      filesMerged: files.length,
      duplicatesRemoved,
      pendingDownloadsCount: 0,
      transactions: merged,
    },
    null,
    2
  )
);

const totalIn = merged.filter((t) => t.type === 'credit').reduce((s, t) => s + t.amount, 0);
const totalOut = merged.filter((t) => t.type === 'debit').reduce((s, t) => s + t.amount, 0);
console.log(`\nMerged ${merged.length} unique transactions (${duplicatesRemoved} duplicates removed from ${totalParsed} total rows).`);
console.log(`Date span: ${merged[merged.length - 1]?.date} → ${merged[0]?.date}`);
console.log(`Latest balance: ₦${merged[0]?.balance?.toLocaleString('en-US')}`);
console.log(`Total In: ₦${totalIn.toLocaleString('en-US')} | Total Out: ₦${totalOut.toLocaleString('en-US')}`);
