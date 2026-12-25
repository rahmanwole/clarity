import { FinancialSnapshot } from '../engine/analytics';

const isWebRuntime = () =>
  typeof window !== 'undefined' && typeof document !== 'undefined';

const DEFAULT_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const DECISIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/decisions';

interface DecisionResponse {
  answers?: Record<
    string,
    {
      type: 'score' | 'choice' | 'noul';
      score?: number;
      choice?: string;
      noul?: number;
      confidence?: number;
    }
  >;
}

async function callDecisionsApi(
  input: string,
  questions: Record<string, any>
): Promise<DecisionResponse | null> {
  const useProxy = isWebRuntime();
  const apiKey = (process.env.EXPO_PUBLIC_GEMINI_API_KEY || DEFAULT_API_KEY).trim();
  if (!useProxy && !apiKey) return null;

  const url = useProxy
    ? '/api/decisions'
    : `${DECISIONS_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/gemini-decision-1',
        input,
        questions,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as DecisionResponse;
  } catch {
    return null;
  }
}

/**
 * Uses Gemini Decision 1 (zero output tokens) to rank contextual
 * recommendations by real-time relevance (day of month, weekday, time of day,
 * spending pace, and reserves) and calibrate the Compass bearing.
 */
export async function rankRecommendationsWithDecisions(
  snapshot: FinancialSnapshot
): Promise<{
  rankedIds: string[];
  calibratedHealth?: 'calm' | 'watch' | 'tight';
} | null> {
  if (snapshot.insights.length === 0) return null;

  const now = new Date();
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayName = dayNames[now.getDay()];
  const hour = now.getHours();
  const timeOfDay =
    hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'late night';

  const input = [
    `Current moment: ${dayName} ${timeOfDay}, day ${now.getDate()} of the month.`,
    `30-day real inflow: ₦${Math.round(snapshot.inflow30dNgn)}, 30-day real outflow: ₦${Math.round(snapshot.outflow30dNgn)}, net: ₦${Math.round(snapshot.net30dNgn)}.`,
    `Daily average spend: ₦${Math.round(snapshot.avgDailySpendNgn)}. Crypto dollar reserve: $${snapshot.cryptoTotalUsd.toFixed(2)}.`,
    `Candidate cards:`,
    ...snapshot.insights.map(
      (ins) => `- [${ins.id}] (${ins.sentiment}): "${ins.headline}" — ${ins.summary}`
    ),
  ].join('\n');

  const questions: Record<string, any> = {
    overall_health: {
      type: 'choice',
      instructions:
        'Classify the user current financial posture for a calm personal finance compass.',
      criteria: {
        calm: 'Healthy pace, inflows cover spending or strong reserve cushion',
        watch: 'Slightly elevated spending or thin buffer worth mindful pacing',
        tight: 'Spending significantly outpacing income with low liquid buffer',
      },
    },
  };

  for (const ins of snapshot.insights) {
    questions[`rank_${ins.id}`] = {
      type: 'score',
      instructions: `How immediately useful, timely, and actionable is showing card [${ins.id}] FIRST right now on ${dayName} ${timeOfDay} (day ${now.getDate()})?`,
      criteria: [
        'Low priority right now',
        'Good background context',
        'Helpful to review today',
        'Most important card to show first right now',
      ],
    };
  }

  const data = await callDecisionsApi(input, questions);
  if (!data?.answers) return null;

  const scored = snapshot.insights.map((ins, idx) => ({
    id: ins.id,
    score: data.answers?.[`rank_${ins.id}`]?.score ?? 0,
    origIdx: idx,
  }));

  scored.sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);

  const healthChoice = data.answers.overall_health?.choice;
  const calibratedHealth =
    healthChoice === 'calm' || healthChoice === 'watch' || healthChoice === 'tight'
      ? healthChoice
      : undefined;

  return {
    rankedIds: scored.map((s) => s.id),
    calibratedHealth,
  };
}

/**
 * Fast, zero-output-token intent & follow-up classifier for Clarity Chat.
 */
export async function classifyChatIntent(
  question: string,
  previousUserQuestion?: string
): Promise<{ intent: string; isFollowUp: boolean } | null> {
  const input = previousUserQuestion
    ? `Previous user message: "${previousUserQuestion}"\nCurrent user message: "${question}"`
    : `Current user message: "${question}"`;

  const data = await callDecisionsApi(input, {
    intent: {
      type: 'choice',
      instructions: 'Classify what financial tool/lookup the current user message needs.',
      criteria: {
        person_lookup: 'Asking about money sent to or received from a specific person or family member',
        specific_transaction: 'Looking up a specific amount, merchant, or individual transfer',
        spending_summary: 'Asking for totals, categories, monthly/yearly trends, or bank breakdowns',
        forecast_advice: 'Asking for predictions, budgeting tips, or ways to save money',
        wallet_balance: 'Asking about current bank balances or Solana crypto wallet holdings',
      },
    },
    is_followup: {
      type: 'noul',
      instructions:
        'Does the current user message depend on the person, bank, or topic from the previous user message?',
    },
  });

  if (!data?.answers) return null;
  return {
    intent: data.answers.intent?.choice || 'spending_summary',
    isFollowUp: (data.answers.is_followup?.noul ?? 0) >= 0.55,
  };
}
