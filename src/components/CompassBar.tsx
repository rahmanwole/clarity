import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { DisplayCurrency, Waypoint } from '../types/finance';
import { ThemePalette } from '../theme/tokens';
import { formatMoneyFromNgn } from '../i18n/strings';

interface Props {
  title: string;
  compassScore: number;
  compassHealth: 'calm' | 'watch' | 'tight';
  waypoints: Waypoint[];
  palette: ThemePalette;
  typeScale: {
    title: number;
    heading: number;
    body: number;
    caption: number;
    micro: number;
  };
  displayCurrency: DisplayCurrency;
  ngnPerUsd: number;
  hapticsEnabled: boolean;
  compassLabel: string;
  waypointsLabel: string;
  onOpenSettings?: () => void;
}

export function CompassBar({
  title,
  compassScore,
  compassHealth,
  waypoints,
  palette,
  typeScale,
  displayCurrency,
  ngnPerUsd,
  hapticsEnabled,
  compassLabel,
  waypointsLabel,
  onOpenSettings,
}: Props) {
  const [open, setOpen] = useState(false);

  const ringColor =
    compassHealth === 'calm'
      ? palette.positive
      : compassHealth === 'watch'
      ? palette.attention
      : palette.negative;

  const healthWord =
    compassHealth === 'calm' ? 'Calm' : compassHealth === 'watch' ? 'Steady' : 'Tight';

  const r = 8;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - compassScore / 100);

  return (
    <>
      <View
        style={[
          styles.header,
          { backgroundColor: palette.bg, borderBottomColor: palette.border },
        ]}
      >
        <Text
          style={[styles.title, { color: palette.ink, fontSize: typeScale.title }]}
          accessibilityRole="header"
        >
          {title}
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {/* Minimap / Compass pill — single glance + tap for Waypoints */}
          <Pressable
            onPress={() => {
              if (hapticsEnabled) Haptics.selectionAsync().catch(() => {});
              setOpen(true);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`${compassLabel}: ${healthWord}, score ${compassScore} out of 100. Tap to view ${waypointsLabel}.`}
            style={({ pressed }) => [
              styles.compassPill,
              {
                backgroundColor: palette.surfaceSubtle,
                borderColor: palette.border,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Circle
                cx={10}
                cy={10}
                r={r}
                stroke={palette.borderStrong}
                strokeWidth={2.2}
                fill="none"
              />
              <Circle
                cx={10}
                cy={10}
                r={r}
                stroke={ringColor}
                strokeWidth={2.2}
                strokeDasharray={`${circ} ${circ}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
                rotation={-90}
                origin="10, 10"
                fill="none"
              />
            </Svg>
            <Text
              style={[
                styles.compassText,
                { color: palette.ink, fontSize: typeScale.caption },
              ]}
            >
              {healthWord} · {compassScore}
            </Text>
          </Pressable>

          {onOpenSettings && (
            <Pressable
              onPress={() => {
                if (hapticsEnabled) Haptics.selectionAsync().catch(() => {});
                onOpenSettings();
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Import data and settings"
              style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1, padding: 4 })}
            >
              <Ionicons name="ellipsis-horizontal" size={22} color={palette.ink} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Waypoints & Minimap Modal Sheet */}
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(false)}
      >
        <View style={[styles.modalRoot, { backgroundColor: palette.bg }]}>
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.ink, fontSize: typeScale.heading }]}>
              {compassLabel} & {waypointsLabel}
            </Text>
            <Pressable
              onPress={() => setOpen(false)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={24} color={palette.ink} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View
              style={[
                styles.scoreBanner,
                { backgroundColor: palette.surfaceSubtle, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.scoreBig, { color: palette.ink }]}>{compassScore}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.scoreLabel, { color: palette.ink, fontSize: typeScale.body }]}>
                  Financial Compass · {healthWord}
                </Text>
                <Text style={{ color: palette.inkSecondary, fontSize: typeScale.caption, marginTop: 2 }}>
                  A simple 0–100 bearing based on your savings rhythm, runway, and reserves.
                </Text>
              </View>
            </View>

            <Text
              style={[
                styles.sectionLabel,
                { color: palette.inkMuted, fontSize: typeScale.micro },
              ]}
            >
              WAYPOINTS
            </Text>

            {waypoints.map((wp) => {
              const ratio = Math.min(1, wp.targetAmountNgn > 0 ? wp.currentAmountNgn / wp.targetAmountNgn : 0);
              const pct = Math.round(ratio * 100);
              const done = pct >= 100;
              return (
                <View
                  key={wp.id}
                  style={[styles.wpCard, { borderColor: palette.border, backgroundColor: palette.surface }]}
                >
                  <View style={styles.wpRow}>
                    <Text style={[styles.wpTitle, { color: palette.ink, fontSize: typeScale.body }]}>
                      {done ? '✓ ' : '◇ '}
                      {wp.title}
                    </Text>
                    <Text
                      style={[
                        styles.wpPct,
                        { color: done ? palette.positive : palette.ink, fontSize: typeScale.caption },
                      ]}
                    >
                      {pct}%
                    </Text>
                  </View>

                  <View style={[styles.barTrack, { backgroundColor: palette.surfaceSubtle }]}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${Math.max(4, pct)}%`,
                          backgroundColor: done ? palette.positive : palette.ink,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.wpRow}>
                    <Text style={{ color: palette.inkSecondary, fontSize: typeScale.caption }}>
                      {formatMoneyFromNgn(wp.currentAmountNgn, displayCurrency, ngnPerUsd, true)} of{' '}
                      {formatMoneyFromNgn(wp.targetAmountNgn, displayCurrency, ngnPerUsd, true)}
                    </Text>
                  </View>
                  <Text style={{ color: palette.inkMuted, fontSize: typeScale.caption, marginTop: 4 }}>
                    {wp.note}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  compassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  compassText: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  modalScroll: {
    padding: 20,
    gap: 14,
  },
  scoreBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scoreBig: {
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  scoreLabel: {
    fontWeight: '600',
  },
  sectionLabel: {
    fontWeight: '700',
    letterSpacing: 0.9,
    marginTop: 6,
  },
  wpCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  wpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  wpTitle: {
    fontWeight: '600',
  },
  wpPct: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {
    height: 6,
    borderRadius: 3,
  },
});
