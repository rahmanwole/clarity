import { ColorBlindMode, TextScaleMode } from '../types/finance';

export interface ThemePalette {
  bg: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  threadLine: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  accentInk: string;
  positive: string;
  positiveBg: string;
  negative: string;
  negativeBg: string;
  attention: string;
  attentionBg: string;
  focusRing: string;
  isDark: boolean;
}

const SEMANTIC_BY_MODE: Record<
  ColorBlindMode,
  {
    light: { positive: string; positiveBg: string; negative: string; negativeBg: string; attention: string; attentionBg: string };
    dark: { positive: string; positiveBg: string; negative: string; negativeBg: string; attention: string; attentionBg: string };
  }
> = {
  default: {
    light: {
      positive: '#147A4B',
      positiveBg: '#EEF8F2',
      negative: '#C23838',
      negativeBg: '#FDF1F1',
      attention: '#9A6300',
      attentionBg: '#FDF6E7',
    },
    dark: {
      positive: '#4ADE80',
      positiveBg: '#12291C',
      negative: '#F87171',
      negativeBg: '#2C1414',
      attention: '#FBBF24',
      attentionBg: '#2B210B',
    },
  },
  // Blue / Vermilion — safe for red-green color blindness (protanopia & deuteranopia)
  deuteranopia: {
    light: {
      positive: '#005AB5',
      positiveBg: '#EDF4FC',
      negative: '#C84B00',
      negativeBg: '#FDF2EC',
      attention: '#6B4C9A',
      attentionBg: '#F4F0FA',
    },
    dark: {
      positive: '#60A5FA',
      positiveBg: '#102138',
      negative: '#FB923C',
      negativeBg: '#2E1A0E',
      attention: '#C084FC',
      attentionBg: '#241733',
    },
  },
  // Teal / Rose — safe for blue-yellow color blindness (tritanopia)
  tritanopia: {
    light: {
      positive: '#0F766E',
      positiveBg: '#EDF7F6',
      negative: '#BE123C',
      negativeBg: '#FDF0F4',
      attention: '#525252',
      attentionBg: '#F4F4F5',
    },
    dark: {
      positive: '#2DD4BF',
      positiveBg: '#0E2927',
      negative: '#FB7185',
      negativeBg: '#2D121A',
      attention: '#D4D4D8',
      attentionBg: '#262626',
    },
  },
  // High-contrast monochrome — relies purely on contrast + symbols (↗ ↘ ◆)
  monochrome: {
    light: {
      positive: '#101010',
      positiveBg: '#F2F2F2',
      negative: '#101010',
      negativeBg: '#EAEAEA',
      attention: '#101010',
      attentionBg: '#F5F5F5',
    },
    dark: {
      positive: '#FAFAFA',
      positiveBg: '#222222',
      negative: '#FAFAFA',
      negativeBg: '#2A2A2A',
      attention: '#FAFAFA',
      attentionBg: '#1E1E1E',
    },
  },
};

export function getThemePalette(isDark: boolean, colorBlindMode: ColorBlindMode): ThemePalette {
  const sem = SEMANTIC_BY_MODE[colorBlindMode][isDark ? 'dark' : 'light'];

  if (isDark) {
    return {
      bg: '#101010',
      surface: '#161616',
      surfaceSubtle: '#1D1D1D',
      border: '#262626',
      borderStrong: '#383838',
      threadLine: '#2E2E2E',
      ink: '#F5F5F5',
      inkSecondary: '#A3A3A3',
      inkMuted: '#737373',
      accent: '#F5F5F5',
      accentInk: '#101010',
      focusRing: '#FFFFFF',
      isDark: true,
      ...sem,
    };
  }

  return {
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceSubtle: '#F7F7F7',
    border: '#EBEBEB',
    borderStrong: '#D4D4D4',
    threadLine: '#E2E2E2',
    ink: '#101010',
    inkSecondary: '#5C5C5C',
    inkMuted: '#8E8E93',
    accent: '#101010',
    accentInk: '#FFFFFF',
    focusRing: '#101010',
    isDark: false,
    ...sem,
  };
}

export function getTypeScale(mode: TextScaleMode) {
  const mult = mode === 'distance' ? 1.24 : mode === 'large' ? 1.12 : 1;
  return {
    hero: Math.round(34 * mult),
    title: Math.round(22 * mult),
    heading: Math.round(17 * mult),
    body: Math.round(15 * mult),
    caption: Math.round(13 * mult),
    micro: Math.round(11 * mult),
    lineHeightBody: Math.round(22 * mult),
  };
}

export const SENTIMENT_GLYPH = {
  positive: '↗',
  negative: '↘',
  neutral: '·',
  attention: '◆',
} as const;
