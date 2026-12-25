import {
  BankTransaction,
  CryptoWallet,
  DisplayCurrency,
  InsightThread,
  TxCategory,
  Waypoint,
} from '../types/finance';
import { formatMoneyFromNgn, formatUsd } from '../i18n/strings';

export interface FinancialSnapshot {
  bankBalanceNgn: number;
  cryptoTotalUsd: number;
  cryptoTotalNgn: number;
  netWorthNgn: number;
  inflow30dNgn: number;
  outflow30dNgn: number;
  net30dNgn: number;
  avgDailySpendNgn: number;
  projected30dBalanceNgn: number;
  runwayDays: number | null;
  topCategories: { category: TxCategory; amountNgn: number; share: number }[];
  dailySeries: { label: string; balanceNgn: number }[];
  compassHealth: 'calm' | 'watch' | 'tight';
  compassScore: number;
  insights: InsightThread[];
  waypoints: Waypoint[];
}

export function isSelfTransfer(tx: BankTransaction): boolean {
  const d = tx.description.toLowerCase();
  if (/(self transfer|own account|internal transfer|transfer to self|between own accounts)/.test(d)) {
    return true;
  }
  return false;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function analyzeFinances(
  transactions: BankTransaction[],
  wallets: CryptoWallet[],
  ngnPerUsd: number,
  displayCurrency: DisplayCurrency
): FinancialSnapshot {
  const fmt = (ngn: number, compact = false) =>
    formatMoneyFromNgn(ngn, displayCurrency, ngnPerUsd, compact);

  const now = new Date();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthProgress = Math.min(1, dayOfMonth / daysInMonth);
  const hour = now.getHours();
  const todayDow = now.getDay();

  const timeGreeting =
    hour < 12 ? 'this morning' : hour < 17 ? 'this afternoon' : hour < 21 ? 'this evening' : 'tonight';

  const cryptoTotalUsd = wallets.reduce((sum, w) => sum + (w.totalUsd || 0), 0);
  const cryptoTotalNgn = cryptoTotalUsd * ngnPerUsd;

  // Per-bank latest balances (active accounts only — exclude archived historical accounts)
  const latestByBank = new Map<string, number>();
  for (const t of transactions) {
    if (t.archived) continue;
    if (!latestByBank.has(t.source) && typeof t.balance === 'number' && !isNaN(t.balance)) {
      latestByBank.set(t.source, t.balance);
    }
  }
  let bankBalanceNgn = 0;
  for (const bal of latestByBank.values()) bankBalanceNgn += bal;
  const netWorthNgn = Math.max(0, bankBalanceNgn) + cryptoTotalNgn;

  // 30-day window relative to latest transaction
  const anchorStr = transactions[0]?.date || now.toISOString().slice(0, 10);
  const anchorDate = new Date(anchorStr);
  const windowStart = new Date(anchorDate);
  windowStart.setDate(windowStart.getDate() - 30);
  const cutoffStr = windowStart.toISOString().slice(0, 10);

  let inflow30dNgn = 0;
  let outflow30dNgn = 0;
  let selfTransferCount = 0;
  const catMap = new Map<TxCategory, number>();
  let catTotal = 0;

  // 6-month monthly outflow + weekday spend patterns (last 180 days)
  const sixMoStart = new Date(anchorDate);
  sixMoStart.setMonth(sixMoStart.getMonth() - 6);
  const sixMoCutoff = sixMoStart.toISOString().slice(0, 10);

  const monthlyOut = new Map<string, number>();
  const dowTotals = [0, 0, 0, 0, 0, 0, 0];
  const dowDays = [new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>()];

  // Current calendar month spend (matching latest transaction's YYYY-MM)
  const currentYm = anchorStr.slice(0, 7);
  let currentMonthOut = 0;
  let currentMonthIn = 0;

  for (const t of transactions) {
    if (t.date < sixMoCutoff) break;
    if (isSelfTransfer(t)) {
      if (t.date >= cutoffStr) selfTransferCount++;
      continue;
    }

    const ym = t.date.slice(0, 7);
    if (t.type === 'debit') {
      monthlyOut.set(ym, (monthlyOut.get(ym) || 0) + t.amount);
      const d = new Date(`${t.date}T12:00:00`);
      const dow = d.getDay();
      dowTotals[dow] += t.amount;
      dowDays[dow].add(t.date);
    }

    if (ym === currentYm) {
      if (t.type === 'debit') currentMonthOut += t.amount;
      else currentMonthIn += t.amount;
    }

    if (t.date >= cutoffStr) {
      if (t.type === 'credit') {
        inflow30dNgn += t.amount;
      } else {
        outflow30dNgn += t.amount;
        catMap.set(t.category, (catMap.get(t.category) || 0) + t.amount);
        catTotal += t.amount;
      }
    }
  }

  const net30dNgn = inflow30dNgn - outflow30dNgn;
  const avgDailySpendNgn = outflow30dNgn / 30;
  const projected30dBalanceNgn = bankBalanceNgn + net30dNgn;
  const runwayDays = avgDailySpendNgn > 0 ? Math.round(netWorthNgn / avgDailySpendNgn) : null;

  const topCategories = Array.from(catMap.entries())
    .map(([category, amountNgn]) => ({
      category,
      amountNgn,
      share: catTotal > 0 ? amountNgn / catTotal : 0,
    }))
    .sort((a, b) => b.amountNgn - a.amountNgn)
    .slice(0, 5);

  // Build 6-month series (chronological)
  const monthEntries = Array.from(monthlyOut.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-6);

  const completedMonths = monthEntries.filter(([ym]) => ym !== currentYm);
  const avgMonthlyOut =
    completedMonths.length > 0
      ? completedMonths.reduce((s, [, v]) => s + v, 0) / completedMonths.length
      : Math.max(outflow30dNgn, 100_000);

  const monthSpendRatio = avgMonthlyOut > 0 ? Math.min(1.4, currentMonthOut / avgMonthlyOut) : 0;

  // Weekday averages
  const dowAvgs = dowTotals.map((sum, i) => (dowDays[i].size > 0 ? sum / dowDays[i].size : 0));
  const overallDowAvg = dowAvgs.reduce((a, b) => a + b, 0) / 7;
  const todayAvg = dowAvgs[todayDow];
  const todayDeltaPct = overallDowAvg > 0 ? Math.round(((todayAvg - overallDowAvg) / overallDowAvg) * 100) : 0;

  const dailySeries = [
    { label: '30d ago', balanceNgn: Math.max(0, bankBalanceNgn - net30dNgn) },
    { label: 'Now', balanceNgn: Math.max(0, bankBalanceNgn) },
  ];

  // Compass score
  const savingsRatio = inflow30dNgn > 0 ? net30dNgn / inflow30dNgn : -0.2;
  const runwayBonus = runwayDays ? Math.min(35, Math.round(runwayDays / 3)) : 20;
  const compassScore = Math.max(15, Math.min(98, Math.round(45 + savingsRatio * 40 + runwayBonus)));
  const compassHealth: 'calm' | 'watch' | 'tight' =
    compassScore >= 65 ? 'calm' : compassScore >= 40 ? 'watch' : 'tight';

  const monthlyBaseline = Math.max(avgMonthlyOut, 50_000);

  // Adaptive Waypoints that shift automatically with spending capability & wealth
  const roundCleanNgn = (val: number): number => {
    if (val >= 5_000_000) return Math.ceil(val / 500_000) * 500_000;
    if (val >= 1_000_000) return Math.ceil(val / 250_000) * 250_000;
    if (val >= 250_000) return Math.ceil(val / 50_000) * 50_000;
    return Math.ceil(val / 25_000) * 25_000;
  };

  // 1. Adaptive Runway Cushion: shifts from 1mo → 2mo → 3mo → 6mo → 12mo as wealth grows
  const runwayMultipliers = [1, 2, 3, 6, 12];
  const nextRunwayMult =
    runwayMultipliers.find((m) => netWorthNgn < monthlyBaseline * m * 0.95) || 12;
  const runwayTargetNgn = roundCleanNgn(monthlyBaseline * nextRunwayMult);

  // 2. Adaptive Next Wealth Step: always a reachable stretch above current net worth & spend capability
  const wealthFloor = Math.max(netWorthNgn * 1.45, monthlyBaseline * 1.5);
  const nextWealthTargetNgn = roundCleanNgn(
    Math.abs(wealthFloor - runwayTargetNgn) < monthlyBaseline * 0.4
      ? runwayTargetNgn * 1.5
      : wealthFloor
  );

  // 3. Adaptive On-Chain Dollar Reserve: shifts up in clean USD rungs as crypto grows
  const usdRungs = [150, 250, 500, 1000, 2500, 5000, 10000, 25000];
  const nextUsdRung =
    usdRungs.find((r) => cryptoTotalUsd < r * 0.92) || Math.ceil((cryptoTotalUsd * 1.5) / 5000) * 5000;

  const waypoints: Waypoint[] = [
    {
      id: 'wp-runway',
      title: `${nextRunwayMult}-Month Cushion`,
      targetAmountNgn: runwayTargetNgn,
      currentAmountNgn: netWorthNgn,
      note: `Scaled to your ${fmt(monthlyBaseline, true)}/mo real spending rhythm.`,
    },
    {
      id: 'wp-wealth',
      title: 'Next Wealth Milestone',
      targetAmountNgn: nextWealthTargetNgn,
      currentAmountNgn: netWorthNgn,
      note: 'Shifts upward automatically as your net worth and cash flow grow.',
    },
    {
      id: 'wp-crypto',
      title: `${formatUsd(nextUsdRung)} On-Chain Reserve`,
      targetAmountNgn: nextUsdRung * ngnPerUsd,
      currentAmountNgn: cryptoTotalNgn,
      note: 'Next dollar-denominated step across your Solana wallets.',
    },
  ];

  // Contextual, visual-first recommendations (no extraneous kickers!)
  const insights: InsightThread[] = [];

  // 1. Contextual Month-Pacing & Time-of-Day Recommendation
  const phaseLabel =
    dayOfMonth <= 10
      ? 'Early in the month'
      : dayOfMonth <= 20
      ? 'Mid-month'
      : 'Final stretch';

  const pacingAhead = monthSpendRatio <= monthProgress + 0.08;
  const dailySafeBudget = Math.max(
    0,
    (avgMonthlyOut - currentMonthOut) / Math.max(1, daysInMonth - dayOfMonth + 1)
  );

  insights.push({
    id: 'ctx-pace',
    kind: 'prediction',
    author: phaseLabel,
    timestamp: `Day ${dayOfMonth} of ${daysInMonth}`,
    headline: pacingAhead
      ? `You're pacing calmly ${timeGreeting}.`
      : `Spending is moving faster than the month.`,
    summary: pacingAhead
      ? `Keeping daily spend near ${fmt(dailySafeBudget, true)} leaves room to spare.`
      : `You're at ${Math.round(monthSpendRatio * 100)}% of your usual month on day ${dayOfMonth}.`,
    sentiment: pacingAhead ? 'positive' : 'attention',
    visual: {
      type: 'arc',
      progress: Math.min(1, monthSpendRatio),
      secondaryProgress: monthProgress,
      centerLabel: `${Math.round(monthSpendRatio * 100)}%`,
    },
    details: [
      `This month so far: ${fmt(currentMonthOut)} out · ${fmt(currentMonthIn)} in`,
      `Typical full month: ${fmt(avgMonthlyOut)}`,
      `Records synced through ${anchorStr}`,
    ],
  });

  // 2. Contextual Day-of-Week Pattern (Mon–Sun animated bars)
  const isHeavyDay = todayDeltaPct >= 12;
  const isLightDay = todayDeltaPct <= -12;
  insights.push({
    id: 'ctx-weekday',
    kind: 'advice',
    author: DAY_FULL[todayDow],
    timestamp: 'Weekly rhythm',
    headline: isHeavyDay
      ? `${DAY_FULL[todayDow]}s tend to be heavier spend days.`
      : isLightDay
      ? `${DAY_FULL[todayDow]}s are usually your calmest days.`
      : `${DAY_FULL[todayDow]}s sit right on your steady rhythm.`,
    summary: isHeavyDay
      ? `You average ${fmt(todayAvg, true)} on ${DAY_FULL[todayDow]}s — a quick pause before transfers helps.`
      : `Your typical ${DAY_FULL[todayDow]} averages ${fmt(todayAvg, true)} across your accounts.`,
    sentiment: isHeavyDay ? 'attention' : 'positive',
    visual: {
      type: 'weekBars',
      bars: DAY_LABELS.map((lbl, i) => ({
        label: lbl,
        value: dowAvgs[i],
        isToday: i === todayDow,
      })),
    },
    details: [
      `${DAY_FULL[todayDow]} average: ${fmt(todayAvg)} (${todayDeltaPct >= 0 ? '+' : ''}${todayDeltaPct}% vs normal)`,
      `Overall daily average: ${fmt(overallDowAvg)}`,
      selfTransferCount > 0
        ? `${selfTransferCount} internal self-transfers excluded for accuracy.`
        : 'Based on your last 6 months of real spending.',
    ],
  });

  // 3. 6-Month Cash Flow Trajectory (animated SVG curve)
  if (monthEntries.length >= 2) {
    const prevMo = monthEntries[monthEntries.length - 2]?.[1] || avgMonthlyOut;
    const trendDown = outflow30dNgn <= prevMo;
    insights.push({
      id: 'ctx-trend',
      kind: 'prediction',
      author: '6-month flow',
      timestamp: 'Trend',
      headline: trendDown
        ? `Your 30-day outflow cooled to ${fmt(outflow30dNgn, true)}.`
        : `Recent outflow rose to ${fmt(outflow30dNgn, true)}.`,
      summary: trendDown
        ? `That's lighter than your ${fmt(avgMonthlyOut, true)} monthly average.`
        : `Trims of ${fmt((outflow30dNgn - avgMonthlyOut) / 30, true)}/day bring you back to baseline.`,
      sentiment: trendDown ? 'positive' : 'attention',
      visual: {
        type: 'sparkline',
        points: monthEntries.map(([ym, v]) => ({
          label: ym.slice(5),
          value: v,
        })),
      },
      details: monthEntries
        .slice(-4)
        .reverse()
        .map(([ym, v]) => `${ym}: ${fmt(v)} spent`),
    });
  }

  // 4. Top Spending Split (animated horizontal proportion bar)
  if (topCategories.length > 0) {
    const top = topCategories[0];
    const pct = Math.round(top.share * 100);
    insights.push({
      id: 'ctx-split',
      kind: 'optimization',
      author: 'Where it goes',
      timestamp: '30d mix',
      headline: `${top.category} makes up ${pct}% of recent spend.`,
      summary: `A gentle 15% ease here frees up ${fmt(top.amountNgn * 0.15, true)} next month.`,
      sentiment: pct > 45 ? 'attention' : 'neutral',
      visual: {
        type: 'splitBar',
        segments: topCategories.slice(0, 3).map((c) => ({
          label: c.category,
          share: c.share,
        })),
      },
      details: topCategories
        .slice(0, 4)
        .map((c) => `${c.category}: ${fmt(c.amountNgn)} (${Math.round(c.share * 100)}%)`),
    });
  }

  // 5. On-Chain Dollar Cushion (animated reserve arc)
  const usdcTotal = wallets.reduce(
    (s, w) => s + w.tokens.filter((t) => t.symbol === 'USDC').reduce((a, b) => a + b.amount, 0),
    0
  );
  const reserveRatio = Math.min(1, cryptoTotalUsd / 250);
  insights.push({
    id: 'ctx-crypto',
    kind: 'crypto',
    author: 'On-chain',
    timestamp: 'Solana',
    headline:
      usdcTotal > 0
        ? `${formatUsd(usdcTotal)} sits steady as your dollar cushion.`
        : `${formatUsd(cryptoTotalUsd)} tracked on Solana.`,
    summary: `Roughly ${fmt(cryptoTotalNgn, true)} held outside local currency swings.`,
    sentiment: 'positive',
    visual: {
      type: 'arc',
      progress: Math.max(0.08, reserveRatio),
      centerLabel: formatUsd(cryptoTotalUsd),
    },
    details: wallets.map(
      (w) =>
        `${w.label}: ${w.solBalance.toFixed(4)} SOL${
          w.tokens.length ? ` + ${w.tokens.map((t) => `${t.amount.toFixed(2)} ${t.symbol}`).join(', ')}` : ''
        }`
    ),
  });

  return {
    bankBalanceNgn,
    cryptoTotalUsd,
    cryptoTotalNgn,
    netWorthNgn,
    inflow30dNgn,
    outflow30dNgn,
    net30dNgn,
    avgDailySpendNgn,
    projected30dBalanceNgn,
    runwayDays,
    topCategories,
    dailySeries,
    compassHealth,
    compassScore,
    insights,
    waypoints,
  };
}
