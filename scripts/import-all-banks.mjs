#!/usr/bin/env node
/**
 * Unified multi-bank statement decryptor, parser, and deduplicator for Clarity.
 * Supports:
 *   - AltBank On-Demand PDFs (env: ALTBANK_ONDEMAND_PW)
 *   - AltBank Monthly E-Statements (env: ALTBANK_MONTHLY_PW)
 *   - MoMo PSB Statements (env: MOMO_PW)
 *   - GTBank Monthly Statements (env: GTBANK_PW + optional CLI password)
 *   - PocketApp Historical Statements
 *
 * Usage:
 *   ALTBANK_ONDEMAND_PW=... ALTBANK_MONTHLY_PW=... MOMO_PW=... GTBANK_PW=... \
 *     node scripts/import-all-banks.mjs [extraGtbankPassword]
 */
import fs from 'fs';
import path from 'path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const extraGtbankPw = process.argv[2] || '';
const ALTBANK_ONDEMAND_PW = process.env.ALTBANK_ONDEMAND_PW || '';
const ALTBANK_MONTHLY_PW = process.env.ALTBANK_MONTHLY_PW || '';
const MOMO_PW = process.env.MOMO_PW || '';
const GTBANK_PW = process.env.GTBANK_PW || '';
const stmtDir = path.resolve(process.cwd(), 'statements');

const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function normalizeDate(str, fallbackYear = '2026') {
  const s = String(str || '').trim();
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
  const dMon = s.match(/^(\d{1,2})\s+([A-Za-z]{3})/);
  if (dMon && MONTHS[dMon[2].toLowerCase()]) {
    return `${fallbackYear}-${MONTHS[dMon[2].toLowerCase()]}-${dMon[1].padStart(2, '0')}`;
  }
  return null;
}

function parseNum(s) {
  const cleaned = String(s || '').replace(/[₦NGN,\s]/gi, '');
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–') return null;
  const normalized = cleaned.startsWith('.') ? '0' + cleaned : cleaned;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  return parseFloat(normalized);
}

function categorize(desc, type) {
  const d = desc.toLowerCase();
  if (type === 'credit') {
    if (/(interest|dividend)/.test(d)) return 'Savings';
    if (/(usdc|usdt|binance|bybit|solana|crypto|quidax|luno|fx|usd)/.test(d)) return 'Crypto & FX';
    return 'Income';
  }
  if (/(stamp duty|vat|sms|charge|fee|commission|levy|emtl|withholding tax|electronic money transfer|nip charge)/.test(d)) {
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

async function openPdfWithPasswords(filePath, passwords) {
  const raw = fs.readFileSync(filePath);
  for (const pw of passwords) {
    try {
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(raw),
        password: pw,
        verbosity: 0,
      }).promise;
      return doc;
    } catch {
      // Try next password
    }
  }
  return null;
}

async function getPageItems(page) {
  const tc = await page.getTextContent();
  return tc.items
    .filter((it) => it.str && it.str.trim())
    .map((it) => ({
      x: it.transform[4],
      y: it.transform[5],
      str: it.str.trim(),
    }));
}

