import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  BankTransaction,
  CryptoWallet,
  MemoryItem,
  UserPreferences,
} from './src/types/finance';
import { getThemePalette, getTypeScale } from './src/theme/tokens';
import { STRINGS } from './src/i18n/strings';
import {
  DEFAULT_PREFERENCES,
  loadInitialState,
  savePreferences,
  saveUserTransactions,
  saveWallets,
} from './src/store/storage';
import {
  loadMemories,
  removeMemoryByQuery,
  saveMemories,
  upsertMemory,
} from './src/store/memory';
import { mergeAndDeduplicate } from './src/engine/dedupe';
import { analyzeFinances } from './src/engine/analytics';
import { rankRecommendationsWithDecisions } from './src/services/decisions';
import { INITIAL_WALLETS, syncAllSolanaWallets } from './src/services/solana';
import { CompassBar } from './src/components/CompassBar';
import { FocusScreen } from './src/screens/FocusScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ChatScreen } from './src/screens/ChatScreen';

// Explicit state machines (no colliding booleans or implicit transitions)
type AppPhase = 'booting' | 'ready';

type ActiveOverlay =
  | { kind: 'none' }
  | { kind: 'settings' }
  | { kind: 'chat'; initialPrompt?: string };

export type SyncState =
  | { status: 'idle' }
  | { status: 'syncing' }
  | { status: 'synced'; at: string }
  | { status: 'error'; message: string };

type DecisionState =
  | { status: 'idle' }
  | { status: 'ranking'; key: string }
  | {
      status: 'ranked';
      key: string;
      rankedIds: string[];
      calibratedHealth?: 'calm' | 'watch' | 'tight';
    }
  | { status: 'fallback'; key: string };

