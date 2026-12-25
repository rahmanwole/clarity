import { BankTransaction, ChatChartSpec, CryptoWallet, DisplayCurrency, LanguageCode, MemoryItem } from '../types/finance';
import { FinancialSnapshot } from '../engine/analytics';
import { executeAITool, GEMINI_TOOL_DECLARATIONS } from '../engine/aiTools';
import { classifyChatIntent } from './decisions';

const isWebRuntime = () =>
  typeof window !== 'undefined' && typeof document !== 'undefined';

const DEFAULT_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface ClarityAIReply {
  text: string;
  chart?: ChatChartSpec;
}

export async function askClarityAI(params: {
  question: string;
  history: ChatTurn[];
  transactions: BankTransaction[];
  wallets: CryptoWallet[];
  snapshot: FinancialSnapshot;
  currency: DisplayCurrency;
  ngnPerUsd: number;
  language: LanguageCode;
  memories?: MemoryItem[];
  onSaveMemory?: (fact: string) => void;
  onForgetMemory?: (query: string) => void;
  customApiKey?: string;
}): Promise<ClarityAIReply> {
  const useServerProxy = isWebRuntime() && !params.customApiKey;
  const apiKey = (params.customApiKey || DEFAULT_API_KEY).trim();
  if (!useServerProxy && !apiKey) {
    throw new Error('Gemini API key not configured.');
  }

  const earliest = params.transactions[params.transactions.length - 1]?.date || 'N/A';
  const latest = params.transactions[0]?.date || 'N/A';
  const todayStr = new Date().toISOString().slice(0, 10);

  const prevUserMsg = [...params.history].reverse().find((h) => h.role === 'user')?.text;
  const routing = await classifyChatIntent(params.question, prevUserMsg);
  const routingHint = routing
    ? `\nCalibrated intent signal (from Gemini Decision 1): intent=${routing.intent}, is_followup=${routing.isFollowUp}.`
    : '';

  const memoryBlock =
    params.memories && params.memories.length > 0
      ? `\nSAVED USER MEMORIES (always apply these facts automatically):\n${params.memories
          .map((m) => `- ${m.fact}`)
          .join('\n')}`
      : '';

  const systemInstruction = `You are Clarity, a sharp, warm personal finance companion inside an iMessage-style chat.
Today's date is ${todayStr}.
The user's merged financial dataset covers ${earliest} to ${latest} (${params.transactions.length} unique transactions across connected bank accounts and live Solana wallets). Display currency: ${params.currency} (FX ₦${params.ngnPerUsd}/USD).${routingHint}${memoryBlock}

CRITICAL DATA & TOOL RULES:
- ALWAYS call your tools (find_person, search_transactions, get_summary, get_wallets) to look up real numbers before answering any question about spending, income, people, dates, or accounts. NEVER guess or recall numbers from memory.
- Whenever the user shares a lasting personal fact, relationship (e.g. "X is my brother/sister/mom/friend"), income source, or correction about an account/person, call save_memory({ fact }) so you remember it in future chats, and briefly acknowledge that you noted it.
- If the user asks you to forget or correct a saved memory, call forget_memory({ query }).
- When asked about a person (or a follow-up question referring to a person/period discussed earlier in the chat), call find_person with their name and the exact date range (or omit start_date/end_date for all-time totals!).
- If the user mentions a specific transaction amount (e.g. "I remember sending ₦30,000"), ALSO call search_transactions with min_amount/max_amount so you can verify who received that exact amount and check if it was a different person or a different account!
- If find_person returns multiple distinct people, list each clearly or clarify which one they mean.
- Whenever the user asks for a graph, chart, plot, or diagram (e.g. "show a graph of my grocery spending this year on a monthly basis" or "merchant A + merchant B in 3-month groups"), ALWAYS pass all aliases in one search_transactions({ queries: [...] }) call so you get EXACT pre-computed byQuarter (3-month groups), byMonth, and byYear totals — copy those exact numbers verbatim into render_chart without doing mental arithmetic! Keep your accompanying text short (1–3 lines).
- Maintain full conversation context across follow-up turns (e.g. if they told you "my brother is Alex" or just asked about "Sam", keep that context when they say "what about last month?" or "which bank?").

FORMATTING & TONE:
- Sound like a calm, thoughtful friend texting in iMessage — direct, concise, no robotic filler ("Sure! Here is...").
- Use **bold** for key totals, dates, and names.
- Use clean "• " bullets for short breakdowns (by bank or by month) when helpful.
- Keep answers crisp (2–6 short lines) unless the user asks for a full list.`;

  // Build clean multi-turn contents
  const contents: any[] = [
    ...params.history.slice(-10).map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: params.question }],
    },
  ];

  let attachedChart: ChatChartSpec | undefined;

  // Only expose render_chart when the user explicitly asks for a visual/graph/chart/diagram
  const wantsVisual =
    /\b(chart|graph|plot|diagram|visual|visualize|visualise|bar\s+chart|line\s+chart|pie\s+chart|ring\s+chart|histogram)\b/i.test(
      params.question
    );
  const activeTools = wantsVisual
    ? GEMINI_TOOL_DECLARATIONS
    : GEMINI_TOOL_DECLARATIONS.filter((t) => t.name !== 'render_chart');

  // Up to 5 tool-calling rounds so Gemini can fetch data AND render a chart cleanly
  for (let step = 0; step < 5; step++) {
    const endpoint = useServerProxy
      ? '/api/gemini'
      : `${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ functionDeclarations: activeTools }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 650,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini error (${res.status}): ${errText.slice(0, 140)}`);
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const parts: any[] = candidate?.content?.parts || [];

    const functionCalls = parts.filter((p) => p.functionCall);
    if (functionCalls.length === 0) {
      const textPart = parts.map((p) => p.text).filter(Boolean).join('\n').trim();
      if (!textPart && !attachedChart) throw new Error('Empty response from Clarity AI.');
      return { text: textPart || 'Here is your chart.', chart: attachedChart };
    }

    // Preserve the exact model turn (including any thoughtSignature)
    contents.push({
      role: 'model',
      parts,
    });

    // Execute every requested tool locally in <5ms and return exact deterministic JSON
    const responseParts = functionCalls.map((fc) => {
      const { name, args } = fc.functionCall;
      if (name === 'render_chart') {
        const pts = Array.isArray(args?.points)
          ? args.points.map((p: any) => ({
              label: String(p?.label || ''),
              value: Number(p?.value) || 0,
              highlight: Boolean(p?.highlight),
            }))
          : [];
        if (pts.length > 0) {
          attachedChart = {
            type: ['bars', 'line', 'split', 'ring'].includes(args?.type) ? args.type : 'bars',
            title: String(args?.title || 'Chart'),
            subtitle: args?.subtitle ? String(args.subtitle) : undefined,
            unit: ['NGN', 'USD', 'pct'].includes(args?.unit) ? args.unit : 'NGN',
            animated: args?.animated !== false,
            points: pts,
          };
        }
        return {
          functionResponse: {
            name,
            response: { rendered: Boolean(attachedChart), pointCount: pts.length },
          },
        };
      }
      if (name === 'save_memory') {
        const fact = String(args?.fact || '').trim();
        if (fact) params.onSaveMemory?.(fact);
        return {
          functionResponse: {
            name,
            response: { saved: true, fact },
          },
        };
      }
      if (name === 'forget_memory') {
        const query = String(args?.query || '').trim();
        if (query) params.onForgetMemory?.(query);
        return {
          functionResponse: {
            name,
            response: { forgotten: true, query },
          },
        };
      }
      const result = executeAITool(
        name,
        args || {},
        params.transactions,
        params.wallets,
        params.ngnPerUsd
      );
      return {
        functionResponse: {
          name,
          response: result,
        },
      };
    });

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  throw new Error('Could not complete query within tool steps.');
}