// 1. AltBank On-Demand (*Personal_Protected_*.pdf)
async function parseAltBankOnDemand(doc) {
  const txs = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = await getPageItems(await doc.getPage(p));
    const header = items.find((it) => it.str === 'MONEY IN' || it.str === 'Narration');
    const maxY = header ? header.y - 4 : 780;
    const table = items.filter((it) => it.y < maxY && it.y > 24);

    const anchors = table
      .filter((it) => it.x < 85 && normalizeDate(it.str))
      .sort((a, b) => b.y - a.y)
      .map((it) => ({
        y: it.y,
        date: normalizeDate(it.str),
        refs: [],
        narrs: [],
        moneyIn: null,
        moneyOut: null,
        balance: null,
      }));
    if (!anchors.length) continue;

    for (const it of table) {
      if (it.x < 85) continue;
      let best = null, dist = Infinity;
      for (const a of anchors) {
        const d = Math.abs(it.y - a.y);
        if (d < dist) { dist = d; best = a; }
      }
      if (!best || dist > 28) continue;
      if (it.x < 160) best.refs.push(it);
      else if (it.x < 355) best.narrs.push(it);
      else if (it.x < 432) { const v = parseNum(it.str); if (v !== null) best.moneyIn = v; }
      else if (it.x < 504) { const v = parseNum(it.str); if (v !== null) best.moneyOut = v; }
      else { const v = parseNum(it.str); if (v !== null) best.balance = v; }
    }

    for (const a of anchors) {
      a.refs.sort((u, v) => v.y - u.y || u.x - v.x);
      a.narrs.sort((u, v) => v.y - u.y || u.x - v.x);
      const ref = a.refs.map((r) => r.str).join('').trim();
      const desc = a.narrs.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() || 'AltBank Transaction';
      const isCredit = a.moneyIn !== null && a.moneyIn > 0;
      const amount = isCredit ? a.moneyIn : a.moneyOut ?? 0;
      if (!amount || amount <= 0) continue;
      const type = isCredit ? 'credit' : 'debit';
      txs.push({
        id: `alt-${a.date}-${ref.slice(0, 10) || txs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description: desc,
        amount,
        type,
        balance: a.balance ?? undefined,
        category: categorize(desc, type),
        currency: 'NGN',
        source: 'AltBank',
        reference: ref || undefined,
      });
    }
  }
  return txs;
}

// 2. AltBank Monthly E-Statement (AltBank_YYYY-MM_*.pdf)
async function parseAltBankMonthly(doc, filename) {
  const ymMatch = filename.match(/AltBank_(\d{4})-(\d{2})/);
  const fallbackYear = ymMatch ? ymMatch[1] : '2026';
  const txs = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const items = await getPageItems(await doc.getPage(p));
    const header = items.find((it) => it.str === 'Payment Details' || it.str === 'Paid Out');
    const maxY = header ? header.y - 6 : (p === 1 ? 270 : 780);
    const table = items.filter((it) => it.y < maxY && it.y > 24);

    // Date column x < 75 has day ("01") above month ("Nov")
    const dateItems = table.filter((it) => it.x < 75).sort((a, b) => b.y - a.y);
    const anchors = [];
    for (let i = 0; i < dateItems.length; i++) {
      const cur = dateItems[i];
      if (/^\d{1,2}$/.test(cur.str)) {
        const next = dateItems[i + 1];
        if (next && Math.abs(cur.y - next.y) < 20 && MONTHS[next.str.toLowerCase().slice(0, 3)]) {
          const mon = MONTHS[next.str.toLowerCase().slice(0, 3)];
          anchors.push({
            y: (cur.y + next.y) / 2,
            date: `${fallbackYear}-${mon}-${cur.str.padStart(2, '0')}`,
            narrs: [],
            paidOut: null,
            paidIn: null,
            balance: null,
          });
          i++;
        }
      } else {
        const full = normalizeDate(cur.str, fallbackYear);
        if (full) {
          anchors.push({ y: cur.y, date: full, narrs: [], paidOut: null, paidIn: null, balance: null });
        }
      }
    }
    if (!anchors.length) continue;

    for (const it of table) {
      if (it.x < 75) continue;
      let best = null, dist = Infinity;
      for (const a of anchors) {
        const d = Math.abs(it.y - a.y);
        if (d < dist) { dist = d; best = a; }
      }
      if (!best || dist > 30) continue;
      if (it.x < 350) best.narrs.push(it);
      else if (it.x < 425) { const v = parseNum(it.str); if (v !== null) best.paidOut = v; }
      else if (it.x < 502) { const v = parseNum(it.str); if (v !== null) best.paidIn = v; }
      else { const v = parseNum(it.str); if (v !== null) best.balance = v; }
    }

    for (const a of anchors) {
      a.narrs.sort((u, v) => v.y - u.y || u.x - v.x);
      const desc = a.narrs.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() || 'AltBank Transaction';
      const isCredit = a.paidIn !== null && a.paidIn > 0;
      const amount = isCredit ? a.paidIn : a.paidOut ?? 0;
      if (!amount || amount <= 0) continue;
      const type = isCredit ? 'credit' : 'debit';
      txs.push({
        id: `altm-${a.date}-${txs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description: desc,
        amount,
        type,
        balance: a.balance ?? undefined,
        category: categorize(desc, type),
        currency: 'NGN',
        source: 'AltBank',
      });
    }
  }
  return txs;
}

