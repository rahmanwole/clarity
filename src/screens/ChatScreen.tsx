import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { BankTransaction, ChatChartSpec, CryptoWallet, MemoryItem, UserPreferences } from '../types/finance';
import { FinancialSnapshot } from '../engine/analytics';
import { ThemePalette } from '../theme/tokens';
import { askClarityAI, ChatTurn } from '../services/gemini';
import { ChatChartCard } from '../components/ChatChartCard';

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  chart?: ChatChartSpec;
  time: string;
}

interface Props {
  transactions: BankTransaction[];
  wallets: CryptoWallet[];
  snapshot: FinancialSnapshot;
  preferences: UserPreferences;
  memories: MemoryItem[];
  palette: ThemePalette;
  typeScale: any;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
  onSaveMemory: (fact: string) => void;
  onForgetMemory: (query: string) => void;
}

const STARTERS = [
  'Where did most of my money go this year?',
  'Who have I sent the most money to?',
  'Find 2 realistic ways I can save more',
  'How does my spending compare month by month?',
];

function nowTime(): string {
  const d = new Date();
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Renders clean iMessage/Threads-style rich text:
 * - Converts **bold** spans cleanly with zero raw asterisks
 * - Formats bullet lines ("• " or "- ") with tidy hanging indent
 */
function RichBubbleText({
  text,
  color,
  fontSize,
  lineHeight,
}: {
  text: string;
  color: string;
  fontSize: number;
  lineHeight: number;
}) {
  const lines = text.split('\n');

  const renderInline = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <Text key={idx} style={{ fontWeight: '700', color }}>
            {part.slice(2, -2)}
          </Text>
        );
      }
      return <Text key={idx}>{part}</Text>;
    });
  };

  return (
    <View style={{ gap: 5 }}>
      {lines.map((raw, i) => {
        const line = raw.trim();
        if (!line) return <View key={i} style={{ height: 4 }} />;
        const isBullet = /^[•\-\*]\s+/.test(line);
        const content = isBullet ? line.replace(/^[•\-\*]\s+/, '') : line;

        if (isBullet) {
          return (
            <View key={i} style={styles.bulletRow}>
              <Text style={{ color, fontSize, lineHeight, fontWeight: '700' }}>•</Text>
              <Text
                style={{
                  flex: 1,
                  color,
                  fontSize,
                  lineHeight,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {renderInline(content)}
              </Text>
            </View>
          );
        }

        return (
          <Text
            key={i}
            style={{
              color,
              fontSize,
              lineHeight,
              fontVariant: ['tabular-nums'],
            }}
          >
            {renderInline(content)}
          </Text>
        );
      })}
    </View>
  );
}

type ChatPhase =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'error'; message: string };

