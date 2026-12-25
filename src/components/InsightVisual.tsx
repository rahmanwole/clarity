import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { InsightVisualData } from '../types/finance';
import { ThemePalette } from '../theme/tokens';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface Props {
  visual: InsightVisualData;
  sentiment: 'positive' | 'neutral' | 'attention';
  palette: ThemePalette;
}

export function InsightVisual({ visual, sentiment, palette }: Props) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      damping: 18,
      stiffness: 110,
      mass: 0.9,
      useNativeDriver: false,
    }).start();
  }, [visual]);

  const accentColor =
    sentiment === 'positive'
      ? palette.positive
      : sentiment === 'attention'
      ? palette.attention
      : palette.ink;

  // 1. Animated Radial Arc (Month pace or On-chain reserve)
  if (visual.type === 'arc') {
    const size = 124;
    const r = 48;
    const strokeW = 7;
    const circ = 2 * Math.PI * r;
    const targetOffset = circ * (1 - Math.max(0.04, Math.min(1, visual.progress)));

    const dashOffset = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [circ, targetOffset],
    });

    const markerOffset =
      typeof visual.secondaryProgress === 'number'
        ? circ * (1 - Math.max(0.02, Math.min(1, visual.secondaryProgress)))
        : null;

    return (
      <View style={styles.arcWrap}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={palette.surfaceSubtle}
            strokeWidth={strokeW}
            fill="none"
          />
          {markerOffset !== null && (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={palette.borderStrong}
              strokeWidth={strokeW}
              strokeDasharray={`${circ} ${circ}`}
              strokeDashoffset={markerOffset}
              strokeLinecap="round"
              rotation={-90}
              origin={`${size / 2}, ${size / 2}`}
              fill="none"
              opacity={0.45}
            />
          )}
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={accentColor}
            strokeWidth={strokeW}
            strokeDasharray={`${circ} ${circ}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
            fill="none"
          />
        </Svg>
        <View style={styles.arcCenter}>
          <Text style={[styles.arcLabel, { color: palette.ink }]}>
            {visual.centerLabel}
          </Text>
        </View>
      </View>
    );
  }

  // 2. Animated 7-Day Rhythm Bars (highlights Today)
  if (visual.type === 'weekBars') {
    const maxVal = Math.max(...visual.bars.map((b) => b.value), 1);
    const maxH = 74;

    return (
      <View style={styles.barsWrap}>
        {visual.bars.map((b, i) => {
          const targetH = Math.max(10, Math.round((b.value / maxVal) * maxH));
          const barHeight = anim.interpolate({
            inputRange: [0, 1],
            outputRange: [6, targetH],
          });
          return (
            <View key={i} style={styles.barCol}>
              <View style={[styles.barSlot, { height: maxH }]}>
                <Animated.View
                  style={[
                    styles.bar,
                    {
                      height: barHeight,
                      backgroundColor: b.isToday ? accentColor : palette.borderStrong,
                      opacity: b.isToday ? 1 : 0.45,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.barLbl,
                  {
                    color: b.isToday ? palette.ink : palette.inkMuted,
                    fontWeight: b.isToday ? '700' : '500',
                  },
                ]}
              >
                {b.label.slice(0, 1)}
              </Text>
            </View>
          );
        })}
      </View>
    );
  }

  // 3. Animated Smooth SVG Sparkline (6-month trajectory)
  if (visual.type === 'sparkline') {
    const w = 240;
    const h = 84;
    const padX = 14;
    const padY = 14;
    const vals = visual.points.map((p) => p.value);
    const min = Math.min(...vals, 0);
    const max = Math.max(...vals, 1);
    const range = Math.max(1, max - min);

    const coords = visual.points.map((p, i) => {
      const x =
        visual.points.length === 1
          ? w / 2
          : padX + (i / (visual.points.length - 1)) * (w - padX * 2);
      const y = padY + (1 - (p.value - min) / range) * (h - padY * 2);
      return { x, y };
    });

    const d = coords
      .map((c, i) => {
        if (i === 0) return `M ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
        const prev = coords[i - 1];
        const mx = ((prev.x + c.x) / 2).toFixed(1);
        return `C ${mx} ${prev.y.toFixed(1)}, ${mx} ${c.y.toFixed(1)}, ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
      })
      .join(' ');

    const last = coords[coords.length - 1];

    return (
      <Animated.View
        style={[
          styles.sparkWrap,
          {
            opacity: anim,
            transform: [
              {
                translateY: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [10, 0],
                }),
              },
            ],
          },
        ]}
      >
        <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
          <Path
            d={d}
            stroke={palette.ink}
            strokeWidth={2.6}
            fill="none"
            strokeLinecap="round"
          />
          {last && (
            <>
              <Circle cx={last.x} cy={last.y} r={9} fill={accentColor} opacity={0.18} />
              <Circle cx={last.x} cy={last.y} r={4.5} fill={accentColor} />
            </>
          )}
        </Svg>
      </Animated.View>
    );
  }

  // 4. Animated Horizontal Split Bar (Top spending mix)
  const totalShare = visual.segments.reduce((s, seg) => s + seg.share, 0) || 1;
  return (
    <View style={styles.splitWrap}>
      <View style={[styles.splitTrack, { backgroundColor: palette.surfaceSubtle }]}>
        {visual.segments.map((seg, i) => {
          const pct = (seg.share / totalShare) * 100;
          const widthAnim = anim.interpolate({
            inputRange: [0, 1],
            outputRange: ['0%', `${Math.max(8, pct)}%`],
          });
          return (
            <Animated.View
              key={seg.label}
              style={[
                styles.splitSeg,
                {
                  width: widthAnim,
                  backgroundColor:
                    i === 0 ? accentColor : i === 1 ? palette.ink : palette.borderStrong,
                  opacity: i === 0 ? 1 : i === 1 ? 0.55 : 0.35,
                },
              ]}
            />
          );
        })}
      </View>
      <View style={styles.splitLabels}>
        {visual.segments.map((seg, i) => (
          <Text
            key={seg.label}
            style={{
              color: i === 0 ? palette.ink : palette.inkMuted,
              fontSize: 12,
              fontWeight: i === 0 ? '600' : '400',
            }}
          >
            {seg.label} {Math.round(seg.share * 100)}%
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  arcWrap: {
    width: 124,
    height: 124,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  arcCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arcLabel: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  barsWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 14,
    height: 98,
    marginBottom: 4,
  },
  barCol: {
    alignItems: 'center',
    gap: 6,
  },
  barSlot: {
    justifyContent: 'flex-end',
  },
  bar: {
    width: 12,
    borderRadius: 6,
  },
  barLbl: {
    fontSize: 11,
  },
  sparkWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 90,
    marginBottom: 4,
  },
  splitWrap: {
    width: 240,
    gap: 10,
    marginBottom: 6,
  },
  splitTrack: {
    height: 10,
    borderRadius: 5,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 3,
  },
  splitSeg: {
    height: 10,
    borderRadius: 5,
  },
  splitLabels: {
    flexDirection: 'row',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
});
