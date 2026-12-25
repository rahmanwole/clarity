export type TxType = 'credit' | 'debit';

export type TxCategory =
  | 'Income'
  | 'Food & Dining'
  | 'Transport'
  | 'Bills & Data'
  | 'Transfers'
  | 'Shopping'
  | 'Subscriptions'
  | 'Bank Fees'
  | 'Crypto & FX'
  | 'Savings'
  | 'Other';

export interface BankTransaction {
  id: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  description: string;
  amount: number; // Always positive
  type: TxType;
  balance?: number;
  category: TxCategory;
  currency: string; // e.g. 'NGN'
  source: string; // e.g. 'Checking ••4012'
  reference?: string;
  /** Historical/closed account kept for AI context & search, hidden from active management */
  archived?: boolean;
}

export interface MemoryItem {
  id: string;
  fact: string;
  createdAt: string;
}

export interface ChatChartPoint {
  label: string;
  value: number;
  highlight?: boolean;
}

export interface ChatChartSpec {
  type: 'bars' | 'line' | 'split' | 'ring';
  title: string;
  subtitle?: string;
  unit?: 'NGN' | 'USD' | 'pct';
  animated?: boolean;
  points: ChatChartPoint[];
}

export interface TokenHolding {
  mint: string;
  symbol: string;
  name: string;
  amount: number;
  usdPrice: number;
  usdValue: number;
}

export interface CryptoWallet {
  address: string;
  label: string;
  network: 'solana';
  solBalance: number;
  tokens: TokenHolding[];
  totalUsd: number;
  recentTxCount: number;
  lastUpdated: string | null;
  error?: string;
}

export interface Waypoint {
  id: string;
  title: string;
  targetAmountNgn: number;
  currentAmountNgn: number;
  note: string;
}

export type InsightVisualData =
  | { type: 'arc'; progress: number; secondaryProgress?: number; centerLabel: string }
  | { type: 'weekBars'; bars: { label: string; value: number; isToday: boolean }[] }
  | { type: 'sparkline'; points: { label: string; value: number }[] }
  | { type: 'splitBar'; segments: { label: string; share: number }[] };

export interface InsightThread {
  id: string;
  kind: 'prediction' | 'optimization' | 'advice' | 'milestone' | 'crypto';
  author: string;
  timestamp: string;
  headline: string;
  summary: string;
  metricLabel?: string;
  metricValue?: string;
  sentiment: 'positive' | 'neutral' | 'attention';
  details: string[];
  visual?: InsightVisualData;
  actionLabel?: string;
  actionTargetTab?: AppTab;
}

export type AppTab = 'focus' | 'settings';

export type ColorBlindMode = 'default' | 'deuteranopia' | 'tritanopia' | 'monochrome';
export type TextScaleMode = 'standard' | 'large' | 'distance';
export type LanguageCode = 'en' | 'pcm' | 'fr' | 'es';
export type DisplayCurrency = 'NGN' | 'USD' | 'GBP' | 'EUR';

export interface UserPreferences {
  theme: 'system' | 'light' | 'dark';
  colorBlindMode: ColorBlindMode;
  reduceMotion: boolean;
  textScale: TextScaleMode;
  overscanPadding: boolean;
  language: LanguageCode;
  displayCurrency: DisplayCurrency;
  ngnPerUsd: number;
  hapticsEnabled: boolean;
  dismissedPromptIds: string[];
}

export interface StatementImportSummary {
  filesProcessed: number;
  totalParsed: number;
  duplicatesMerged: number;
  addedCount: number;
  importedAt: string;
}
