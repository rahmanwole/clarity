import React, { useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  LayoutAnimation,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FinancialSnapshot } from '../engine/analytics';
import { UserPreferences } from '../types/finance';
import { ThemePalette } from '../theme/tokens';
import { InsightVisual } from '../components/InsightVisual';

const SCREEN_W = Dimensions.get('window').width;
const SWIPE_THRESHOLD = 48;

interface Props {
  snapshot: FinancialSnapshot;
  preferences: UserPreferences;
  palette: ThemePalette;
  onAskAbout: (prompt: string) => void;
}

export function FocusScreen({ snapshot, palette, onAskAbout }: Props) {
  const [index, setIndex] = useState(0);
  const [showDetails, setShowDetails] = useState(false);

  const items = snapshot.insights;
  const count = Math.max(1, items.length);
  const active = items[index % count];

  const translateX = useRef(new Animated.Value(0)).current;
  const gesturePhaseRef = useRef<'idle' | 'dragging' | 'animating'>('idle');

  const animateTo = (dir: 1 | -1) => {
    if (gesturePhaseRef.current === 'animating') return;
    gesturePhaseRef.current = 'animating';
    Haptics.selectionAsync().catch(() => {});
    const exitX = dir === 1 ? -SCREEN_W * 0.45 : SCREEN_W * 0.45;
    const enterX = dir === 1 ? SCREEN_W * 0.35 : -SCREEN_W * 0.35;

    Animated.timing(translateX, {
      toValue: exitX,
      duration: 140,
      useNativeDriver: true,
    }).start(() => {
      setShowDetails(false);
      setIndex((prev) => (prev + dir + count) % count);
      translateX.setValue(enterX);
      Animated.spring(translateX, {
        toValue: 0,
        damping: 20,
        stiffness: 180,
        mass: 0.8,
        useNativeDriver: true,
      }).start(() => {
        gesturePhaseRef.current = 'idle';
      });
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          gesturePhaseRef.current !== 'animating' &&
          Math.abs(g.dx) > 12 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
        onPanResponderGrant: () => {
          if (gesturePhaseRef.current === 'idle') {
            gesturePhaseRef.current = 'dragging';
          }
        },
        onPanResponderMove: (_, g) => {
          if (gesturePhaseRef.current !== 'dragging') return;
          translateX.setValue(g.dx * 0.85);
        },
        onPanResponderRelease: (_, g) => {
          if (gesturePhaseRef.current !== 'dragging') return;
          if (g.dx < -SWIPE_THRESHOLD || g.vx < -0.45) {
            animateTo(1);
          } else if (g.dx > SWIPE_THRESHOLD || g.vx > 0.45) {
            animateTo(-1);
          } else {
            gesturePhaseRef.current = 'animating';
            Animated.spring(translateX, {
              toValue: 0,
              damping: 18,
              stiffness: 200,
              useNativeDriver: true,
            }).start(() => {
              gesturePhaseRef.current = 'idle';
            });
          }
        },
        onPanResponderTerminate: () => {
          gesturePhaseRef.current = 'animating';
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
          }).start(() => {
            gesturePhaseRef.current = 'idle';
          });
        },
      }),
    [count]
  );

  if (!active) return null;

  const cardOpacity = translateX.interpolate({
    inputRange: [-SCREEN_W * 0.5, 0, SCREEN_W * 0.5],
    outputRange: [0.25, 1, 0.25],
    extrapolate: 'clamp',
  });

  const toggleDetails = () => {
    Haptics.selectionAsync().catch(() => {});
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setShowDetails((v) => !v);
  };

  return (
    <View
      style={[styles.root, { backgroundColor: palette.bg }]}
      {...panResponder.panHandlers}
    >
      {/* Centered, swipeable single-recommendation stage */}
      <Animated.View
        style={[
          styles.stage,
          {
            opacity: cardOpacity,
            transform: [{ translateX }],
          },
        ]}
      >
        {active.visual && (
          <InsightVisual
            key={active.id}
            visual={active.visual}
            sentiment={active.sentiment}
            palette={palette}
          />
        )}

        <Text style={[styles.headline, { color: palette.ink }]}>
          {active.headline}
        </Text>

        <Text style={[styles.summary, { color: palette.inkSecondary }]}>
          {active.summary}
        </Text>

        {active.details.length > 0 && (
          <Pressable
            onPress={toggleDetails}
            hitSlop={14}
            accessibilityRole="button"
            style={styles.detailToggle}
          >
            <Text style={[styles.detailToggleText, { color: palette.inkMuted }]}>
              {showDetails ? 'Less' : 'Details'}
            </Text>
            <Ionicons
              name={showDetails ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={palette.inkMuted}
            />
          </Pressable>
        )}

        {showDetails && (
          <View style={styles.detailList}>
            {active.details.map((line, i) => (
              <Text
                key={i}
                style={[styles.detailLine, { color: palette.inkSecondary }]}
              >
                {line}
              </Text>
            ))}
            <Pressable
              onPress={() => onAskAbout(`Break this down for me: ${active.headline}`)}
              hitSlop={10}
              style={styles.askLink}
            >
              <Text style={[styles.askLinkText, { color: palette.ink }]}>
                Ask in chat →
              </Text>
            </Pressable>
          </View>
        )}
      </Animated.View>

      {/* Quiet pagination dots (tap or swipe anywhere) */}
      <View style={styles.dotsRow}>
        {items.map((it, i) => (
          <Pressable
            key={it.id}
            onPress={() => {
              if (i === index) return;
              Haptics.selectionAsync().catch(() => {});
              setShowDetails(false);
              setIndex(i);
            }}
            hitSlop={10}
          >
            <View
              style={[
                styles.dot,
                {
                  backgroundColor: i === index ? palette.ink : palette.borderStrong,
                  width: i === index ? 20 : 6,
                },
              ]}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingBottom: 26,
  },
  stage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  headline: {
    fontSize: 30,
    lineHeight: 37,
    fontWeight: '700',
    letterSpacing: -0.85,
    textAlign: 'center',
  },
  summary: {
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
    maxWidth: 305,
  },
  detailToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  detailToggleText: {
    fontSize: 13,
    fontWeight: '500',
  },
  detailList: {
    marginTop: 4,
    gap: 6,
    alignItems: 'center',
  },
  detailLine: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  askLink: {
    marginTop: 6,
  },
  askLinkText: {
    fontSize: 13,
    fontWeight: '600',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingBottom: 6,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
});