// 3. MoMo PSB (MoMo_PSB_*.pdf)
async function parseMoMo(doc) {
  const txs = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = await getPageItems(await doc.getPage(p));
    const header = items.find((it) => it.str.includes('Trans Details') || it.str.includes('Debit('));
    const maxY = header ? header.y - 6 : 1020;
    const table = items.filter((it) => it.y < maxY && it.y > 24);

    const anchors = table
      .filter((it) => it.x < 92 && normalizeDate(it.str))
      .sort((a, b) => b.y - a.y)
      .map((it) => ({
        y: it.y,
        date: normalizeDate(it.str),
        refs: [],
        narrs: [],
        debit: null,
        credit: null,
        balance: null,
      }));
    if (!anchors.length) continue;

    for (const it of table) {
      if (it.x < 92) continue;
      // MoMo descriptions wrap BELOW the anchor row (it.y <= a.y + 4)
      let best = null, dist = Infinity;
      for (const a of anchors) {
        const d = a.y - it.y;
        if (d >= -6 && d < 50 && Math.abs(d) < dist) {
          dist = Math.abs(d);
          best = a;
        }
      }
      if (!best) continue;
      if (it.x < 330) best.refs.push(it);
      else if (it.x < 525) best.narrs.push(it);
      else if (it.x < 605) { const v = parseNum(it.str); if (v !== null) best.debit = v; }
      else if (it.x < 690) { const v = parseNum(it.str); if (v !== null) best.credit = v; }
      else if (it.x >= 760) { const v = parseNum(it.str); if (v !== null) best.balance = v; }
    }

    for (const a of anchors) {
      a.refs.sort((u, v) => v.y - u.y || u.x - v.x);
      a.narrs.sort((u, v) => v.y - u.y || u.x - v.x);
      const ref = a.refs.map((r) => r.str).join('').trim();
      const desc = a.narrs.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() || 'MoMo PSB Transaction';
      const isCredit = a.credit !== null && a.credit > 0;
      const amount = isCredit ? a.credit : a.debit ?? 0;
      if (!amount || amount <= 0) continue;
      const type = isCredit ? 'credit' : 'debit';
      txs.push({
        id: `momo-${a.date}-${ref.slice(-8) || txs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description: desc,
        amount,
        type,
        balance: a.balance ?? undefined,
        category: categorize(desc, type),
        currency: 'NGN',
        source: 'MoMo PSB',
        reference: ref || undefined,
      });
    }
  }
  return txs;
}

// 4. GTBank (GTBank_*.pdf)
async function parseGTBank(doc) {
  const txs = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = await getPageItems(await doc.getPage(p));
    const header = items.find((it) => it.str === 'Trans. Date' || it.str === 'Debits');
    const maxY = header ? header.y - 4 : 560;
    const table = items.filter((it) => it.y < maxY && it.y > 20);

    const anchors = table
      .filter((it) => it.x < 75 && normalizeDate(it.str))
      .sort((a, b) => b.y - a.y)
      .map((it) => ({
        y: it.y,
        date: normalizeDate(it.str),
        refs: [],
        remarks: [],
        debit: null,
        credit: null,
        balance: null,
      }));
    if (!anchors.length) continue;

    for (const it of table) {
      if (it.x < 75) continue;
      let best = null, dist = Infinity;
      for (const a of anchors) {
        const d = Math.abs(it.y - a.y);
        if (d < dist) { dist = d; best = a; }
      }
      const maxDist = it.x >= 590 ? 40 : 18;
      if (!best || dist > maxDist) continue;
      if (it.x >= 145 && it.x < 245) best.refs.push(it);
      else if (it.x >= 245 && it.x < 340) { const v = parseNum(it.str); if (v !== null) best.debit = v; }
      else if (it.x >= 340 && it.x < 430) { const v = parseNum(it.str); if (v !== null) best.credit = v; }
      else if (it.x >= 430 && it.x < 505) { const v = parseNum(it.str); if (v !== null) best.balance = v; }
      else if (it.x >= 590) best.remarks.push(it);
    }

    for (const a of anchors) {
      a.remarks.sort((u, v) => v.y - u.y || u.x - v.x);
      const ref = a.refs.map((r) => r.str).join('').trim();
      const desc = a.remarks.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() || 'GTBank Transaction';
      const isCredit = a.credit !== null && a.credit > 0;
      const amount = isCredit ? a.credit : a.debit ?? 0;
      if (!amount || amount <= 0) continue;
      const type = isCredit ? 'credit' : 'debit';
      txs.push({
        id: `gtb-${a.date}-${txs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description: desc,
        amount,
        type,
        balance: a.balance ?? undefined,
        category: categorize(desc, type),
        currency: 'NGN',
        source: 'GTBank',
        reference: ref || undefined,
      });
    }
  }
  return txs;
}