function ClarityShell() {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();

  const [phase, setPhase] = useState<AppPhase>('booting');
  const [overlay, setOverlay] = useState<ActiveOverlay>({ kind: 'none' });
  const [syncState, setSyncState] = useState<SyncState>({ status: 'idle' });
  const [decisionState, setDecisionState] = useState<DecisionState>({ status: 'idle' });

  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [wallets, setWallets] = useState<CryptoWallet[]>(INITIAL_WALLETS);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [solUsdPrice, setSolUsdPrice] = useState(170);

  const syncInFlightRef = useRef(false);

  const isDark =
    preferences.theme === 'dark'
      ? true
      : preferences.theme === 'light'
      ? false
      : systemScheme === 'dark';

  const palette = useMemo(() => getThemePalette(isDark, 'default'), [isDark]);
  const typeScale = useMemo(() => getTypeScale('standard'), []);
  const strings = STRINGS[preferences.language];

  const syncWallets = useCallback(async (targetWallets: CryptoWallet[]) => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setSyncState({ status: 'syncing' });
    try {
      const result = await syncAllSolanaWallets(targetWallets);
      setSolUsdPrice(result.solUsdPrice);
      setWallets(result.wallets);
      await saveWallets(result.wallets);
      if (result.hadError) {
        setSyncState({
          status: 'error',
          message: 'Showing cached balance (RPC busy)',
        });
      } else {
        setSyncState({ status: 'synced', at: new Date().toISOString() });
      }
    } catch (err: any) {
      setSyncState({
        status: 'error',
        message: err?.message || 'Sync unavailable',
      });
    } finally {
      syncInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [state, mems] = await Promise.all([loadInitialState(), loadMemories()]);
      if (!mounted) return;
      setTransactions(state.transactions);
      setWallets(state.wallets);
      setPreferences(state.preferences);
      setMemories(mems);
      setPhase('ready');
      syncWallets(state.wallets);
    })();
    return () => {
      mounted = false;
    };
  }, [syncWallets]);

  const baseSnapshot = useMemo(
    () =>
      analyzeFinances(
        transactions,
        wallets,
        preferences.ngnPerUsd,
        preferences.displayCurrency
      ),
    [transactions, wallets, preferences.ngnPerUsd, preferences.displayCurrency]
  );

  // Stable key prevents redundant Decisions API re-ranking loops
  const decisionKey = `${transactions.length}|${Math.round(baseSnapshot.cryptoTotalUsd)}|${new Date().getDate()}`;

  useEffect(() => {
    if (phase !== 'ready' || transactions.length === 0) return;
    if (
      (decisionState.status === 'ranking' ||
        decisionState.status === 'ranked' ||
        decisionState.status === 'fallback') &&
      decisionState.key === decisionKey
    ) {
      return;
    }

    let cancelled = false;
    setDecisionState({ status: 'ranking', key: decisionKey });

    rankRecommendationsWithDecisions(baseSnapshot).then((res) => {
      if (cancelled) return;
      if (res) {
        setDecisionState({
          status: 'ranked',
          key: decisionKey,
          rankedIds: res.rankedIds,
          calibratedHealth: res.calibratedHealth,
        });
      } else {
        setDecisionState({ status: 'fallback', key: decisionKey });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [phase, decisionKey, baseSnapshot, decisionState]);

  const snapshot = useMemo(() => {
    if (decisionState.status !== 'ranked') return baseSnapshot;
    const byId = new Map(baseSnapshot.insights.map((i) => [i.id, i]));
    const ordered = decisionState.rankedIds
      .map((id) => byId.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    for (const ins of baseSnapshot.insights) {
      if (!ordered.some((o) => o.id === ins.id)) ordered.push(ins);
    }
    return {
      ...baseSnapshot,
      insights: ordered,
      compassHealth: decisionState.calibratedHealth || baseSnapshot.compassHealth,
    };
  }, [baseSnapshot, decisionState]);

  const handleImportTransactions = useCallback(
    (incoming: BankTransaction[]) => {
      const result = mergeAndDeduplicate(transactions, incoming);
      setTransactions(result.merged);
      saveUserTransactions(incoming);
      return {
        addedCount: result.addedCount,
        duplicatesRemoved: result.duplicatesRemoved,
      };
    },
    [transactions]
  );

  const handleAddWallet = useCallback(
    async (address: string, label: string) => {
      const next: CryptoWallet[] = [
        ...wallets,
        {
          address,
          label,
          network: 'solana',
          solBalance: 0,
          tokens: [],
          totalUsd: 0,
          recentTxCount: 0,
          lastUpdated: null,
        },
      ];
      setWallets(next);
      await saveWallets(next);
      syncWallets(next);
    },
    [wallets, syncWallets]
  );

  const handleRemoveWallet = useCallback(
    async (address: string) => {
      const next = wallets.filter((w) => w.address !== address);
      setWallets(next);
      await saveWallets(next);
    },
    [wallets]
  );

  const handleUpdatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  const handleSaveMemory = useCallback((fact: string) => {
    setMemories((prev) => {
      const next = upsertMemory(prev, fact);
      saveMemories(next);
      return next;
    });
  }, []);

  const handleForgetMemory = useCallback((query: string) => {
    setMemories((prev) => {
      const next = removeMemoryByQuery(prev, query);
      saveMemories(next);
      return next;
    });
  }, []);

  const handleDeleteMemoryById = useCallback((id: string) => {
    setMemories((prev) => {
      const next = prev.filter((m) => m.id !== id);
      saveMemories(next);
      return next;
    });
  }, []);

  const openChat = useCallback((prompt?: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setOverlay({ kind: 'chat', initialPrompt: prompt });
  }, []);

  if (phase === 'booting') {
    return (
      <View style={[styles.center, { backgroundColor: palette.bg }]}>
        <ActivityIndicator size="small" color={palette.ink} />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.bg,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, 12),
        },
      ]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <CompassBar
        title="Clarity"
        compassScore={snapshot.compassScore}
        compassHealth={snapshot.compassHealth}
        waypoints={snapshot.waypoints}
        palette={palette}
        typeScale={typeScale}
        displayCurrency={preferences.displayCurrency}
        ngnPerUsd={preferences.ngnPerUsd}
        hapticsEnabled
        compassLabel={strings.compassTitle}
        waypointsLabel={strings.waypointsTitle}
        onOpenSettings={() => setOverlay({ kind: 'settings' })}
      />

      <View style={styles.content}>
        <FocusScreen
          snapshot={snapshot}
          preferences={preferences}
          palette={palette}
          onAskAbout={openChat}
        />
      </View>

      {/* Floating Action Button for Chat */}
      <Pressable
        onPress={() => openChat()}
        accessibilityRole="button"
        accessibilityLabel="Open Clarity Chat"
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: palette.accent,
            bottom: Math.max(insets.bottom, 16) + 12,
            transform: [{ scale: pressed ? 0.94 : 1 }],
          },
        ]}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color={palette.accentInk} />
      </Pressable>

      {/* Settings Sheet */}
      <Modal
        visible={overlay.kind === 'settings'}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOverlay({ kind: 'none' })}
      >
        <View style={[styles.root, { backgroundColor: palette.bg }]}>
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.ink }]}>Settings</Text>
            <Pressable onPress={() => setOverlay({ kind: 'none' })} hitSlop={12}>
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>
          <SettingsScreen
            transactions={transactions}
            wallets={wallets}
            memories={memories}
            solUsdPrice={solUsdPrice}
            preferences={preferences}
            palette={palette}
            syncState={syncState}
            onRefreshWallets={() => syncWallets(wallets)}
            onAddWallet={handleAddWallet}
            onRemoveWallet={handleRemoveWallet}
            onDeleteMemory={handleDeleteMemoryById}
            onImportTransactions={handleImportTransactions}
            onUpdatePreferences={handleUpdatePreferences}
          />
        </View>
      </Modal>

      {/* iMessage-style Chat Modal */}
      <Modal
        visible={overlay.kind === 'chat'}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOverlay({ kind: 'none' })}
      >
        <View style={[styles.root, { backgroundColor: palette.bg }]}>
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.ink }]}>Clarity</Text>
            <Pressable onPress={() => setOverlay({ kind: 'none' })} hitSlop={12}>
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>
          <ChatScreen
            transactions={transactions}
            wallets={wallets}
            snapshot={snapshot}
            preferences={preferences}
            memories={memories}
            palette={palette}
            typeScale={typeScale}
            pendingPrompt={overlay.kind === 'chat' ? overlay.initialPrompt : undefined}
            onConsumePendingPrompt={() =>
              setOverlay((prev) =>
                prev.kind === 'chat' ? { kind: 'chat', initialPrompt: undefined } : prev
              )
            }
            onSaveMemory={handleSaveMemory}
            onForgetMemory={handleForgetMemory}
          />
        </View>
      </Modal>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ClarityShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
});
