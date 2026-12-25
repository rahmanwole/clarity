import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { ChatChartSpec } from '../types/finance';
import { ThemePalette } from '../theme/tokens';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface Props {
  chart: ChatChartSpec;
  palette: ThemePalette;
}

function formatVal(val: number, unit?: 'NGN' | 'USD' | 'pct'): string {
  if (unit === 'pct') return `${Math.round(val)}%`;
  const sym = unit === 'USD' ? '$' : '₦';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${sym}${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sym}${(val / 1_000).toFixed(1)}k`;
  if (abs >= 1_000) return `${sym}${(val / 1_000).toFixed(1)}k`;
  return `${sym}${Math.round(val)}`;
}

/**
 * Draws a crisp, high-res Retina Clarity chart frame onto an HTML5 Canvas
 * at animation progress `t` in [0, 1] (used for both PNG & animated Video export).
 */
function drawChartFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  chart: ChatChartSpec,
  palette: ThemePalette,
  t: number
) {
  const ease = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

  // Background
  ctx.fillStyle = palette.isDark ? '#101010' : '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Subtle rounded border
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Title & Subtitle
  ctx.fillStyle = palette.ink;
  ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(chart.title, 48, 72, w - 96);

  if (chart.subtitle) {
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '500 20px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
    ctx.fillText(chart.subtitle, 48, 106, w - 96);
  }

  const pts = chart.points.slice(0, 16);
  const maxVal = Math.max(...pts.map((p) => p.value), 1);

  if (chart.type === 'bars') {
    const plotTop = 160;
    const plotBottom = h - 108;
    const plotH = plotBottom - plotTop;
    const plotLeft = 56;
    const plotW = w - 112;
    const slotW = plotW / Math.max(1, pts.length);
    const barW = Math.min(44, slotW * 0.54);

    pts.forEach((p, i) => {
      const cx = plotLeft + slotW * i + slotW / 2;
      const bh = Math.max(8, (p.value / maxVal) * plotH * ease);
      const y = plotBottom - bh;

      ctx.fillStyle = p.highlight ? palette.positive : palette.ink;
      ctx.globalAlpha = p.highlight ? 1 : 0.82;
      ctx.beginPath();
      ctx.roundRect(cx - barW / 2, y, barW, bh, 8);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Value label
      if (ease > 0.55) {
        ctx.fillStyle = palette.inkSecondary;
        ctx.font = '600 17px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(formatVal(p.value, chart.unit), cx, y - 12);
      }

      // X label
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '500 18px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.label.slice(0, 6), cx, plotBottom + 34);
    });
  } else if (chart.type === 'line') {
    const plotTop = 175;
    const plotBottom = h - 110;
    const plotH = plotBottom - plotTop;
    const plotLeft = 64;
    const plotW = w - 128;

    const coords = pts.map((p, i) => ({
      x: pts.length === 1 ? w / 2 : plotLeft + (i / (pts.length - 1)) * plotW,
      y: plotBottom - (p.value / maxVal) * plotH,
      p,
    }));

    // Draw animated smooth curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotLeft + plotW * ease + 24, h);
    ctx.clip();

    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    coords.forEach((c, i) => {
      if (i === 0) ctx.moveTo(c.x, c.y);
      else {
        const prev = coords[i - 1];
        const mx = (prev.x + c.x) / 2;
        ctx.bezierCurveTo(mx, prev.y, mx, c.y, c.x, c.y);
      }
    });
    ctx.stroke();

    coords.forEach((c, i) => {
      const isLast = i === coords.length - 1;
      ctx.fillStyle = isLast ? palette.positive : palette.ink;
      ctx.beginPath();
      ctx.arc(c.x, c.y, isLast ? 9 : 5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    coords.forEach((c) => {
      ctx.fillStyle = palette.inkMuted;
      ctx.font = '500 18px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.p.label.slice(0, 6), c.x, plotBottom + 36);
    });
  } else if (chart.type === 'ring') {
    const cx = w / 2;
    const cy = h / 2 + 24;
    const r = 135;
    const total = pts.reduce((s, p) => s + p.value, 0) || 1;
    const ratio = pts.length === 1 ? Math.min(1, pts[0].value / 100) : Math.min(1, pts[0].value / total);

    ctx.strokeStyle = palette.surfaceSubtle;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = palette.positive;
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio * ease);
    ctx.stroke();

    ctx.fillStyle = palette.ink;
    ctx.font = '700 44px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(formatVal(pts[0]?.value || 0, chart.unit), cx, cy + 12);
    ctx.fillStyle = palette.inkMuted;
    ctx.font = '500 20px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(pts[0]?.label || '', cx, cy + 48);
  } else {
    // split horizontal bar
    const total = pts.reduce((s, p) => s + p.value, 0) || 1;
    const barX = 48;
    const barY = h / 2 - 20;
    const barW = w - 96;
    const barH = 34;

    ctx.fillStyle = palette.surfaceSubtle;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 17);
    ctx.fill();

    let curX = barX;
    pts.forEach((p, i) => {
      const segW = (p.value / total) * barW * ease;
      ctx.fillStyle = i === 0 ? palette.positive : palette.ink;
      ctx.globalAlpha = i === 0 ? 1 : Math.max(0.25, 0.7 - i * 0.16);
      ctx.beginPath();
      ctx.roundRect(curX, barY, Math.max(6, segW - 4), barH, 12);
      ctx.fill();
      ctx.globalAlpha = 1;
      curX += segW;
    });

    pts.slice(0, 4).forEach((p, i) => {
      const y = barY + 86 + i * 34;
      ctx.fillStyle = i === 0 ? palette.ink : palette.inkSecondary;
      ctx.font = '600 20px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${p.label}`, 48, y);
      ctx.textAlign = 'right';
      ctx.fillText(`${formatVal(p.value, chart.unit)} (${Math.round((p.value / total) * 100)}%)`, w - 48, y);
    });
  }

  // Subtle Clarity watermark
  ctx.fillStyle = palette.inkMuted;
  ctx.font = '600 16px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Clarity', w - 48, h - 28);
}