// 5. PocketApp / Abeg Historical Statement (PocketApp_*.pdf)
async function parsePocketApp(doc) {
  const txs = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = await getPageItems(await doc.getPage(p));
    const header = items.find((it) => it.str === 'Transaction ID' || it.str === 'Memo');
    const maxY = header ? header.y - 6 : 740;
    const table = items.filter((it) => it.y < maxY && it.y > 55);

    const anchors = table
      .filter((it) => it.x < 85 && /^\d{2}\/\d{2}\/\d{2}$/.test(it.str))
      .sort((a, b) => b.y - a.y)
      .map((it) => ({
        y: it.y,
        date: normalizeDate(it.str),
        memos: [],
        refs: [],
        credit: null,
        debit: null,
        balance: null,
      }));
    if (!anchors.length) continue;

    for (const it of table) {
      if (it.x < 85) continue;
      // PocketApp wraps memo & txId BELOW the date row (a.y >= it.y - 4)
      let best = null, dist = Infinity;
      for (const a of anchors) {
        const d = a.y - it.y;
        if (d >= -6 && d < 72 && Math.abs(d) < dist) {
          dist = Math.abs(d);
          best = a;
        }
      }
      if (!best) continue;
      if (it.x < 205) best.memos.push(it);
      else if (it.x < 340) best.refs.push(it);
      else if (it.x < 440) { const v = parseNum(it.str); if (v !== null) best.credit = Math.abs(v); }
      else if (it.x < 515) { const v = parseNum(it.str); if (v !== null) best.debit = Math.abs(v); }
      else { const v = parseNum(it.str); if (v !== null) best.balance = v; }
    }

    for (const a of anchors) {
      a.memos.sort((u, v) => v.y - u.y || u.x - v.x);
      a.refs.sort((u, v) => v.y - u.y || u.x - v.x);
      const ref = a.refs.map((r) => r.str).join('').trim();
      const desc = a.memos.map((n) => n.str).join(' ').replace(/\s+/g, ' ').trim() || 'PocketApp Transaction';

      const isCredit = a.credit !== null && a.credit > 0;
      const amount = isCredit ? a.credit : a.debit ?? 0;
      if (!amount || amount <= 0) continue;
      const type = isCredit ? 'credit' : 'debit';

      txs.push({
        id: `pkt-${a.date}-${ref.slice(-10) || txs.length}-${Math.round(amount * 100)}`,
        date: a.date,
        description: desc,
        amount,
        type,
        balance: a.balance ?? undefined,
        category: categorize(desc, type),
        currency: 'NGN',
        source: 'PocketApp (Historical)',
        reference: ref || undefined,
        archived: true,
      });
    }
  }
  return txs;
}

