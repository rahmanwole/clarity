import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import {
  BankTransaction,
  CryptoWallet,
  DisplayCurrency,
  MemoryItem,
  UserPreferences,
} from '../types/finance';
import { ThemePalette } from '../theme/tokens';
import { formatUsd } from '../i18n/strings';
import { parseStatementTextOrCsv } from '../engine/dedupe';
import { isValidSolanaAddress, shortAddress } from '../services/solana';
import type { SyncState } from '../../App';

type WalletFormState =
  | { mode: 'closed' }
  | { mode: 'editing'; label: string; address: string; error?: string };

interface Props {
  transactions: BankTransaction[];
  wallets: CryptoWallet[];
  memories: MemoryItem[];
  solUsdPrice: number;
  preferences: UserPreferences;
  palette: ThemePalette;
  syncState: SyncState;
  onRefreshWallets: () => void;
  onAddWallet: (address: string, label: string) => void;
  onRemoveWallet: (address: string) => void;
  onDeleteMemory: (id: string) => void;
  onImportTransactions: (txs: BankTransaction[]) => { addedCount: number; duplicatesRemoved: number };
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
}

export function SettingsScreen({
  transactions,
  wallets,
  memories,
  solUsdPrice,
  preferences,
  palette,
  syncState,
  onRefreshWallets,
  onAddWallet,
  onRemoveWallet,
  onDeleteMemory,
  onImportTransactions,
  onUpdatePreferences,
}: Props) {
  const [walletForm, setWalletForm] = useState<WalletFormState>({ mode: 'closed' });

  // Only show active accounts in management (exclude archived historical accounts like PocketApp)
  const banks = useMemo(() => {
    const map = new Map<string, { count: number; min: string; max: string }>();
    for (const tx of transactions) {
      if (tx.archived) continue;
      const cur = map.get(tx.source) || { count: 0, min: tx.date, max: tx.date };
      cur.count++;
      if (tx.date < cur.min) cur.min = tx.date;
      if (tx.date > cur.max) cur.max = tx.date;
      map.set(tx.source, cur);
    }
    return Array.from(map.entries());
  }, [transactions]);

  const handleImportFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const content = await FileSystem.readAsStringAsync(asset.uri);
      const parsed = parseStatementTextOrCsv(content, asset.name);
      if (parsed.length === 0) {
        Alert.alert('Nothing found', 'Could not parse transactions from this file.');
        return;
      }
      const { addedCount, duplicatesRemoved } = onImportTransactions(parsed);
      Alert.alert('Updated', `Added ${addedCount} transactions (${duplicatesRemoved} duplicates skipped).`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not read file.');
    }
  };

  const handleSaveWallet = () => {
    if (walletForm.mode !== 'editing') return;
    const clean = walletForm.address.trim();
    if (!isValidSolanaAddress(clean)) {
      setWalletForm({ ...walletForm, error: 'Enter a valid Solana wallet address.' });
      return;
    }
    if (wallets.some((w) => w.address === clean)) {
      setWalletForm({ ...walletForm, error: 'Wallet is already tracked.' });
      return;
    }
    onAddWallet(clean, walletForm.label.trim() || `Solana ${wallets.length + 1}`);
    setWalletForm({ mode: 'closed' });
  };

  const chip = (active: boolean) => [
    styles.chip,
    {
      backgroundColor: active ? palette.accent : palette.surfaceSubtle,
      borderColor: active ? palette.accent : palette.border,
    },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={styles.scroll}
    >
      {/* Preferences */}
      <View style={[styles.section, { borderBottomColor: palette.border }]}>
        <Text style={[styles.kicker, { color: palette.inkMuted }]}>APPEARANCE</Text>
        <View style={styles.chipRow}>
          {(['system', 'light', 'dark'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => onUpdatePreferences({ theme: m })}
              style={chip(preferences.theme === m)}
            >
              <Text
                style={{
                  color: preferences.theme === m ? palette.accentInk : palette.ink,
                  fontSize: 13,
                  fontWeight: '500',
                  textTransform: 'capitalize',
                }}
              >
                {m}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[styles.kicker, { color: palette.inkMuted, marginTop: 18 }]}>CURRENCY</Text>
        <View style={styles.chipRow}>
          {(['NGN', 'USD', 'GBP', 'EUR'] as DisplayCurrency[]).map((c) => (
            <Pressable
              key={c}
              onPress={() => onUpdatePreferences({ displayCurrency: c })}
              style={chip(preferences.displayCurrency === c)}
            >
              <Text
                style={{
                  color: preferences.displayCurrency === c ? palette.accentInk : palette.ink,
                  fontSize: 13,
                  fontWeight: '500',
                }}
              >
                {c}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Solana Wallets */}
      <View style={[styles.section, { borderBottomColor: palette.border }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.kicker, { color: palette.inkMuted }]}>
            SOLANA WALLETS · SOL {formatUsd(solUsdPrice)}
          </Text>
          <Pressable
            onPress={onRefreshWallets}
            disabled={syncState.status === 'syncing'}
            hitSlop={10}
          >
            <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '600' }}>
              {syncState.status === 'syncing'
                ? 'Syncing…'
                : syncState.status === 'error'
                ? 'Retry sync'
                : 'Sync'}
            </Text>
          </Pressable>
        </View>
        {syncState.status === 'error' && (
          <Text style={{ color: palette.attention, fontSize: 12, marginTop: 6 }}>
            {syncState.message}
          </Text>
        )}

        <View style={{ gap: 10, marginTop: 12 }}>
          {wallets.map((w) => (
            <View
              key={w.address}
              style={[styles.card, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <View style={styles.rowBetween}>
                <View>
                  <Text style={{ color: palette.ink, fontWeight: '600', fontSize: 15 }}>{w.label}</Text>
                  <Text style={{ color: palette.inkMuted, fontSize: 12 }}>{shortAddress(w.address)}</Text>
                </View>
                <Text style={{ color: palette.ink, fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] }}>
                  {formatUsd(w.totalUsd)}
                </Text>
              </View>
              <Text style={{ color: palette.inkSecondary, fontSize: 13, marginTop: 6 }}>
                {w.solBalance.toFixed(5)} SOL
                {w.tokens.map((tk) => ` · ${tk.amount.toFixed(2)} ${tk.symbol}`).join('')}
              </Text>
              {wallets.length > 1 && (
                <Pressable
                  onPress={() => onRemoveWallet(w.address)}
                  hitSlop={8}
                  style={{ alignSelf: 'flex-end', marginTop: 4 }}
                >
                  <Text style={{ color: palette.inkMuted, fontSize: 12 }}>Remove</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>

        {walletForm.mode === 'closed' ? (
          <Pressable
            onPress={() => setWalletForm({ mode: 'editing', label: '', address: '' })}
            style={[styles.outlineBtn, { borderColor: palette.border, marginTop: 12 }]}
          >
            <Ionicons name="add" size={16} color={palette.ink} />
            <Text style={{ color: palette.ink, fontWeight: '600', fontSize: 13 }}>Add Solana wallet</Text>
          </Pressable>
        ) : (
          <View style={[styles.card, { borderColor: palette.border, backgroundColor: palette.surfaceSubtle, marginTop: 12, gap: 8 }]}>
            <TextInput
              value={walletForm.label}
              onChangeText={(v) => setWalletForm({ ...walletForm, label: v, error: undefined })}
              placeholder="Label"
              placeholderTextColor={palette.inkMuted}
              style={[styles.input, { color: palette.ink, borderColor: palette.border, backgroundColor: palette.bg }]}
            />
            <TextInput
              value={walletForm.address}
              onChangeText={(v) => setWalletForm({ ...walletForm, address: v, error: undefined })}
              placeholder="Solana address"
              placeholderTextColor={palette.inkMuted}
              autoCapitalize="none"
              style={[styles.input, { color: palette.ink, borderColor: palette.border, backgroundColor: palette.bg }]}
            />
            {walletForm.error ? (
              <Text style={{ color: palette.negative, fontSize: 12 }}>{walletForm.error}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                onPress={handleSaveWallet}
                style={[styles.primaryBtn, { backgroundColor: palette.accent, flex: 1 }]}
              >
                <Text style={{ color: palette.accentInk, fontWeight: '600' }}>Save</Text>
              </Pressable>
              <Pressable
                onPress={() => setWalletForm({ mode: 'closed' })}
                style={[styles.outlineBtn, { borderColor: palette.border, paddingHorizontal: 14 }]}
              >
                <Text style={{ color: palette.inkSecondary }}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Connected Banks */}
      <View style={[styles.section, { borderBottomWidth: 0 }]}>
        <Text style={[styles.kicker, { color: palette.inkMuted }]}>
          CONNECTED BANKS · {transactions.length.toLocaleString()} TXS
        </Text>

        <View style={{ gap: 10, marginTop: 12 }}>
          {banks.map(([name, info]) => (
            <View
              key={name}
              style={[styles.card, { borderColor: palette.border, backgroundColor: palette.surface }]}
            >
              <Text style={{ color: palette.ink, fontWeight: '600', fontSize: 15 }}>{name}</Text>
              <Text style={{ color: palette.inkMuted, fontSize: 12, marginTop: 2 }}>
                {info.count.toLocaleString()} transactions · {info.min} → {info.max}
              </Text>
            </View>
          ))}
        </View>

        <Pressable
          onPress={handleImportFile}
          style={[styles.outlineBtn, { borderColor: palette.border, marginTop: 14 }]}
        >
          <Ionicons name="document-outline" size={16} color={palette.ink} />
          <Text style={{ color: palette.ink, fontWeight: '600', fontSize: 13 }}>
            Add statement (CSV / JSON)
          </Text>
        </Pressable>
      </View>

      {/* AI Memory (updated automatically from Chat) */}
      <View style={[styles.section, { borderBottomWidth: 0 }]}>
        <Text style={[styles.kicker, { color: palette.inkMuted }]}>
          AI MEMORY · {memories.length}
        </Text>
        <View style={{ gap: 8, marginTop: 12 }}>
          {memories.length === 0 ? (
            <Text style={{ color: palette.inkMuted, fontSize: 13 }}>
              Tell Clarity facts in Chat (e.g. relationships or account notes) and it will remember them here.
            </Text>
          ) : (
            memories.map((m) => (
              <View
                key={m.id}
                style={[
                  styles.card,
                  styles.rowBetween,
                  { borderColor: palette.border, backgroundColor: palette.surface, gap: 10 },
                ]}
              >
                <Text style={{ flex: 1, color: palette.inkSecondary, fontSize: 13, lineHeight: 19 }}>
                  {m.fact}
                </Text>
                <Pressable onPress={() => onDeleteMemory(m.id)} hitSlop={10}>
                  <Ionicons name="close" size={16} color={palette.inkMuted} />
                </Pressable>
              </View>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: 96,
  },
  section: {
    paddingHorizontal: 18,
    paddingVertical: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  card: {
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  input: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 14,
  },
});