export function ChatChartCard({ chart, palette }: Props) {
  const anim = useRef(new Animated.Value(0)).current;
  const [exporting, setExporting] = useState<'idle' | 'image' | 'video'>('idle');

  useEffect(() => {
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      damping: 18,
      stiffness: 110,
      useNativeDriver: false,
    }).start();
  }, [chart]);

  const pts = chart.points.slice(0, 16);
  const maxVal = Math.max(...pts.map((p) => p.value), 1);
  const totalVal = pts.reduce((s, p) => s + p.value, 0) || 1;
  const isWeb = Platform.OS === 'web' && typeof document !== 'undefined';

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadImage = async () => {
    if (!isWeb) {
      Alert.alert('Download on Web PWA', 'Open the Clarity web app to save PNG/Video exports.');
      return;
    }
    setExporting('image');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 680;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      drawChartFrame(ctx, 1080, 680, chart, palette, 1);
      await new Promise<void>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (!blob) return reject(new Error('PNG export failed'));
          const slug = chart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
          triggerDownload(blob, `clarity-${slug || 'chart'}.png`);
          resolve();
        }, 'image/png');
      });
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'Could not export PNG.');
    } finally {
      setExporting('idle');
    }
  };

  const handleDownloadVideo = async () => {
    if (!isWeb || typeof MediaRecorder === 'undefined') {
      Alert.alert('Video export', 'Animated video export requires Safari 17+ or Chrome on web.');
      return;
    }
    setExporting('video');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 680;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') {
        throw new Error('Canvas stream not supported in this browser');
      }

      const preferredTypes = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
      const mimeType = preferredTypes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () =>
          resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      });

      recorder.start();
      const totalFrames = 64; // ~2.1s at 30fps (1.3s draw + 0.8s hold)
      for (let f = 0; f <= totalFrames; f++) {
        const progress = Math.min(1, f / 38);
        drawChartFrame(ctx, 1080, 680, chart, palette, progress);
        await new Promise((r) => setTimeout(r, 33));
      }
      recorder.stop();
      const blob = await done;
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const slug = chart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
      triggerDownload(blob, `clarity-${slug || 'chart'}.${ext}`);
    } catch (e: any) {
      Alert.alert('Video export failed', e?.message || 'Try downloading as PNG instead.');
    } finally {
      setExporting('idle');
    }
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.title, { color: palette.ink }]}>{chart.title}</Text>
      {chart.subtitle ? (
        <Text style={[styles.subtitle, { color: palette.inkMuted }]}>
          {chart.subtitle}
        </Text>
      ) : null}

      {/* Visual body */}
      <View style={styles.visualWrap}>
        {chart.type === 'bars' && (
          <View style={styles.barsRow}>
            {pts.map((p, i) => {
              const targetH = Math.max(8, Math.round((p.value / maxVal) * 86));
              const hAnim = anim.interpolate({
                inputRange: [0, 1],
                outputRange: [4, targetH],
              });
              return (
                <View key={i} style={styles.barCol}>
                  <Text style={[styles.valMini, { color: palette.inkMuted }]}>
                    {formatVal(p.value, chart.unit)}
                  </Text>
                  <View style={styles.barSlot}>
                    <Animated.View
                      style={[
                        styles.bar,
                        {
                          height: hAnim,
                          backgroundColor: p.highlight ? palette.positive : palette.ink,
                          opacity: p.highlight ? 1 : 0.82,
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.barLbl, { color: palette.inkMuted }]}>
                    {p.label.slice(0, 4)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        {chart.type === 'line' && (() => {
          const w = 240;
          const h = 92;
          const pad = 14;
          const coords = pts.map((p, i) => ({
            x: pts.length === 1 ? w / 2 : pad + (i / (pts.length - 1)) * (w - pad * 2),
            y: pad + (1 - p.value / maxVal) * (h - pad * 2),
          }));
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
            <Animated.View style={{ opacity: anim, alignItems: 'center' }}>
              <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
                <Path d={d} stroke={palette.ink} strokeWidth={2.5} fill="none" strokeLinecap="round" />
                {last && (
                  <>
                    <Circle cx={last.x} cy={last.y} r={8} fill={palette.positive} opacity={0.2} />
                    <Circle cx={last.x} cy={last.y} r={4} fill={palette.positive} />
                  </>
                )}
              </Svg>
              <View style={styles.lineLabels}>
                <Text style={[styles.barLbl, { color: palette.inkMuted }]}>{pts[0]?.label}</Text>
                <Text style={[styles.barLbl, { color: palette.inkMuted }]}>
                  {pts[pts.length - 1]?.label}
                </Text>
              </View>
            </Animated.View>
          );
        })()}

        {chart.type === 'ring' && (() => {
          const size = 108;
          const r = 42;
          const circ = 2 * Math.PI * r;
          const ratio = pts.length === 1 ? Math.min(1, pts[0].value / 100) : Math.min(1, pts[0].value / totalVal);
          const dashOffset = anim.interpolate({
            inputRange: [0, 1],
            outputRange: [circ, circ * (1 - Math.max(0.05, ratio))],
          });
          return (
            <View style={styles.ringWrap}>
              <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                <Circle cx={size / 2} cy={size / 2} r={r} stroke={palette.surfaceSubtle} strokeWidth={7} fill="none" />
                <AnimatedCircle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  stroke={palette.positive}
                  strokeWidth={7}
                  strokeDasharray={`${circ} ${circ}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  rotation={-90}
                  origin={`${size / 2}, ${size / 2}`}
                  fill="none"
                />
              </Svg>
              <View style={styles.ringCenter}>
                <Text style={[styles.ringVal, { color: palette.ink }]}>
                  {formatVal(pts[0]?.value || 0, chart.unit)}
                </Text>
              </View>
            </View>
          );
        })()}

        {chart.type === 'split' && (
          <View style={{ width: '100%', gap: 8 }}>
            <View style={[styles.splitTrack, { backgroundColor: palette.surfaceSubtle }]}>
              {pts.slice(0, 4).map((p, i) => {
                const pct = (p.value / totalVal) * 100;
                const wAnim = anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', `${Math.max(8, pct)}%`],
                });
                return (
                  <Animated.View
                    key={i}
                    style={[
                      styles.splitSeg,
                      {
                        width: wAnim,
                        backgroundColor: i === 0 ? palette.positive : palette.ink,
                        opacity: i === 0 ? 1 : Math.max(0.25, 0.7 - i * 0.16),
                      },
                    ]}
                  />
                );
              })}
            </View>
            <View style={{ gap: 3 }}>
              {pts.slice(0, 4).map((p, i) => (
                <View key={i} style={styles.splitRow}>
                  <Text style={{ color: palette.inkSecondary, fontSize: 12 }}>{p.label}</Text>
                  <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                    {formatVal(p.value, chart.unit)} · {Math.round((p.value / totalVal) * 100)}%
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* Quiet Export Actions (PNG + Animated Video) */}
      <View style={[styles.actions, { borderTopColor: palette.border }]}>
        <Pressable
          onPress={handleDownloadImage}
          disabled={exporting !== 'idle'}
          hitSlop={8}
          style={styles.actionBtn}
        >
          {exporting === 'image' ? (
            <ActivityIndicator size="small" color={palette.inkMuted} />
          ) : (
            <Ionicons name="image-outline" size={14} color={palette.inkSecondary} />
          )}
          <Text style={[styles.actionLbl, { color: palette.inkSecondary }]}>Save PNG</Text>
        </Pressable>

        {chart.animated !== false && (
          <Pressable
            onPress={handleDownloadVideo}
            disabled={exporting !== 'idle'}
            hitSlop={8}
            style={styles.actionBtn}
          >
            {exporting === 'video' ? (
              <ActivityIndicator size="small" color={palette.inkMuted} />
            ) : (
              <Ionicons name="videocam-outline" size={14} color={palette.inkSecondary} />
            )}
            <Text style={[styles.actionLbl, { color: palette.inkSecondary }]}>Save Video</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 248,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  visualWrap: {
    marginTop: 14,
    marginBottom: 12,
    alignItems: 'center',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    width: '100%',
    gap: 6,
  },
  barCol: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
  },
  barSlot: {
    height: 90,
    justifyContent: 'flex-end',
  },
  bar: {
    width: 14,
    borderRadius: 6,
  },
  valMini: {
    fontSize: 9,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  barLbl: {
    fontSize: 10,
    fontWeight: '500',
  },
  lineLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: 240,
    paddingHorizontal: 10,
  },
  ringWrap: {
    width: 108,
    height: 108,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringVal: {
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  splitTrack: {
    height: 9,
    borderRadius: 5,
    flexDirection: 'row',
    overflow: 'hidden',
    gap: 2,
  },
  splitSeg: {
    height: 9,
    borderRadius: 5,
  },
  splitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  actionLbl: {
    fontSize: 11,
    fontWeight: '600',
  },
});