const files = fs.readdirSync(stmtDir).filter((f) => f.endsWith('.pdf')).sort();
const seen = new Map();
let seq = 0;
let totalParsed = 0;
let duplicatesRemoved = 0;
let filesOpened = 0;
const lockedFiles = [];
const perBank = {};

// Process AltBank On-Demand first (they have exact references), then Monthly, MoMo, GTBank, PocketApp
const orderedFiles = [
  ...files.filter((f) => f.includes('Personal_Protected')),
  ...files.filter((f) => f.startsWith('AltBank_')),
  ...files.filter((f) => f.startsWith('MoMo_')),
  ...files.filter((f) => f.startsWith('GTBank_')),
  ...files.filter((f) => f.startsWith('PocketApp_')),
];

for (const fname of orderedFiles) {
  const full = path.join(stmtDir, fname);
  let doc = null;
  let txs = [];

  if (fname.includes('Personal_Protected')) {
    const pws = [ALTBANK_ONDEMAND_PW, ALTBANK_MONTHLY_PW, ''].filter((x, i, a) => a.indexOf(x) === i);
    doc = await openPdfWithPasswords(full, pws);
    if (doc) txs = await parseAltBankOnDemand(doc);
  } else if (fname.startsWith('AltBank_')) {
    const pws = [ALTBANK_MONTHLY_PW, ALTBANK_ONDEMAND_PW, ''].filter((x, i, a) => a.indexOf(x) === i);
    doc = await openPdfWithPasswords(full, pws);
    if (doc) txs = await parseAltBankMonthly(doc, fname);
  } else if (fname.startsWith('MoMo_')) {
    const pws = [MOMO_PW, ''].filter((x, i, a) => a.indexOf(x) === i);
    doc = await openPdfWithPasswords(full, pws);
    if (doc) txs = await parseMoMo(doc);
  } else if (fname.startsWith('GTBank_')) {
    const pws = [GTBANK_PW, extraGtbankPw, ''].filter((x, i, a) => a.indexOf(x) === i);
    doc = await openPdfWithPasswords(full, pws);
    if (doc) txs = await parseGTBank(doc);
  } else if (fname.startsWith('PocketApp_')) {
    doc = await openPdfWithPasswords(full, ['']);
    if (doc) txs = await parsePocketApp(doc);
  }

  if (!doc) {
    lockedFiles.push(fname);
    continue;
  }

  filesOpened++;
  totalParsed += txs.length;

  for (const tx of txs) {
    const balKey = tx.balance !== undefined ? Math.round(tx.balance * 100) : 'nb';
    // Deduplicate across AltBank On-Demand & AltBank Monthly using source + date + type + amount + balance
    const fp = `${tx.source}|${tx.date}|${tx.type}|${Math.round(tx.amount * 100)}|${balKey}`;
    if (seen.has(fp)) {
      duplicatesRemoved++;
    } else {
      seen.set(fp, { ...tx, _seq: seq++ });
      perBank[tx.source] = (perBank[tx.source] || 0) + 1;
    }
  }
}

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
      accountLabel: 'All Banks (AltBank · GTBank · MoMo)',
      accountHolder: process.env.ACCOUNT_HOLDER || 'Account Holder',
      currency: 'NGN',
      lastMergedAt: new Date().toISOString(),
      filesMerged: filesOpened,
      duplicatesRemoved,
      pendingDownloadsCount: lockedFiles.length,
      transactions: merged,
    },
    null,
    2
  )
);

console.log(`Opened ${filesOpened} / ${orderedFiles.length} PDFs (${lockedFiles.length} still locked).`);
console.log(`Merged ${merged.length} unique transactions (${duplicatesRemoved} duplicates removed from ${totalParsed} total rows).`);
console.log(`Date span: ${merged[merged.length - 1]?.date} → ${merged[0]?.date}`);
console.log('By bank:', perBank);
if (lockedFiles.length) {
  console.log('Locked files:', lockedFiles.slice(0, 6).join(', '), lockedFiles.length > 6 ? `(+${lockedFiles.length - 6} more)` : '');
}
