import AsyncStorage from '@react-native-async-storage/async-storage';
import { BankTransaction, CryptoWallet, UserPreferences } from '../types/finance';
import { INITIAL_WALLETS } from '../services/solana';
import seedData from '../data/seedStatements.json';
import { mergeAndDeduplicate } from '../engine/dedupe';

const KEYS = {
  USER_TXS: 'clarity_user_transactions_v2',
  WALLETS: 'clarity_wallets_v2',
  PREFS: 'clarity_prefs_v2',
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  colorBlindMode: 'default',
  reduceMotion: false,
  textScale: 'standard',
  overscanPadding: false,
  language: 'en',
  displayCurrency: 'NGN',
  ngnPerUsd: 1580,
  hapticsEnabled: true,
  dismissedPromptIds: [],
};

export async function loadInitialState(): Promise<{
  transactions: BankTransaction[];
  wallets: CryptoWallet[];
  preferences: UserPreferences;
}> {
  const seedTxs = (seedData.transactions || []) as BankTransaction[];
  try {
    const [userTxRaw, walletRaw, prefsRaw] = await Promise.all([
      AsyncStorage.getItem(KEYS.USER_TXS),
      AsyncStorage.getItem(KEYS.WALLETS),
      AsyncStorage.getItem(KEYS.PREFS),
    ]);

    const userTxs: BankTransaction[] = userTxRaw ? JSON.parse(userTxRaw) : [];
    const transactions =
      userTxs.length > 0
        ? mergeAndDeduplicate(seedTxs, userTxs).merged
        : seedTxs;

    const wallets: CryptoWallet[] = walletRaw ? JSON.parse(walletRaw) : INITIAL_WALLETS;
    const preferences: UserPreferences = prefsRaw
      ? { ...DEFAULT_PREFERENCES, ...JSON.parse(prefsRaw) }
      : DEFAULT_PREFERENCES;

    return { transactions, wallets, preferences };
  } catch {
    return {
      transactions: seedTxs,
      wallets: INITIAL_WALLETS,
      preferences: DEFAULT_PREFERENCES,
    };
  }
}

export async function saveUserTransactions(txs: BankTransaction[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.USER_TXS, JSON.stringify(txs));
}

export async function saveWallets(wallets: CryptoWallet[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.WALLETS, JSON.stringify(wallets));
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  await AsyncStorage.setItem(KEYS.PREFS, JSON.stringify(prefs));
}