export function ChatScreen({
  transactions,
  wallets,
  snapshot,
  preferences,
  memories,
  palette,
  typeScale,
  pendingPrompt,
  onConsumePendingPrompt,
  onSaveMemory,
  onForgetMemory,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [chatPhase, setChatPhase] = useState<ChatPhase>({ status: 'idle' });
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const inFlightRef = useRef(false);

  messagesRef.current = messages;
  const loading = chatPhase.status === 'sending';
  const padH = preferences.overscanPadding ? 22 : 14;

  const scrollToEnd = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: !preferences.reduceMotion });
    }, 60);
  };

  const sendMessage = async (text: string) => {
    const clean = text.trim();
    if (!clean || inFlightRef.current) return;

    inFlightRef.current = true;
    if (preferences.hapticsEnabled) {
      Haptics.selectionAsync().catch(() => {});
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      time: nowTime(),
    };

    const history: ChatTurn[] = messagesRef.current.map((m) => ({
      role: m.role,
      text: m.text,
    }));
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setChatPhase({ status: 'sending' });
    scrollToEnd();

    try {
      const reply = await askClarityAI({
        question: clean,
        history,
        transactions,
        wallets,
        snapshot,
        currency: preferences.displayCurrency,
        ngnPerUsd: preferences.ngnPerUsd,
        language: preferences.language,
        memories,
        onSaveMemory,
        onForgetMemory,
      });

      if (preferences.hapticsEnabled) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: reply.text,
          chart: reply.chart,
          time: nowTime(),
        },
      ]);
      setChatPhase({ status: 'idle' });
      scrollToEnd();
    } catch (err: any) {
      const msg = err?.message || 'network issue';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'model',
          text: `Couldn't reach Clarity AI right now (${msg}).`,
          time: nowTime(),
        },
      ]);
      setChatPhase({ status: 'error', message: msg });
      scrollToEnd();
    } finally {
      inFlightRef.current = false;
    }
  };

  // Auto-send contextual prompt when tapped from Pulse
  useEffect(() => {
    if (pendingPrompt) {
      sendMessage(pendingPrompt);
      onConsumePendingPrompt?.();
    }
  }, [pendingPrompt]);

  const earliest = transactions[transactions.length - 1]?.date?.slice(0, 7) || '';
  const latest = transactions[0]?.date?.slice(0, 7) || '';

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: palette.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 92 : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, { paddingHorizontal: padH }]}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={scrollToEnd}
      >
        {messages.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyTitle, { color: palette.ink, fontSize: typeScale.heading }]}>
              Ask anything
            </Text>
            <Text
              style={[
                styles.emptySub,
                { color: palette.inkMuted, fontSize: typeScale.caption },
              ]}
            >
              {transactions.length.toLocaleString()} transactions
              {earliest && latest ? ` · ${earliest} to ${latest}` : ''} · {wallets.length} wallets
            </Text>

            <View style={styles.starterList}>
              {STARTERS.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => sendMessage(s)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.starterChip,
                    {
                      backgroundColor: palette.surfaceSubtle,
                      borderColor: palette.border,
                      opacity: pressed ? 0.65 : 1,
                    },
                  ]}
                >
                  <Text style={{ color: palette.ink, fontSize: typeScale.caption, flex: 1 }}>
                    {s}
                  </Text>
                  <Ionicons name="arrow-up" size={14} color={palette.inkMuted} />
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.threadWrap}>
            {messages.map((m, idx) => {
              const isUser = m.role === 'user';
              const showTime =
                idx === 0 || messages[idx - 1].role !== m.role;

              return (
                <View
                  key={m.id}
                  style={[
                    styles.bubbleGroup,
                    isUser ? styles.alignRight : styles.alignLeft,
                  ]}
                >
                  <View
                    style={[
                      styles.bubble,
                      isUser
                        ? {
                            backgroundColor: palette.accent,
                            borderBottomRightRadius: 6,
                          }
                        : {
                            backgroundColor: palette.surfaceSubtle,
                            borderColor: palette.border,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderBottomLeftRadius: 6,
                          },
                    ]}
                  >
                    <RichBubbleText
                      text={m.text}
                      color={isUser ? palette.accentInk : palette.ink}
                      fontSize={typeScale.body}
                      lineHeight={typeScale.lineHeightBody}
                    />
                    {!isUser && m.chart && (
                      <ChatChartCard chart={m.chart} palette={palette} />
                    )}
                  </View>
                  {showTime && (
                    <Text
                      style={[
                        styles.timeText,
                        { color: palette.inkMuted, fontSize: typeScale.micro },
                      ]}
                    >
                      {m.time}
                    </Text>
                  )}
                </View>
              );
            })}

            {loading && (
              <View style={[styles.bubbleGroup, styles.alignLeft]}>
                <View
                  style={[
                    styles.bubble,
                    styles.typingBubble,
                    {
                      backgroundColor: palette.surfaceSubtle,
                      borderColor: palette.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={palette.inkMuted} />
                </View>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* iMessage-style floating pill composer */}
      <View
        style={[
          styles.composerWrap,
          {
            paddingHorizontal: padH,
            borderTopColor: palette.border,
            backgroundColor: palette.bg,
          },
        ]}
      >
        {messages.length > 0 && (
          <Pressable
            onPress={() => setMessages([])}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Start new conversation"
            style={styles.clearBtn}
          >
            <Ionicons name="add" size={22} color={palette.inkMuted} />
          </Pressable>
        )}

        <View
          style={[
            styles.inputShell,
            {
              backgroundColor: palette.surfaceSubtle,
              borderColor: palette.border,
            },
          ]}
        >
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Message Clarity…"
            placeholderTextColor={palette.inkMuted}
            multiline
            maxLength={500}
            returnKeyType="send"
            blurOnSubmit
            onSubmitEditing={() => sendMessage(input)}
            style={[
              styles.input,
              { color: palette.ink, fontSize: typeScale.body },
            ]}
          />
          <Pressable
            onPress={() => sendMessage(input)}
            disabled={!input.trim() || loading}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            style={[
              styles.sendBtn,
              {
                backgroundColor:
                  input.trim() && !loading ? palette.accent : 'transparent',
              },
            ]}
          >
            <Ionicons
              name="arrow-up"
              size={18}
              color={input.trim() && !loading ? palette.accentInk : palette.inkMuted}
            />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 18,
    paddingBottom: 20,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 24,
  },
  emptyTitle: {
    fontWeight: '700',
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  emptySub: {
    marginBottom: 20,
    fontVariant: ['tabular-nums'],
  },
  starterList: {
    gap: 10,
  },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  threadWrap: {
    gap: 12,
  },
  bubbleGroup: {
    maxWidth: '84%',
    gap: 4,
  },
  alignRight: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  alignLeft: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  bubble: {
    paddingHorizontal: 15,
    paddingVertical: 11,
    borderRadius: 20,
  },
  typingBubble: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomLeftRadius: 6,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  timeText: {
    paddingHorizontal: 4,
  },
  composerWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  clearBtn: {
    width: 34,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputShell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 15,
    paddingRight: 5,
    paddingVertical: 5,
    minHeight: 42,
  },
  input: {
    flex: 1,
    maxHeight: 110,
    paddingTop: Platform.OS === 'ios' ? 5 : 4,
    paddingBottom: Platform.OS === 'ios' ? 5 : 4,
  },
  sendBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
});
