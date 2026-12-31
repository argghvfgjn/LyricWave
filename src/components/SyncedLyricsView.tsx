import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  PixelRatio,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing as ReanimatedEasing,
  Extrapolation,
  interpolate,
  runOnJS,
  scrollTo,
  SharedValue,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { LyricsState } from '../context/PlayerContext';
import { AppLanguage, getStrings } from '../i18n/strings';
import {
  getCachedFuriganaForLyrics,
  getCachedWordGroupFuriganaForLyrics,
  groupWordsIntoUnbreakableTokens,
} from '../lyrics/katakana';
import {
  buildOverlapGroups,
  computeActiveLineIndices,
  computeAnchoredScrollYForKanaToggle,
  computeEndDismissScrollY,
  computeEndFooterScrollY,
  computeInterludeState,
  computeLyricScrollTargetY,
  computeOverlapPinAnchorIndex,
  EDGE_FADE_BOTTOM_DP,
  EDGE_FADE_TOP_DP,
  INTERLUDE_DOTS_HEIGHT,
  LYRICS_TOP_PADDING,
  MAX_OVERLAP_PIN_LINES,
  UNIFORM_INACTIVE_LYRIC_ALPHA,
} from '../lyrics/scrollGeometry';
import { LyricsLine, LyricsWord } from '../lyrics/types';
import { LyricWaveKanaReveal } from '../native/LyricWaveKanaReveal';
import {
  isNativeSweepTextAvailable,
  LyricWaveSweepText,
} from '../native/LyricWaveSweepText';
import {
  computeAdaptiveSliceCount,
  computeSweepSliceGeometry,
} from '../utils/sweepGradient';

interface SyncedLyricsViewProps {
  lyricsState: LyricsState;
  currentTrackId?: string;
  positionRef: React.MutableRefObject<number>;
  /** Incremented whenever user seeks / restarts / switches track so paused lyrics & 3-dots sync immediately */
  seekNonce?: number;
  isPlaying: boolean;
  /** Sync lyric position immediately when the sheet begins opening */
  isSheetOpen?: boolean;
  /** Shared sheet drag progress — pauses rAF JS commits while actively dragging */
  sheetProgress?: SharedValue<number>;
  /** Pause 120Hz rAF clock completely when player sheet is closed or on another tab */
  isActiveView?: boolean;
  /** Show offline CMU-based katakana pronunciation guide beneath English lines */
  showFurigana?: boolean;
  /** Tablet/wide screen typography & layout adaptation (phone layout stays untouched) */
  isTablet?: boolean;
  /** Compact 1:1 / Galaxy Flip split-screen 2-pane typography */
  compactSplit?: boolean;
  /** Hide & scroll completely past the end source credit (true on tablet, false on phone) */
  hideEndFooter?: boolean;
  /** Vertically center the active lyric line (optional) */
  centerActiveLine?: boolean;
  /** Lightweight mode: 3-slice sweep, no animated Yoga height/margin relayout, native scroll */
  lightweightMode?: boolean;
  /** UI language ('ja' | 'en') — hides katakana automatically in 'en' mode */
  language?: AppLanguage;
  /** Target refresh rate Hz (60/90/120/144) from auto-detect or user preset */
  targetRefreshRateHz?: number;
  /** Per-track user sync offset in ms (positive advances lyrics earlier) */
  lyricsOffsetMs?: number;
  /** Brief feedback notice from refetch/import actions */
  lyricsStatusNotice?: string | null;
  /** Optional parent-controlled tools modal state (avoids floating pill overlapping lyrics) */
  toolsOpen?: boolean;
  onSetToolsOpen?: (open: boolean) => void;
  onSeekToMs: (ms: number) => void;
  onRefreshLyrics: () => void;
  onRefetchAlternative?: () => Promise<void> | void;
  onAdjustOffsetMs?: (deltaMs: number) => void;
  onResetOffsetMs?: () => void;
  onImportCustomLyrics?: (rawText: string, fileName?: string) => Promise<boolean>;
  onRevertCustomLyrics?: () => Promise<void> | void;
  onClearStatusNotice?: () => void;
}

const INTERLUDE_GAP_THRESHOLD_MS = 4500;
const LINE_LEAD_MS = 140;
const LYRIC_PAST_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA;
const LYRIC_FUTURE_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA;
const LYRIC_ACTIVE_UNLIT_OPACITY = UNIFORM_INACTIVE_LYRIC_ALPHA;
const SCROLL_ANIM_DURATION_MS = 360;
const SCROLL_ANIM_EASING = ReanimatedEasing.bezier(0.32, 0.72, 0.16, 1);
const USER_SCROLL_PAUSE_MS = 3000;
const PREWARM_BEHIND_ROWS = 1;
const PREWARM_AHEAD_ROWS = 4;

interface NativeSweepMetrics {
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  letterSpacing: number;
}

function getWordSweepMetrics(
  isBackground: boolean | undefined,
  kanaModeOn: boolean,
  isTablet: boolean | undefined,
  compactSplit?: boolean
): NativeSweepMetrics {
  if (compactSplit) {
    if (isBackground) {
      return kanaModeOn
        ? { fontSize: 13, lineHeight: 17, fontWeight: 700, letterSpacing: -0.2 }
        : { fontSize: 14, lineHeight: 18, fontWeight: 700, letterSpacing: -0.2 };
    }
    return kanaModeOn
      ? { fontSize: 17.5, lineHeight: 22, fontWeight: 800, letterSpacing: -0.3 }
      : { fontSize: 20, lineHeight: 25, fontWeight: 800, letterSpacing: -0.35 };
  }
  if (isBackground) {
    if (kanaModeOn) {
      return isTablet
        ? { fontSize: 22, lineHeight: 28, fontWeight: 700, letterSpacing: -0.3 }
        : { fontSize: 24, lineHeight: 30, fontWeight: 700, letterSpacing: -0.35 };
    }
    return isTablet
      ? { fontSize: 25, lineHeight: 32, fontWeight: 700, letterSpacing: -0.3 }
      : { fontSize: 27, lineHeight: 35, fontWeight: 700, letterSpacing: -0.4 };
  }
  if (kanaModeOn) {
    return isTablet
      ? { fontSize: 34, lineHeight: 41, fontWeight: 800, letterSpacing: -0.5 }
      : { fontSize: 36, lineHeight: 43, fontWeight: 800, letterSpacing: -0.6 };
  }
  return isTablet
    ? { fontSize: 38, lineHeight: 47, fontWeight: 800, letterSpacing: -0.5 }
    : { fontSize: 42, lineHeight: 52, fontWeight: 800, letterSpacing: -0.7 };
}

function getKanaSweepMetrics(
  isBackground: boolean | undefined,
  isTablet: boolean | undefined,
  compactSplit?: boolean
): NativeSweepMetrics {
  if (compactSplit) {
    if (isBackground) {
      return { fontSize: 9.5, lineHeight: 12.5, fontWeight: 700, letterSpacing: 0.05 };
    }
    return { fontSize: 11, lineHeight: 14, fontWeight: 700, letterSpacing: 0.05 };
  }
  if (isBackground) {
    return { fontSize: 15, lineHeight: 19, fontWeight: 700, letterSpacing: 0.1 };
  }
  return isTablet
    ? { fontSize: 19, lineHeight: 24, fontWeight: 700, letterSpacing: 0.1 }
    : { fontSize: 21, lineHeight: 26, fontWeight: 700, letterSpacing: 0.1 };
}

const LYRIC_SWEEP_FEATHER_RATIO = 0.22;
const SLICE_BOUNDS_FULL = { min: 6, max: 8 } as const;
const SLICE_BOUNDS_KANA = { min: 5, max: 6 } as const;
const SLICE_BOUNDS_LITE = { min: 3, max: 4 } as const;
// Ultra-fast fade-out: imperceptibly quick without looking like a harsh blink
const LINE_FADE_OUT_MS = 45;
const LINE_END_HOLD_MS = 15;
// Heavily decelerated zero-bounce easing for katakana expand/collapse
const KANA_TOGGLE_EASING = ReanimatedEasing.bezier(0.16, 1, 0.3, 1);
const KANA_TOGGLE_MS = 220;

const snapPx = (value: number): number => PixelRatio.roundToNearestPixel(value);

/**
 * Child overlay mounted ONLY on active or currently fading-out words that were
 * actually lit, so inactive lines register ZERO `useAnimatedStyle` hooks in Reanimated
 * and unlit trailing words never flash bright white on early deactivation!
 */
const WordFadeOverlay = React.memo(function WordFadeOverlay({
  text,
  textStyle,
  safeInnerWidth,
  isLineActive,
  fadeOutP,
  litFactor,
}: {
  text: string;
  textStyle: any;
  safeInnerWidth: number;
  isLineActive: boolean;
  fadeOutP: SharedValue<number>;
  litFactor: number;
}) {
  const fadeOverlayStyle = useAnimatedStyle(() => ({
    opacity: isLineActive ? 0 : fadeOutP.value * litFactor,
  }), [isLineActive, litFactor]);

  return (
    <Reanimated.Text
      pointerEvents="none"
      style={[
        textStyle,
        styles.overlayFull,
        styles.litWordText,
        styles.noShrinkText,
        safeInnerWidth > 0 ? { width: safeInnerWidth } : undefined,
        fadeOverlayStyle,
      ]}
      ellipsizeMode="clip"
    >
      {text}
    </Reanimated.Text>
  );
});

/**
 * Compute piecewise-linear normalized progress (0..1) across a word group's syllables
 * weighted by character count so katakana sweeps at the EXACT same visual percentage
 * speed as the English word above it — even for multi-syllable words with uneven timings!
 */
function computeGroupWordProgress(
  group: LyricsWord[],
  effectivePosMs: number,
  isLineActive: boolean
): number {
  if (!isLineActive || group.length === 0) return 0;
  const firstStart = group[0].startMs;
  const lastEnd = group[group.length - 1].endMs;
  if (effectivePosMs <= firstStart) return 0;
  if (effectivePosMs >= lastEnd - 18) return 1;

  if (group.length === 1) {
    const dur = Math.max(50, lastEnd - firstStart);
    return Math.max(0, Math.min(1, (effectivePosMs - firstStart) / dur));
  }

  let totalWeight = 0;
  const weights = group.map((w) => {
    const len = Math.max(1, w.text.trim().length);
    totalWeight += len;
    return len;
  });

  let cumWeight = 0;
  for (let i = 0; i < group.length; i++) {
    const w = group[i];
    const startFrac = cumWeight / totalWeight;
    const endFrac = (cumWeight + weights[i]) / totalWeight;
    if (effectivePosMs < w.startMs) {
      return startFrac;
    }
    if (effectivePosMs <= w.endMs) {
      const dur = Math.max(50, w.endMs - w.startMs);
      const localP = Math.max(0, Math.min(1, (effectivePosMs - w.startMs) / dur));
      return startFrac + localP * (endFrac - startFrac);
    }
    cumWeight += weights[i];
  }
  return 1;
}

/**
 * Build a true continuous CSS linear-gradient text mask on Web (1 single pass, 0 extra DOM nodes).
 */
function buildWebTextGradientStyle(
  rawEdge: number,
  featherPx: number,
  baseAlpha: number,
  peakAlpha: number
): any {
  const stopPositions = [0, 0.09, 0.18, 0.27, 0.36, 0.45, 0.55, 0.64, 0.73, 0.82, 0.91, 1];
  const stops: string[] = [];
  const startPx = Math.max(0, rawEdge - featherPx);
  if (startPx > 0) {
    stops.push(`rgba(255,255,255,${peakAlpha.toFixed(3)}) 0px`);
    stops.push(`rgba(255,255,255,${peakAlpha.toFixed(3)}) ${startPx.toFixed(2)}px`);
  }
  for (const frac of stopPositions) {
    const smooth = frac * frac * (3 - 2 * frac);
    const alpha = peakAlpha + (baseAlpha - peakAlpha) * smooth;
    const px = rawEdge - featherPx + frac * featherPx;
    stops.push(`rgba(255,255,255,${alpha.toFixed(3)}) ${Math.max(0, px).toFixed(2)}px`);
  }
  stops.push(`rgba(255,255,255,${baseAlpha.toFixed(3)}) 100%`);
  return {
    color: 'transparent',
    backgroundImage: `linear-gradient(90deg, ${stops.join(', ')})`,
    backgroundClip: 'text',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  };
}

/**
 * Single-pass non-overlapping text sweep renderer (shared by English words & Katakana).
 *
 * Why this eliminates the "hyper-sharp / jagged flash during sweep -> soft rounding after":
 * Stacking 20 overlapping translucent <Text> copies rasterizes anti-aliased glyph fringes
 * 21 times on Android, saturating edge pixels into a thick harsh silhouette!
 * Using exact pixel-snapped NON-OVERLAPPING vertical slices draws EVERY glyph pixel
 * EXACTLY 1 TIME — guaranteeing identical anti-aliasing, stroke weight, and brightness
 * before, during, and after the sweep completes!
 */
const SinglePassSweepText = React.memo(function SinglePassSweepText({
  text,
  textStyle,
  wrapStyle,
  progressOverride,
  startMs,
  endMs,
  effectivePosMs,
  isLineActive,
  showFadeOverlay,
  fadeOutP,
  inactiveAlpha,
  sliceBounds,
}: {
  text: string;
  textStyle: any;
  wrapStyle: any;
  /** Optional externally synchronized 0..1 progress (keeps katakana locked to English word speed!) */
  progressOverride?: number;
  startMs: number;
  endMs: number;
  effectivePosMs: number;
  isLineActive: boolean;
  showFadeOverlay: boolean;
  fadeOutP: SharedValue<number>;
  inactiveAlpha: number;
  sliceBounds: { readonly min: number; readonly max: number };
}) {
  const widthRef = useRef(0);
  const lastLitFactorRef = useRef(0);
  const [measuredWidth, setMeasuredWidth] = useState(0);

  const dur = Math.max(50, endMs - startMs);
  const rawProgress = isLineActive
    ? progressOverride !== undefined
      ? Math.max(0, Math.min(1, progressOverride))
      : Math.max(0, Math.min(1, (effectivePosMs - startMs) / dur))
    : 0;
  const isComplete =
    isLineActive && (rawProgress >= 0.985 || effectivePosMs >= endMs - 18);
  const progress = isComplete ? 1 : rawProgress;

  // Remember how brightly this word was actually lit while active so early deactivation
  // NEVER flashes unlit trailing words bright white!
  if (isLineActive) {
    lastLitFactorRef.current = isComplete ? 1 : progress;
  }
  const litFactor = isLineActive ? (isComplete ? 1 : progress) : lastLitFactorRef.current;

  const baseAlpha = isLineActive ? LYRIC_ACTIVE_UNLIT_OPACITY : inactiveAlpha;
  const safeInnerWidth = measuredWidth > 0 ? Math.ceil(measuredWidth) + 28 : 0;

  // Scale-invariant proportional feather: at every progress `p` in [0, 1],
  // solidEnd / width = (1 + r) * p - r  AND  rawEdge / width = (1 + r) * p!
  // This guarantees English AND narrower Katakana sweep at the EXACT same visual pace!
  const featherPx =
    measuredWidth > 0
      ? Math.max(8, Math.min(32, measuredWidth * LYRIC_SWEEP_FEATHER_RATIO))
      : 0;
  const rawEdge =
    measuredWidth > 0 ? (measuredWidth + featherPx) * progress : 0;

  const showSweep = isLineActive && (progress > 0 || isComplete);
  const litBaseDirectly = showSweep && (isComplete || measuredWidth <= 0);
  const useWebGradient = Platform.OS === 'web' && showSweep && !litBaseDirectly;
  const useNativeSlices = Platform.OS !== 'web' && showSweep && !litBaseDirectly;

  const adaptiveSliceCount = useNativeSlices
    ? computeAdaptiveSliceCount(featherPx, sliceBounds.min, sliceBounds.max)
    : 0;
  const sweepGeo = useNativeSlices
    ? computeSweepSliceGeometry({
        rawEdge,
        featherPx,
        safeInnerWidth,
        baseAlpha,
        sliceCount: adaptiveSliceCount,
        snap: snapPx,
      })
    : null;
  const solidEnd = sweepGeo ? sweepGeo.solidEnd : 0;
  const unlitStart = sweepGeo ? sweepGeo.unlitStart : 0;

  return (
    <View
      style={wrapStyle}
      onLayout={(e) => {
        const w = Math.ceil(e.nativeEvent.layout.width);
        if (w > 0 && Math.abs(w - widthRef.current) > 0.25) {
          widthRef.current = w;
          setMeasuredWidth(w);
        }
      }}
    >
      {/* Spacer / Direct 1-pass Text when unlit, complete, or using Web CSS gradient */}
      <Text
        style={[
          textStyle,
          useNativeSlices
            ? styles.invisibleSpacer
            : useWebGradient
              ? buildWebTextGradientStyle(rawEdge, featherPx, baseAlpha, 1)
              : {
                  color: litBaseDirectly
                    ? '#FFFFFF'
                    : `rgba(255, 255, 255, ${baseAlpha.toFixed(2)})`,
                },
        ]}
        ellipsizeMode="clip"
      >
        {text}
      </Text>

      {/* Native non-overlapping single-pass slices (0 overdraw, 0 jagged AA saturation!) */}
      {useNativeSlices ? (
        <>
          {solidEnd > 0 ? (
            <View
              pointerEvents="none"
              style={[styles.sliceClip, { left: 0, width: solidEnd }]}
            >
              <Text
                style={[
                  textStyle,
                  styles.sliceInnerText,
                  { left: 0, width: safeInnerWidth, color: '#FFFFFF' },
                ]}
                ellipsizeMode="clip"
              >
                {text}
              </Text>
            </View>
          ) : null}

          {sweepGeo
            ? sweepGeo.slices.map((slice) => (
                <View
                  key={slice.index}
                  pointerEvents="none"
                  style={[styles.sliceClip, { left: slice.x0, width: slice.width }]}
                >
                  <Text
                    style={[
                      textStyle,
                      styles.sliceInnerText,
                      {
                        left: -slice.x0,
                        width: safeInnerWidth,
                        color: `rgba(255, 255, 255, ${slice.alpha.toFixed(3)})`,
                      },
                    ]}
                    ellipsizeMode="clip"
                  >
                    {text}
                  </Text>
                </View>
              ))
            : null}

          {safeInnerWidth - unlitStart > 0 ? (
            <View
              pointerEvents="none"
              style={[
                styles.sliceClip,
                { left: unlitStart, width: safeInnerWidth - unlitStart },
              ]}
            >
              <Text
                style={[
                  textStyle,
                  styles.sliceInnerText,
                  {
                    left: -unlitStart,
                    width: safeInnerWidth,
                    color: `rgba(255, 255, 255, ${baseAlpha.toFixed(2)})`,
                  },
                ]}
                ellipsizeMode="clip"
              >
                {text}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}

      {/* Ghost-free, flash-free 45ms UI-thread fade-out ONLY for words that were actually lit */}
      {showFadeOverlay && !isLineActive && litFactor > 0.06 ? (
        <WordFadeOverlay
          text={text}
          textStyle={textStyle}
          safeInnerWidth={safeInnerWidth}
          isLineActive={false}
          fadeOutP={fadeOutP}
          litFactor={Math.min(1, litFactor)}
        />
      ) : null}
    </View>
  );
});

/**
 * Individual dot driven directly by UI-thread `progressSV` (0 React re-renders during interludes!).
 */
const InterludeDotItem = React.memo(function InterludeDotItem({
  index,
  progressSV,
  frozenProgressSV,
  activeFlagSV,
}: {
  index: number;
  progressSV: SharedValue<number>;
  frozenProgressSV: SharedValue<number>;
  activeFlagSV: SharedValue<number>;
}) {
  const segStart = index / 3;
  const dotStyle = useAnimatedStyle(() => {
    const rawP = activeFlagSV.value > 0.5 ? progressSV.value : frozenProgressSV.value;
    const p = Math.max(0, Math.min(1, rawP));
    const rawT = Math.max(0, Math.min(1, (p - segStart) * 3));
    const eased = rawT * rawT * (3 - 2 * rawT);
    return {
      opacity: 0.22 + eased * 0.78,
    };
  }, [segStart]);

  return <Reanimated.View style={[styles.interludeDot, dotStyle]} />;
});

/**
 * 3-dot interlude indicator (• • •) driven 100% on the UI thread via Reanimated.
 * - Upcoming mid-song slots stay at height 0 (ZERO permanent 40dp blank gap between lines!).
 * - Entering expands the slot once to 40dp (1 single discrete layout pass, ZERO per-frame relayouts).
 * - Completed slots stay expanded (`keepExpanded`) off-screen above while the next line glides
 *   smoothly +40dp onto Line 1 with ZERO snap, and reset to 0dp on backward seek or track change.
 * - GPU-only opacity + scale + translateY enter/exit with exact reverse timing on exit.
 * - Dot fill progress driven by SharedValue `progressSV` (0 React re-renders/sec!).
 */
const InterludeDots = React.memo(function InterludeDots({
  visible,
  progressSV,
  resetKey,
  accessibilityLabel,
  lightweightMode,
  isIntro = false,
  keepExpanded = false,
}: {
  visible: boolean;
  progressSV: SharedValue<number>;
  resetKey?: string;
  accessibilityLabel: string;
  lightweightMode: boolean;
  isIntro?: boolean;
  keepExpanded?: boolean;
}) {
  const appear = useSharedValue(visible ? 1 : 0);
  const frozenProgressSV = useSharedValue(visible ? progressSV.value : 0);
  const activeFlagSV = useSharedValue(visible ? 1 : 0);
  const [hasShown, setHasShown] = useState(Boolean(isIntro || visible));
  const prevResetKeyRef = useRef(resetKey);
  const prevVisibleRef = useRef(visible);

  const sameSong = prevResetKeyRef.current === resetKey;
  const effectiveHasShown = sameSong ? hasShown : false;
  const slotExpanded = Boolean(isIntro || visible || (effectiveHasShown && keepExpanded));

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      prevVisibleRef.current = visible;
      cancelAnimation(appear);
      activeFlagSV.value = visible ? 1 : 0;
      frozenProgressSV.value = visible ? progressSV.value : 0;
      appear.value = visible ? 1 : 0;
      setHasShown(Boolean(isIntro || visible));
      return;
    }
    if (visible && !hasShown) {
      setHasShown(true);
    } else if (!isIntro && !visible && !keepExpanded && hasShown) {
      setHasShown(false);
    }
  }, [resetKey, isIntro, visible, keepExpanded, hasShown, appear, activeFlagSV, frozenProgressSV, progressSV]);

  useEffect(() => {
    if (prevVisibleRef.current === visible) return;
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;

    if (!visible && wasVisible) {
      // Freeze each dot at its exact final opacity BEFORE any next interlude mutates progressSV!
      frozenProgressSV.value = progressSV.value;
      activeFlagSV.value = 0;
    } else if (visible) {
      activeFlagSV.value = 1;
    }

    cancelAnimation(appear);
    appear.value = withTiming(visible ? 1 : 0, {
      duration: lightweightMode ? (visible ? 120 : 90) : visible ? 220 : 180,
      easing: visible
        ? ReanimatedEasing.out(ReanimatedEasing.cubic)
        : ReanimatedEasing.in(ReanimatedEasing.cubic),
    });
  }, [visible, lightweightMode, appear, activeFlagSV, frozenProgressSV, progressSV]);

  const rowAnimStyle = useAnimatedStyle(() => {
    const v = appear.value;
    if (lightweightMode) {
      return {
        opacity: v <= 0.01 ? 0 : v,
      };
    }
    return {
      opacity: v <= 0.005 ? 0 : v,
      transform: [
        { translateY: interpolate(v, [0, 1], [-4, 0], Extrapolation.CLAMP) },
        { scale: interpolate(v, [0, 1], [0.78, 1], Extrapolation.CLAMP) },
      ],
    };
  }, [lightweightMode]);

  return (
    <View
      pointerEvents="none"
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.interludeClipWrap,
        { height: slotExpanded ? INTERLUDE_DOTS_HEIGHT : 0 },
      ]}
    >
      <Reanimated.View style={[styles.interludeRow, rowAnimStyle]}>
        <InterludeDotItem index={0} progressSV={progressSV} frozenProgressSV={frozenProgressSV} activeFlagSV={activeFlagSV} />
        <InterludeDotItem index={1} progressSV={progressSV} frozenProgressSV={frozenProgressSV} activeFlagSV={activeFlagSV} />
        <InterludeDotItem index={2} progressSV={progressSV} frozenProgressSV={frozenProgressSV} activeFlagSV={activeFlagSV} />
      </Reanimated.View>
    </View>
  );
});

/**
 * 120Hz-optimized pure-TEXT feathered wipe word (2 layers instead of 4!).
 * CRITICAL Android / Tablet fix:
 * - Both `isComplete` AND `isFadingOut` overlays receive explicit `width: safeInnerWidth`
 *   + `noShrinkText` (and NO `numberOfLines={1}` clip trap) so Android tablet DPI fractional
 *   rounding NEVER clips or dims the last character of a word!
 * - `rawEdge` sweeps cleanly past right glyph overhang (+10px) and snaps to full white at >= 0.985.
 */
const SweepingSyllable = React.memo(function SweepingSyllable({
  word,
  effectivePosMs,
  isLineActive,
  showFadeOverlay,
  usePrewarmedNative,
  fadeOutP,
  inactiveAlpha,
  isBackground,
  isTablet,
  compactSplit,
  kanaModeOn,
  lightweightMode,
  appendSpace,
  nativeClockPosMs,
  nativeClockWallMs,
  nativeIsPlaying,
  nativeSyncNonce,
}: {
  word: LyricsWord;
  effectivePosMs: number;
  isLineActive: boolean;
  showFadeOverlay: boolean;
  usePrewarmedNative: boolean;
  fadeOutP: SharedValue<number>;
  inactiveAlpha: number;
  isBackground?: boolean;
  isTablet?: boolean;
  compactSplit?: boolean;
  kanaModeOn: boolean;
  lightweightMode: boolean;
  appendSpace: boolean;
  nativeClockPosMs: number;
  nativeClockWallMs: number;
  nativeIsPlaying: boolean;
  nativeSyncNonce: number;
}) {
  const displayText =
    word.text + (appendSpace ? (Platform.OS === 'web' ? '\u00A0' : ' ') : '');
  const textStyle = compactSplit
    ? isBackground
      ? kanaModeOn
        ? styles.bgLineTextKanaCompact
        : styles.bgLineTextCompact
      : kanaModeOn
        ? styles.lineTextKanaCompact
        : styles.lineTextCompact
    : isBackground
      ? kanaModeOn
        ? isTablet
          ? styles.bgLineTextKanaTablet
          : styles.bgLineTextKana
        : isTablet
          ? styles.bgLineTextTablet
          : styles.bgLineText
      : kanaModeOn
        ? isTablet
          ? styles.lineTextKanaTablet
          : styles.lineTextKana
        : isTablet
          ? styles.lineTextTablet
          : styles.lineText;

  if (isNativeSweepTextAvailable) {
    if (!usePrewarmedNative && !isLineActive && !showFadeOverlay) {
      return (
        <View style={styles.wordWrap}>
          <Text
            style={[
              textStyle,
              { color: `rgba(255, 255, 255, ${inactiveAlpha.toFixed(2)})` },
            ]}
            ellipsizeMode="clip"
          >
            {displayText}
          </Text>
        </View>
      );
    }
    const m = getWordSweepMetrics(isBackground, kanaModeOn, isTablet, compactSplit);
    return (
      <LyricWaveSweepText
        text={displayText}
        textStyle={textStyle}
        wrapStyle={styles.wordWrap}
        fontSize={m.fontSize}
        lineHeight={m.lineHeight}
        fontWeight={m.fontWeight}
        letterSpacing={m.letterSpacing}
        baseAlpha={isLineActive ? LYRIC_ACTIVE_UNLIT_OPACITY : inactiveAlpha}
        featherRatio={LYRIC_SWEEP_FEATHER_RATIO}
        startMs={word.startMs}
        endMs={word.endMs}
        anchorPosMs={nativeClockPosMs}
        anchorWallMs={nativeClockWallMs}
        isPlaying={nativeIsPlaying}
        isLineActive={isLineActive}
        fadeOutMs={LINE_FADE_OUT_MS}
        syncNonce={nativeSyncNonce}
      />
    );
  }

  return (
    <SinglePassSweepText
      text={displayText}
      textStyle={textStyle}
      wrapStyle={styles.wordWrap}
      startMs={word.startMs}
      endMs={word.endMs}
      effectivePosMs={effectivePosMs}
      isLineActive={isLineActive}
      showFadeOverlay={showFadeOverlay}
      fadeOutP={fadeOutP}
      inactiveAlpha={inactiveAlpha}
      sliceBounds={lightweightMode ? SLICE_BOUNDS_LITE : SLICE_BOUNDS_FULL}
    />
  );
});

/**
 * Per-word katakana furigana synced directly under its English word token,
 * matching the EXACT brightness (#FFFFFF lit / 0.38 active base / progressive inactive),
 * proportional sweep speed, and anti-aliased rendering of the original lyric text!
 */
const SweepingKatakana = React.memo(function SweepingKatakana({
  text,
  progressOverride,
  startMs,
  endMs,
  effectivePosMs,
  isLineActive,
  showFadeOverlay,
  usePrewarmedNative,
  fadeOutP,
  inactiveAlpha,
  isBackground,
  isTablet,
  compactSplit,
  lightweightMode,
  nativeClockPosMs,
  nativeClockWallMs,
  nativeIsPlaying,
  nativeSyncNonce,
}: {
  text: string;
  progressOverride: number;
  startMs: number;
  endMs: number;
  effectivePosMs: number;
  isLineActive: boolean;
  showFadeOverlay: boolean;
  usePrewarmedNative: boolean;
  fadeOutP: SharedValue<number>;
  inactiveAlpha: number;
  isBackground?: boolean;
  isTablet?: boolean;
  compactSplit?: boolean;
  lightweightMode: boolean;
  nativeClockPosMs: number;
  nativeClockWallMs: number;
  nativeIsPlaying: boolean;
  nativeSyncNonce: number;
}) {
  const textStyle = compactSplit
    ? isBackground
      ? styles.bgWordFuriganaTextCompact
      : styles.wordFuriganaTextCompact
    : isBackground
      ? styles.bgWordFuriganaText
      : isTablet
        ? styles.wordFuriganaTextTablet
        : styles.wordFuriganaText;

  if (isNativeSweepTextAvailable) {
    if (!usePrewarmedNative && !isLineActive && !showFadeOverlay) {
      return (
        <View style={styles.kanaWordWrap}>
          <Text
            style={[
              textStyle,
              { color: `rgba(255, 255, 255, ${inactiveAlpha.toFixed(2)})` },
            ]}
            ellipsizeMode="clip"
          >
            {text}
          </Text>
        </View>
      );
    }
    const m = getKanaSweepMetrics(isBackground, isTablet, compactSplit);
    return (
      <LyricWaveSweepText
        text={text}
        textStyle={textStyle}
        wrapStyle={styles.kanaWordWrap}
        fontSize={m.fontSize}
        lineHeight={m.lineHeight}
        fontWeight={m.fontWeight}
        letterSpacing={m.letterSpacing}
        baseAlpha={isLineActive ? LYRIC_ACTIVE_UNLIT_OPACITY : inactiveAlpha}
        featherRatio={LYRIC_SWEEP_FEATHER_RATIO}
        startMs={startMs}
        endMs={endMs}
        anchorPosMs={nativeClockPosMs}
        anchorWallMs={nativeClockWallMs}
        isPlaying={nativeIsPlaying}
        isLineActive={isLineActive}
        fadeOutMs={LINE_FADE_OUT_MS}
        syncNonce={nativeSyncNonce}
      />
    );
  }

  return (
    <SinglePassSweepText
      text={text}
      textStyle={textStyle}
      wrapStyle={styles.kanaWordWrap}
      progressOverride={progressOverride}
      startMs={startMs}
      endMs={endMs}
      effectivePosMs={effectivePosMs}
      isLineActive={isLineActive}
      showFadeOverlay={showFadeOverlay}
      fadeOutP={fadeOutP}
      inactiveAlpha={inactiveAlpha}
      sliceBounds={lightweightMode ? SLICE_BOUNDS_LITE : SLICE_BOUNDS_KANA}
    />
  );
});

/**
 * Katakana slot using Fabric-safe Kotlin `LyricWaveKanaReveal` on Android (standard mode),
 * instant snap View in lightweight mode, and Reanimated fallback on Web/iOS.
 */
function AnimatedKanaSlot({
  visible,
  revealActive,
  kanaProgress,
  targetHeight,
  lightweightMode,
  children,
}: {
  visible: boolean;
  revealActive: boolean;
  kanaProgress: SharedValue<number>;
  targetHeight: number;
  lightweightMode?: boolean;
  children: React.ReactNode;
}) {
  if (!visible) return null;
  return (
    <View style={{ height: targetHeight, overflow: 'hidden' }}>
      <LyricWaveKanaReveal
        revealActive={revealActive}
        animated={!lightweightMode}
        slideOffsetDp={Math.max(4, Math.round(targetHeight * 0.38))}
        durationMs={KANA_TOGGLE_MS}
        kanaProgress={kanaProgress}
      >
        {children}
      </LyricWaveKanaReveal>
    </View>
  );
}

/**
 * Child overlay mounted ONLY on plain line-sync rows that are currently fading out,
 * so word-sync rows and idle rows register ZERO unnecessary `useAnimatedStyle` hooks.
 */
const PlainFadeOverlay = React.memo(function PlainFadeOverlay({
  text,
  textStyle,
  isDuetRight,
  isActive,
  fadeOutP,
}: {
  text: string;
  textStyle: any;
  isDuetRight: boolean;
  isActive: boolean;
  fadeOutP: SharedValue<number>;
}) {
  const plainFadeOverlayStyle = useAnimatedStyle(
    () => ({
      opacity: isActive ? 0 : fadeOutP.value,
    }),
    [isActive]
  );

  return (
    <Reanimated.Text
      pointerEvents="none"
      style={[
        textStyle,
        isDuetRight && styles.textRight,
        styles.fadeOutOverlayText,
        plainFadeOverlayStyle,
      ]}
    >
      {text}
    </Reanimated.Text>
  );
});

/**
 * Memoized Lyric Row: inactive rows ONLY re-render when `isActive`, `bottomFade`,
 * `furigana`, `seekNonce`, `isTablet`, or `lightweightMode` changes, keeping JS idle at 120Hz!
 */
const LyricRow = React.memo(function LyricRow({
  line,
  index,
  isActive,
  isPast,
  usePrewarmedNative,
  effectivePosMs,
  nativeClockPosMs,
  nativeClockWallMs,
  nativeIsPlaying,
  nativeSyncNonce,
  isWordSync,
  showExtraText,
  furigana,
  wordGroupFurigana,
  kanaProgress,
  keepKanaMounted,
  revealActive,
  seekNonce,
  isTablet,
  compactSplit,
  lightweightMode,
  onPress,
  onMeasureLayout,
}: {
  line: LyricsLine;
  index: number;
  isActive: boolean;
  isPast: boolean;
  usePrewarmedNative: boolean;
  effectivePosMs: number;
  nativeClockPosMs: number;
  nativeClockWallMs: number;
  nativeIsPlaying: boolean;
  nativeSyncNonce: number;
  isWordSync: boolean;
  showExtraText: boolean;
  furigana?: string;
  wordGroupFurigana?: Array<string | undefined>;
  kanaProgress: SharedValue<number>;
  keepKanaMounted: boolean;
  revealActive: boolean;
  seekNonce: number;
  isTablet?: boolean;
  compactSplit?: boolean;
  lightweightMode: boolean;
  onPress: (line: LyricsLine) => void;
  onMeasureLayout: (index: number, y: number, height: number) => void;
}) {
  const isDuetRight = line.agent === 'v2';
  const inactiveAlpha = isPast ? LYRIC_PAST_OPACITY : LYRIC_FUTURE_OPACITY;
  const nativeOwnsFade = isNativeSweepTextAvailable && isWordSync;

  // On Android native Kotlin word-sync, LyricWaveSweepTextView runs its own 45ms ValueAnimator
  // fade-out — skip redundant Reanimated fadeOutP / setIsFadingOut(true) JS commits completely!
  const prevActiveRef = useRef(isActive);
  const prevSeekRef = useRef(seekNonce);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const fadeOutP = useSharedValue(isActive ? 1 : 0);

  const finishFadeOut = useCallback(() => {
    setIsFadingOut(false);
  }, []);

  useLayoutEffect(() => {
    if (nativeOwnsFade) {
      prevSeekRef.current = seekNonce;
      prevActiveRef.current = isActive;
      return;
    }
    if (prevSeekRef.current !== seekNonce) {
      prevSeekRef.current = seekNonce;
      cancelAnimation(fadeOutP);
      fadeOutP.value = isActive ? 1 : 0;
      setIsFadingOut(false);
      prevActiveRef.current = isActive;
      return;
    }

    if (isActive) {
      cancelAnimation(fadeOutP);
      fadeOutP.value = 1;
      setIsFadingOut(false);
    } else if (prevActiveRef.current && !isActive) {
      setIsFadingOut(true);
      cancelAnimation(fadeOutP);
      fadeOutP.value = withTiming(
        0,
        {
          duration: LINE_FADE_OUT_MS,
          easing: ReanimatedEasing.out(ReanimatedEasing.quad),
        },
        (finished) => {
          'worklet';
          if (finished) {
            runOnJS(finishFadeOut)();
          }
        }
      );
    }
    prevActiveRef.current = isActive;
  }, [nativeOwnsFade, isActive, seekNonce, fadeOutP, finishFadeOut]);

  const seekChangedThisRender = prevSeekRef.current !== seekNonce;
  const isTransitioningOff = !nativeOwnsFade && !seekChangedThisRender && prevActiveRef.current && !isActive;
  const showFadeOverlay = nativeOwnsFade ? false : isActive || isTransitioningOff || isFadingOut;

  const hasLineKana = Boolean(
    (wordGroupFurigana && wordGroupFurigana.some((item) => Boolean(item))) || furigana
  );
  const kanaModeOn = keepKanaMounted && hasLineKana;
  const widePad = compactSplit ? (line.isBackground ? 5 : 9) : line.isBackground ? 10 : isTablet ? 21 : 22;
  const compactPad = compactSplit ? (line.isBackground ? 3 : 6) : line.isBackground ? 6 : isTablet ? 12 : 13;
  const staticPaddingVertical = kanaModeOn ? compactPad : widePad;

  const staticWordGap = {
    marginBottom: keepKanaMounted ? (compactSplit ? 2 : 5) : 0,
    marginRight: compactSplit ? 5 : isTablet ? 9 : 10,
  };

  const wordGroups = useMemo(
    () =>
      isWordSync && line.words && line.words.length > 0
        ? groupWordsIntoUnbreakableTokens(line.words)
        : null,
    [isWordSync, line.words]
  );

  const plainTextStyle = compactSplit
    ? line.isBackground
      ? kanaModeOn
        ? styles.bgLineTextKanaCompact
        : styles.bgLineTextCompact
      : kanaModeOn
        ? styles.lineTextKanaCompact
        : styles.lineTextCompact
    : line.isBackground
      ? kanaModeOn
        ? isTablet
          ? styles.bgLineTextKanaTablet
          : styles.bgLineTextKana
        : isTablet
          ? styles.bgLineTextTablet
          : styles.bgLineText
      : kanaModeOn
        ? isTablet
          ? styles.lineTextKanaTablet
          : styles.lineTextKana
        : isTablet
          ? styles.lineTextTablet
          : styles.lineText;

  const hasWordGroupFurigana = Boolean(
    keepKanaMounted &&
      wordGroups &&
      wordGroupFurigana &&
      wordGroupFurigana.some((item) => Boolean(item))
  );
  const kanaSlotH = compactSplit ? (line.isBackground ? 13 : 15) : line.isBackground ? 20 : isTablet ? 25 : 27;
  const handleLayout = (e: any) =>
    onMeasureLayout(index, e.nativeEvent.layout.y, e.nativeEvent.layout.height);

  const rowBody = (
      <Pressable
        onPress={() => onPress(line)}
        style={({ pressed }) => [
          styles.lyricLineInner,
          isTablet && styles.lyricLineInnerTablet,
          line.isBackground && styles.bgLineIndent,
          isDuetRight && styles.duetRightAlign,
          pressed && { opacity: 0.72 },
        ]}
      >
        <View style={styles.lineTextWrap}>
          {wordGroups ? (
            <View
              style={[
                styles.wordFlowRow,
                isDuetRight && { justifyContent: 'flex-end' },
              ]}
            >
              {wordGroups.map((group, gIdx) => {
                const isLastGroup = gIdx === wordGroups.length - 1;
                const lastWord = group[group.length - 1];
                const groupHasTrailingSpace = !isLastGroup && Boolean(lastWord?.trailingSpace);
                const groupKana = hasWordGroupFurigana
                  ? wordGroupFurigana?.[gIdx]
                  : undefined;
                const groupStartMs = group[0]?.startMs ?? line.startMs;
                const groupEndMs = lastWord?.endMs ?? line.endMs;
                const groupPosMs = !isActive
                  ? 0
                  : effectivePosMs <= groupStartMs
                    ? 0
                    : effectivePosMs >= groupEndMs - 18
                      ? groupEndMs
                      : effectivePosMs;
                const groupProgress = computeGroupWordProgress(
                  group,
                  effectivePosMs,
                  isActive
                );
                const groupInner = (
                  <>
                    <View style={styles.wordGroupNoWrap}>
                      {group.map((w, wIdx) => {
                        const isLastInGroup = wIdx === group.length - 1;
                        const needsSpace =
                          !hasWordGroupFurigana &&
                          isLastInGroup &&
                          !isLastGroup &&
                          Boolean(w.trailingSpace);
                        // Clamp position for finished/unstarted words so ONLY the currently
                        // sung word re-renders at 120Hz via React.memo!
                        const wordPosMs = !isActive
                          ? 0
                          : effectivePosMs <= w.startMs
                            ? 0
                            : effectivePosMs >= w.endMs - 18
                              ? w.endMs
                              : effectivePosMs;
                        return (
                          <SweepingSyllable
                            key={`${line.id}-g-${gIdx}-w-${wIdx}`}
                            word={w}
                            effectivePosMs={wordPosMs}
                            isLineActive={isActive}
                            showFadeOverlay={showFadeOverlay}
                            usePrewarmedNative={usePrewarmedNative}
                            fadeOutP={fadeOutP}
                            inactiveAlpha={inactiveAlpha}
                            isBackground={line.isBackground}
                            isTablet={isTablet}
                            compactSplit={compactSplit}
                            kanaModeOn={kanaModeOn}
                            lightweightMode={lightweightMode}
                            appendSpace={needsSpace}
                            nativeClockPosMs={nativeClockPosMs}
                            nativeClockWallMs={nativeClockWallMs}
                            nativeIsPlaying={nativeIsPlaying}
                            nativeSyncNonce={nativeSyncNonce}
                          />
                        );
                      })}
                    </View>
                    {groupKana ? (
                      <AnimatedKanaSlot
                        visible={keepKanaMounted}
                        revealActive={revealActive}
                        kanaProgress={kanaProgress}
                        targetHeight={kanaSlotH}
                        lightweightMode={lightweightMode}
                      >
                        <SweepingKatakana
                          text={groupKana}
                          progressOverride={groupProgress}
                          startMs={groupStartMs}
                          endMs={groupEndMs}
                          effectivePosMs={groupPosMs}
                          isLineActive={isActive}
                          showFadeOverlay={showFadeOverlay}
                          usePrewarmedNative={usePrewarmedNative}
                          fadeOutP={fadeOutP}
                          inactiveAlpha={inactiveAlpha}
                          isBackground={line.isBackground}
                          isTablet={isTablet}
                          compactSplit={compactSplit}
                          lightweightMode={lightweightMode}
                          nativeClockPosMs={nativeClockPosMs}
                          nativeClockWallMs={nativeClockWallMs}
                          nativeIsPlaying={nativeIsPlaying}
                          nativeSyncNonce={nativeSyncNonce}
                        />
                      </AnimatedKanaSlot>
                    ) : null}
                  </>
                );
                return (
                  <View
                    key={`${line.id}-g-${gIdx}`}
                    style={[
                      styles.wordColumnLeft,
                      hasWordGroupFurigana && groupHasTrailingSpace && staticWordGap,
                    ]}
                  >
                    {groupInner}
                  </View>
                );
              })}
            </View>
          ) : (
            <Text
              style={[
                plainTextStyle,
                isDuetRight && styles.textRight,
                {
                  color: isActive
                    ? '#FFFFFF'
                    : `rgba(255, 255, 255, ${inactiveAlpha.toFixed(2)})`,
                },
              ]}
            >
              {line.text}
            </Text>
          )}

          {/* Flash-free 45ms white fade-out overlay ONLY for plain line-sync */}
          {!wordGroups && showFadeOverlay ? (
            <PlainFadeOverlay
              text={line.text}
              textStyle={plainTextStyle}
              isDuetRight={isDuetRight}
              isActive={isActive}
              fadeOutP={fadeOutP}
            />
          ) : null}
        </View>

        {/* Fallback single-line katakana ONLY for line-sync / non-word lines */}
        {!hasWordGroupFurigana && keepKanaMounted && furigana ? (
          <AnimatedKanaSlot
            visible={keepKanaMounted}
            revealActive={revealActive}
            kanaProgress={kanaProgress}
            targetHeight={line.isBackground ? 20 : isTablet ? 25 : 27}
            lightweightMode={lightweightMode}
          >
            <Text
              style={[
                line.isBackground
                  ? styles.bgFuriganaText
                  : isTablet
                    ? styles.furiganaTextTablet
                    : styles.furiganaText,
                isDuetRight && styles.textRight,
                { opacity: isActive ? 1 : inactiveAlpha },
              ]}
            >
              {furigana}
            </Text>
          </AnimatedKanaSlot>
        ) : null}

        {showExtraText && !furigana && !hasWordGroupFurigana && line.transliteration ? (
          <Text
            style={[
              styles.transliterationText,
              isDuetRight && styles.textRight,
              { opacity: isActive ? 0.88 : UNIFORM_INACTIVE_LYRIC_ALPHA },
            ]}
          >
            {line.transliteration}
          </Text>
        ) : null}

        {showExtraText && line.translation ? (
          <Text
            style={[
              styles.translationText,
              isDuetRight && styles.textRight,
              { opacity: isActive ? 0.82 : UNIFORM_INACTIVE_LYRIC_ALPHA },
            ]}
          >
            {line.translation}
          </Text>
        ) : null}
      </Pressable>
  );

  // Constant calm spacing — zero row-height or word-gap jumping on katakana toggle!
  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.lyricLineOuter,
        { paddingVertical: hasLineKana ? compactPad : staticPaddingVertical },
      ]}
    >
      {rowBody}
    </View>
  );
});

export const SyncedLyricsView = React.memo(function SyncedLyricsView({
  lyricsState,
  currentTrackId,
  positionRef,
  seekNonce = 0,
  isPlaying,
  isSheetOpen = true,
  sheetProgress,
  isActiveView = true,
  showFurigana = true,
  isTablet = false,
  compactSplit = false,
  hideEndFooter,
  centerActiveLine = false,
  lightweightMode = false,
  language = 'ja',
  targetRefreshRateHz = 60,
  lyricsOffsetMs = 0,
  lyricsStatusNotice = null,
  toolsOpen: controlledToolsOpen,
  onSetToolsOpen,
  onSeekToMs,
  onRefreshLyrics,
  onRefetchAlternative,
  onAdjustOffsetMs,
  onResetOffsetMs,
  onImportCustomLyrics,
  onRevertCustomLyrics,
  onClearStatusNotice,
}: SyncedLyricsViewProps) {
  const s = getStrings(language);
  const effectiveShowFurigana = showFurigana && language === 'ja';
  const [internalToolsOpen, setInternalToolsOpen] = useState(false);
  const isControlledTools = typeof onSetToolsOpen === 'function';
  const toolsOpen = isControlledTools ? Boolean(controlledToolsOpen) : internalToolsOpen;
  const setToolsOpen = useCallback(
    (next: boolean) => {
      if (onSetToolsOpen) {
        onSetToolsOpen(next);
      } else {
        setInternalToolsOpen(next);
      }
    },
    [onSetToolsOpen]
  );
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteDraft, setPasteDraft] = useState('');
  const [isRefetchingAlt, setIsRefetchingAlt] = useState(false);
  const targetRefreshRef = useRef(targetRefreshRateHz);
  targetRefreshRef.current = targetRefreshRateHz;

  // Pure GPU slide/fade reveal + synchronous active-line scroll anchor compensation on toggle
  const kanaProgress = useSharedValue(effectiveShowFurigana ? 1 : 0);
  const [renderedKana, setRenderedKana] = useState(effectiveShowFurigana);
  const didMountKanaRef = useRef(false);
  const kanaCollapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kanaToggleAnchorRef = useRef<{
    index: number;
    pinnedScreenY: number;
    prevY: number;
    expiresAt: number;
  } | null>(null);
  const keepKanaMounted = renderedKana && language === 'ja';
  const footerYRef = useRef<number | null>(null);
  const footerHeightRef = useRef(0);
  const shouldHideEndFooter = hideEndFooter ?? Boolean(isTablet);
  const isAfterFinalLineRef = useRef(false);

  const animatedScrollRef = useAnimatedRef<Reanimated.ScrollView>();
  const uiScrollY = useSharedValue(0);
  const uiScrollAnimActive = useSharedValue(false);
  useDerivedValue(() => {
    'worklet';
    if (uiScrollAnimActive.value) {
      scrollTo(animatedScrollRef, 0, uiScrollY.value, false);
    }
  });
  const interludeProgressSV = useSharedValue(0);
  const lineLayoutMapRef = useRef<Record<number, { y: number; height: number }>>({});
  const prevCacheKeyRef = useRef<string | undefined>(undefined);
  const currentScrollYRef = useRef(0);
  const userDraggingRef = useRef(false);
  const userScrollingUntilRef = useRef(0);
  const manualResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScrolledKeyRef = useRef('');
  const [layoutReadyTick, setLayoutReadyTick] = useState(0);
  const pendingScrollIndexRef = useRef<number | null>(null);
  const pendingRealignRef = useRef(false);
  const anchorIndexRef = useRef(-1);

  const scheduleManualScrollResume = useCallback(() => {
    userScrollingUntilRef.current = Date.now() + USER_SCROLL_PAUSE_MS;
    if (manualResumeTimerRef.current) {
      clearTimeout(manualResumeTimerRef.current);
    }
    manualResumeTimerRef.current = setTimeout(() => {
      manualResumeTimerRef.current = null;
      userDraggingRef.current = false;
      userScrollingUntilRef.current = 0;
      lastScrolledKeyRef.current = '';
      setLayoutReadyTick((t) => t + 1);
    }, USER_SCROLL_PAUSE_MS);
  }, []);

  const captureKanaToggleAnchor = useCallback(() => {
    const idx = anchorIndexRef.current;
    if (idx < 0 || isAfterFinalLineRef.current) {
      kanaToggleAnchorRef.current = null;
      return;
    }
    const curLayout = lineLayoutMapRef.current[idx];
    if (!curLayout) {
      kanaToggleAnchorRef.current = null;
      return;
    }
    const liveY = uiScrollAnimActive.value ? uiScrollY.value : currentScrollYRef.current;
    kanaToggleAnchorRef.current = {
      index: idx,
      pinnedScreenY: curLayout.y - liveY,
      prevY: curLayout.y,
      expiresAt: Date.now() + 650,
    };
  }, [uiScrollAnimActive, uiScrollY]);

  useEffect(() => {
    if (!didMountKanaRef.current) {
      didMountKanaRef.current = true;
      kanaProgress.value = effectiveShowFurigana ? 1 : 0;
      setRenderedKana(effectiveShowFurigana);
      return;
    }
    if (kanaCollapseTimerRef.current) {
      clearTimeout(kanaCollapseTimerRef.current);
      kanaCollapseTimerRef.current = null;
    }
    cancelAnimation(kanaProgress);

    if (effectiveShowFurigana) {
      // Capture highlighted line's exact screen Y BEFORE expanding rows in one atomic commit
      captureKanaToggleAnchor();
      setRenderedKana(true);
      if (lightweightMode) {
        kanaProgress.value = 1;
      } else {
        kanaProgress.value = 0;
        kanaProgress.value = withTiming(1, {
          duration: KANA_TOGGLE_MS,
          easing: KANA_TOGGLE_EASING,
        });
      }
      return;
    }

    if (lightweightMode) {
      captureKanaToggleAnchor();
      kanaProgress.value = 0;
      setRenderedKana(false);
      return;
    }

    // Smoothly fade/tuck katakana out in place first (0px active-line jump),
    // then collapse height atomically with synchronous scroll compensation!
    kanaProgress.value = withTiming(0, {
      duration: 140,
      easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
    });
    kanaCollapseTimerRef.current = setTimeout(() => {
      kanaCollapseTimerRef.current = null;
      captureKanaToggleAnchor();
      setRenderedKana(false);
    }, 145);
  }, [effectiveShowFurigana, lightweightMode, kanaProgress, captureKanaToggleAnchor]);

  useEffect(() => {
    return () => {
      if (kanaCollapseTimerRef.current) {
        clearTimeout(kanaCollapseTimerRef.current);
      }
    };
  }, []);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const prevActiveIndicesRef = useRef<Set<number>>(new Set());
  const prevActiveIndicesKeyRef = useRef('');

  // High-refresh local monotonic display clock:
  // On Android with native Kotlin Choreographer sweep (`isNativeSweepTextAvailable`),
  // parent React state ONLY updates when the active line set, interlude visibility,
  // or end-footer changes (dropping parent re-renders from 120/s to ~0.5/s!).
  const [livePosMs, setLivePosMs] = useState(() => positionRef.current);
  const [nativeClockSync, setNativeClockSync] = useState(() => ({
    posMs: positionRef.current,
    wallMs: Date.now(),
    nonce: 0,
  }));
  const livePosRef = useRef(positionRef.current);
  const lastAnchorRef = useRef({ posMs: positionRef.current, wallMs: Date.now() });
  const isWordSyncRef = useRef(lyricsState.data?.syncType === 'word');
  const interludeActiveRef = useRef(false);
  const linesRef = useRef<LyricsLine[]>(lyricsState.data?.lines ?? []);
  const overlapMetaRef = useRef<ReturnType<typeof buildOverlapGroups>>({
    effectiveEndMs: [],
    litUntilMs: [],
    groupIndexOf: [],
    groups: [],
  });
  const lyricsOffsetMsRef = useRef(lyricsOffsetMs);
  const lastEmittedBoundaryRef = useRef('');
  isWordSyncRef.current = lyricsState.data?.syncType === 'word';
  linesRef.current = lyricsState.data?.lines ?? [];
  lyricsOffsetMsRef.current = lyricsOffsetMs;

  const bumpNativeClock = useCallback((posMs: number, wallMs = Date.now()) => {
    setNativeClockSync((prev) => ({
      posMs: Math.max(0, posMs + lyricsOffsetMsRef.current),
      wallMs,
      nonce: prev.nonce + 1,
    }));
  }, []);

  // Immediately sync lyrics & 3-dot state whenever user scrubs seekbar (even while PAUSED!)
  const prevSeekNonceRef = useRef(seekNonce);
  useEffect(() => {
    if (prevSeekNonceRef.current === seekNonce) return;
    prevSeekNonceRef.current = seekNonce;
    const pos = positionRef.current;
    const now = Date.now();
    lastAnchorRef.current = { posMs: pos, wallMs: now };
    livePosRef.current = pos;
    lastEmittedBoundaryRef.current = '';
    setLivePosMs(pos);
    bumpNativeClock(pos, now);
    if (manualResumeTimerRef.current) {
      clearTimeout(manualResumeTimerRef.current);
      manualResumeTimerRef.current = null;
    }
    userDraggingRef.current = false;
    userScrollingUntilRef.current = 0;
    lastScrolledKeyRef.current = '';
  }, [seekNonce, positionRef, bumpNativeClock]);

  const isStaleTrackLyrics = Boolean(
    currentTrackId &&
      lyricsState.trackId !== undefined &&
      lyricsState.trackId !== currentTrackId
  );
  const lyricsFadeOpacity = useSharedValue(lyricsState.data && !isStaleTrackLyrics ? 1 : 0);
  const prevFadeCacheKeyRef = useRef<string | undefined>(
    lyricsState.data && !isStaleTrackLyrics ? lyricsState.data.cacheKey : undefined
  );
  const prevIsPlayingRef = useRef(isPlaying);

  useEffect(() => {
    const validKey =
      !isStaleTrackLyrics && lyricsState.data ? lyricsState.data.cacheKey : undefined;
    if (!validKey) {
      prevFadeCacheKeyRef.current = undefined;
      cancelAnimation(lyricsFadeOpacity);
      lyricsFadeOpacity.value = 0;
      return;
    }
    if (prevFadeCacheKeyRef.current !== validKey) {
      prevFadeCacheKeyRef.current = validKey;
      cancelAnimation(lyricsFadeOpacity);
      lyricsFadeOpacity.value = 0;
      lyricsFadeOpacity.value = withTiming(1, {
        duration: lightweightMode ? 140 : 280,
        easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
      });
    }
  }, [lyricsState.data, isStaleTrackLyrics, lightweightMode, lyricsFadeOpacity]);

  const lyricsFadeAnimStyle = useAnimatedStyle(() => ({
    opacity: lyricsFadeOpacity.value,
  }));

  useEffect(() => {
    const wasPlaying = prevIsPlayingRef.current;
    prevIsPlayingRef.current = isPlaying;
    const rawPos = positionRef.current;
    const initWall = Date.now();

    if (wasPlaying && !isPlaying) {
      // Freeze cleanly at the exact interpolated display position on pause (no rewind to stale ExoPlayer tick!)
      const isGenuineJump = Math.abs(rawPos - livePosRef.current) > 900;
      const frozenPos = isGenuineJump ? rawPos : livePosRef.current;
      positionRef.current = frozenPos;
      lastAnchorRef.current = { posMs: frozenPos, wallMs: initWall };
      livePosRef.current = frozenPos;
      setLivePosMs(frozenPos);
      bumpNativeClock(frozenPos, initWall);
      return;
    }

    if (!wasPlaying && isPlaying) {
      // Resume smoothly from the frozen position unless a real seek (>900ms) moved playback away
      const isSmallBackwardDrift = rawPos < livePosRef.current && livePosRef.current - rawPos < 900;
      const resumePos =
        isSmallBackwardDrift || Math.abs(rawPos - livePosRef.current) <= 400
          ? livePosRef.current
          : rawPos;
      lastAnchorRef.current = { posMs: resumePos, wallMs: initWall };
      livePosRef.current = resumePos;
      setLivePosMs(resumePos);
      bumpNativeClock(resumePos, initWall);
    } else if (!isPlaying) {
      // While already paused, sync strictly on mount/view activation without rewinding minor drift
      const isSmallBackwardDrift = rawPos < livePosRef.current && livePosRef.current - rawPos < 900;
      const syncPos =
        isSmallBackwardDrift || Math.abs(rawPos - livePosRef.current) <= 400
          ? livePosRef.current
          : rawPos;
      lastAnchorRef.current = { posMs: syncPos, wallMs: initWall };
      livePosRef.current = syncPos;
      setLivePosMs(syncPos);
      bumpNativeClock(syncPos, initWall);
      return;
    } else {
      lastAnchorRef.current = { posMs: rawPos, wallMs: initWall };
      livePosRef.current = rawPos;
      setLivePosMs(rawPos);
      bumpNativeClock(rawPos, initWall);
    }

    // Pause clock completely while sheet is closed or paused
    if (!isPlaying || (!isActiveView && !isSheetOpen)) return;

    // When sheet is open on Artwork tab (isActiveView=false), keep SyncedLyricsView silently
    // parked at the current line boundary every 500ms so switching Artwork -> Lyrics causes
    // ZERO native view mount spikes or big scroll jumps during the 220ms shrink animation!
    if (!isActiveView && isSheetOpen) {
      const syncParkedBoundary = () => {
        const raw = positionRef.current;
        const curLines = linesRef.current;
        const eff = Math.max(0, raw + lyricsOffsetMsRef.current);
        const inter = computeInterludeState({
          lines: curLines,
          overlapMeta: overlapMetaRef.current,
          effectivePosMs: eff,
          leadMs: LINE_LEAD_MS,
          gapThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
        });
        if (inter) {
          interludeProgressSV.value = inter.progress;
        }
        const { indices, isAfterFinalLine: afterEnd } = computeActiveLineIndices({
          lines: curLines,
          overlapMeta: overlapMetaRef.current,
          effectivePosMs: eff,
          interludeActive: inter !== null,
          leadMs: LINE_LEAD_MS,
          holdMs: LINE_END_HOLD_MS,
          interludeThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
        });
        const sig = `${indices.join(',')}|${afterEnd ? 1 : 0}|${inter ? `i${inter.beforeIndex}` : 'n'}`;
        if (sig !== lastEmittedBoundaryRef.current) {
          lastEmittedBoundaryRef.current = sig;
          livePosRef.current = raw;
          setLivePosMs(raw);
          bumpNativeClock(raw, Date.now());
        }
      };
      syncParkedBoundary();
      const parkTimer = setInterval(syncParkedBoundary, 500);
      return () => clearInterval(parkTimer);
    }

    let rafId = 0;
    let lastCommitWallMs = 0;
    const tick = () => {
      if (sheetProgress && sheetProgress.value < 0.985) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const now = Date.now();
      const raw = positionRef.current;

      let nextPos = livePosRef.current;
      let jumpedLarge = false;
      if (raw !== lastAnchorRef.current.posMs) {
        const prev = livePosRef.current;
        const deltaDrift = Math.abs(raw - prev);
        jumpedLarge = deltaDrift > 280;
        lastAnchorRef.current = { posMs: raw, wallMs: now };
        const isSmallBackwardDrift = raw < prev && prev - raw <= 260;
        nextPos = isSmallBackwardDrift ? prev : raw;
        if (isNativeSweepTextAvailable && jumpedLarge) {
          bumpNativeClock(nextPos, now);
        }
      } else {
        const extrapolated =
          lastAnchorRef.current.posMs + Math.min(220, now - lastAnchorRef.current.wallMs);
        nextPos = Math.max(livePosRef.current, extrapolated);
      }

      if (nextPos !== livePosRef.current) {
        livePosRef.current = nextPos;
        const curLines = linesRef.current;
        const eff = Math.max(0, nextPos + lyricsOffsetMsRef.current);
        // Single source of truth for interlude state (ZERO 85ms dead-zone mismatch!)
        const inter = computeInterludeState({
          lines: curLines,
          overlapMeta: overlapMetaRef.current,
          effectivePosMs: eff,
          leadMs: LINE_LEAD_MS,
          gapThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
        });
        if (inter) {
          interludeProgressSV.value = inter.progress;
        }
        if (isNativeSweepTextAvailable && isWordSyncRef.current) {
          const { indices, isAfterFinalLine: afterEnd } = computeActiveLineIndices({
            lines: curLines,
            overlapMeta: overlapMetaRef.current,
            effectivePosMs: eff,
            interludeActive: inter !== null,
            leadMs: LINE_LEAD_MS,
            holdMs: LINE_END_HOLD_MS,
            interludeThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
          });
          const sig = `${indices.join(',')}|${afterEnd ? 1 : 0}|${inter ? `i${inter.beforeIndex}` : 'n'}`;
          if (sig !== lastEmittedBoundaryRef.current || jumpedLarge) {
            lastEmittedBoundaryRef.current = sig;
            lastCommitWallMs = now;
            setLivePosMs(nextPos);
            bumpNativeClock(nextPos, now);
          }
        } else if (inter !== null) {
          // Even in JS fallback mode, update 3-dots exclusively on UI-thread SharedValue!
          const sig = `||i${inter.beforeIndex}`;
          if (sig !== lastEmittedBoundaryRef.current || jumpedLarge) {
            lastEmittedBoundaryRef.current = sig;
            lastCommitWallMs = now;
            setLivePosMs(nextPos);
          }
        } else {
          const sweepFrameMs = Math.max(6.5, 1000 / Math.max(30, targetRefreshRef.current));
          const minCommitMs = isWordSyncRef.current ? sweepFrameMs : 60;
          if (now - lastCommitWallMs >= minCommitMs) {
            lastCommitWallMs = now;
            setLivePosMs(nextPos);
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isActiveView, isSheetOpen, positionRef, sheetProgress, bumpNativeClock, interludeProgressSV]);

  useEffect(() => {
    bumpNativeClock(livePosRef.current, Date.now());
  }, [lyricsOffsetMs, bumpNativeClock]);

  const effectivePosMs = Math.max(0, livePosMs + lyricsOffsetMs);
  const lyricsData = isStaleTrackLyrics ? null : lyricsState.data;
  if (prevCacheKeyRef.current !== lyricsData?.cacheKey) {
    prevCacheKeyRef.current = lyricsData?.cacheKey;
    lineLayoutMapRef.current = {};
    footerYRef.current = null;
    lastScrolledKeyRef.current = '';
    pendingScrollIndexRef.current = null;
    kanaToggleAnchorRef.current = null;
    lastEmittedBoundaryRef.current = '';
    currentScrollYRef.current = 0;
    userDraggingRef.current = false;
    userScrollingUntilRef.current = 0;
    prevActiveIndicesKeyRef.current = '';
    prevActiveIndicesRef.current = new Set();
  }
  const lines = lyricsData?.lines ?? [];
  const isWordSync = lyricsData?.syncType === 'word';
  const isSynced = lyricsData?.syncType === 'word' || lyricsData?.syncType === 'line';

  // Precompute katakana furigana (both per-line and per-word-group) ONCE per song load!
  // Keep computed data available while collapsing (`keepKanaMounted`) so scale-out animates smoothly.
  const furiganaList = useMemo(() => {
    if (!keepKanaMounted || lines.length === 0) return [];
    return getCachedFuriganaForLyrics(lyricsData?.cacheKey, lines);
  }, [keepKanaMounted, lyricsData?.cacheKey, lines]);

  const wordGroupFuriganaList = useMemo(() => {
    if (!keepKanaMounted || !isWordSync || lines.length === 0) return [];
    return getCachedWordGroupFuriganaForLyrics(lyricsData?.cacheKey, lines);
  }, [keepKanaMounted, isWordSync, lyricsData?.cacheKey, lines]);

  const lastStartedIndex = useMemo(() => {
    if (!isSynced || lines.length === 0) return -1;
    let found = -1;
    for (let i = 0; i < lines.length; i++) {
      if (effectivePosMs >= lines[i].startMs - LINE_LEAD_MS) {
        found = i;
      } else {
        break;
      }
    }
    return found;
  }, [isSynced, lines, effectivePosMs]);

  // Precompute connected overlapping vocal groups once per song:
  // Also extend each line's effective end time to cover its final word's endMs so
  // the last syllable/character NEVER dims before finishing its highlight sweep!
  const overlapMeta = useMemo(() => buildOverlapGroups(lines), [lines]);
  overlapMetaRef.current = overlapMeta;

  // Shared single-source-of-truth interlude state (eliminates 85ms dead-zone mismatch!)
  const interludeInfo = useMemo(() => {
    if (!isSynced || lines.length === 0) return null;
    return computeInterludeState({
      lines,
      overlapMeta,
      effectivePosMs,
      leadMs: LINE_LEAD_MS,
      gapThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
    });
  }, [isSynced, lines, overlapMeta, effectivePosMs]);

  useEffect(() => {
    if (interludeInfo) {
      interludeProgressSV.value = interludeInfo.progress;
    }
  }, [interludeInfo, interludeProgressSV]);

  interludeActiveRef.current = interludeInfo !== null;

  const activeResult = useMemo(() => {
    if (!isSynced || lines.length === 0) {
      return { set: prevActiveIndicesRef.current.size === 0 ? prevActiveIndicesRef.current : new Set<number>(), isAfterFinalLine: false };
    }
    const { indices, isAfterFinalLine } = computeActiveLineIndices({
      lines,
      overlapMeta,
      effectivePosMs,
      interludeActive: interludeInfo !== null,
      leadMs: LINE_LEAD_MS,
      holdMs: LINE_END_HOLD_MS,
      interludeThresholdMs: INTERLUDE_GAP_THRESHOLD_MS,
    });
    const nextKey = indices.join(',');
    if (nextKey === prevActiveIndicesKeyRef.current) {
      return { set: prevActiveIndicesRef.current, isAfterFinalLine };
    }
    const nextSet = new Set<number>(indices);
    prevActiveIndicesKeyRef.current = nextKey;
    prevActiveIndicesRef.current = nextSet;
    return { set: nextSet, isAfterFinalLine };
  }, [isSynced, lines, interludeInfo, overlapMeta, effectivePosMs]);

  const activeIndices = activeResult.set;
  const isAfterFinalLine = activeResult.isAfterFinalLine;
  isAfterFinalLineRef.current = isAfterFinalLine;

  // Anchor index:
  // - Single active line -> Line 1 (just under narrow 18dp top fade).
  // - Overlapping lines -> EARLIEST still-lit line pinned at Line 1 (up to 4 lines;
  //   only advances 1 line at a time if the newest active line would overflow bottom).
  const anchorIndex = useMemo(() => {
    if (!isSynced || lines.length === 0) return -1;
    if (interludeInfo !== null) {
      return interludeInfo.beforeIndex;
    }
    if (activeIndices.size > 0) {
      return computeOverlapPinAnchorIndex({
        activeIndices: Array.from(activeIndices),
        lineLayouts: lineLayoutMapRef.current,
        viewportHeight,
        topPadding: LYRICS_TOP_PADDING,
        bottomFade: EDGE_FADE_BOTTOM_DP,
        maxPinLines: MAX_OVERLAP_PIN_LINES,
      });
    }
    return lastStartedIndex;
  }, [isSynced, lines, interludeInfo, activeIndices, lastStartedIndex, viewportHeight]);

  anchorIndexRef.current = anchorIndex;

  const scrollAnchorKey = useMemo(() => {
    if (isAfterFinalLine) return 'end_footer';
    if (anchorIndex < 0) return '';
    return interludeInfo !== null ? `interlude:${anchorIndex}` : `line:${anchorIndex}`;
  }, [isAfterFinalLine, anchorIndex, interludeInfo]);

  const handleMeasureLayout = React.useCallback(
    (index: number, y: number, height: number) => {
      const prevMeasured = lineLayoutMapRef.current[index];
      lineLayoutMapRef.current[index] = { y, height };

      // Synchronous pixel-locked anchor compensation when toggling katakana ON/OFF:
      // immediately shifts ScrollView by exact height delta above the highlighted line!
      const kanaAnchor = kanaToggleAnchorRef.current;
      if (kanaAnchor) {
        if (Date.now() > kanaAnchor.expiresAt) {
          kanaToggleAnchorRef.current = null;
        } else if (index === kanaAnchor.index && Math.abs(y - kanaAnchor.prevY) >= 0.5) {
          const nextScrollY = computeAnchoredScrollYForKanaToggle(y, kanaAnchor.pinnedScreenY);
          kanaToggleAnchorRef.current = null;
          cancelAnimation(uiScrollY);
          uiScrollAnimActive.value = false;
          uiScrollY.value = nextScrollY;
          currentScrollYRef.current = nextScrollY;
          animatedScrollRef.current?.scrollTo?.({ y: nextScrollY, animated: false });
          return;
        }
      }

      const curAnchor = anchorIndexRef.current;
      const hitPending = pendingScrollIndexRef.current === index;
      const hitRealign =
        pendingRealignRef.current &&
        curAnchor >= 0 &&
        (index === curAnchor || index === Math.max(0, curAnchor - 1));
      const hitShift =
        index === curAnchor &&
        prevMeasured !== undefined &&
        Math.abs(y - prevMeasured.y) > 10 &&
        !userDraggingRef.current &&
        Date.now() >= userScrollingUntilRef.current;
      if (hitPending || hitRealign || hitShift) {
        pendingScrollIndexRef.current = null;
        pendingRealignRef.current = false;
        if (hitShift) {
          lastScrolledKeyRef.current = '';
        }
        setLayoutReadyTick((t) => t + 1);
      }
    },
    [animatedScrollRef, uiScrollAnimActive, uiScrollY]
  );

  const handlePressLine = React.useCallback(
    (line: LyricsLine) => {
      if (isSynced) {
        if (manualResumeTimerRef.current) {
          clearTimeout(manualResumeTimerRef.current);
          manualResumeTimerRef.current = null;
        }
        userDraggingRef.current = false;
        userScrollingUntilRef.current = 0;
        lastScrolledKeyRef.current = '';
        const target = Math.max(0, line.startMs);
        const now = Date.now();
        lastAnchorRef.current = { posMs: target, wallMs: now };
        livePosRef.current = target;
        lastEmittedBoundaryRef.current = '';
        setLivePosMs(target);
        bumpNativeClock(target, now);
        onSeekToMs(target);
      }
    },
    [isSynced, onSeekToMs, bumpNativeClock]
  );

  // Re-align lyrics cleanly AFTER rows re-measure when tablet rotates or split mode toggles
  // (katakana toggle uses instant synchronous active-line anchor compensation instead!)
  useEffect(() => {
    if (viewportWidth > 0 || viewportHeight > 0) {
      pendingRealignRef.current = true;
      lastScrolledKeyRef.current = '';
      const timer = setTimeout(() => {
        if (pendingRealignRef.current) {
          pendingRealignRef.current = false;
          setLayoutReadyTick((t) => t + 1);
        }
      }, 90);
      return () => clearTimeout(timer);
    }
  }, [viewportWidth, viewportHeight, centerActiveLine]);

  // Line 1 top-anchor scroll right under narrow 18dp top fade
  const introDotsVisible = Boolean(interludeInfo && interludeInfo.beforeIndex === 0);
  const interludeBeforeIndex = interludeInfo ? interludeInfo.beforeIndex : null;
  const contentPaddingTop = centerActiveLine
    ? Math.max(120, Math.round((viewportHeight || 560) * 0.42))
    : LYRICS_TOP_PADDING;
  const contentPaddingBottom = Math.max(
    viewportHeight > 0 ? Math.round(viewportHeight * 0.85) : 400,
    260
  );

  useEffect(() => {
    if (!isSynced || !scrollAnchorKey) return;
    if (!isAfterFinalLine && anchorIndex < 0) return;
    if (scrollAnchorKey === lastScrolledKeyRef.current) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    if (!animatedScrollRef.current) {
      pendingScrollIndexRef.current = anchorIndex;
      return;
    }

    const targetY = isAfterFinalLine
      ? shouldHideEndFooter
        ? computeEndDismissScrollY(footerYRef.current, footerHeightRef.current)
        : computeEndFooterScrollY(footerYRef.current)
      : computeLyricScrollTargetY({
          anchorIndex,
          lineLayouts: lineLayoutMapRef.current,
          introDotsVisible,
          interludeBeforeIndex,
          contentPaddingTop,
          centerActiveLine,
          viewportHeight,
        });

    if (targetY === null) {
      pendingScrollIndexRef.current = anchorIndex;
      return;
    }

    pendingScrollIndexRef.current = null;
    lastScrolledKeyRef.current = scrollAnchorKey;
    // Song naturally advanced to a new line -> release any katakana toggle anchor pin
    kanaToggleAnchorRef.current = null;

    const currentY = uiScrollAnimActive.value ? uiScrollY.value : currentScrollYRef.current;
    if (Math.abs(targetY - currentY) < 2) {
      return;
    }

    if (isActiveView && !lightweightMode) {
      const startY = uiScrollAnimActive.value ? uiScrollY.value : currentScrollYRef.current;
      cancelAnimation(uiScrollY);
      uiScrollY.value = startY;
      uiScrollAnimActive.value = true;
      currentScrollYRef.current = targetY;
      uiScrollY.value = withTiming(
        targetY,
        { duration: SCROLL_ANIM_DURATION_MS, easing: SCROLL_ANIM_EASING },
        (finished) => {
          'worklet';
          if (finished) {
            scrollTo(animatedScrollRef, 0, targetY, false);
            uiScrollAnimActive.value = false;
          }
        }
      );
    } else {
      cancelAnimation(uiScrollY);
      uiScrollAnimActive.value = false;
      uiScrollY.value = targetY;
      currentScrollYRef.current = targetY;
      animatedScrollRef.current?.scrollTo?.({
        y: targetY,
        animated: isActiveView && lightweightMode,
      });
    }
  }, [
    anchorIndex,
    isAfterFinalLine,
    scrollAnchorKey,
    isSynced,
    isActiveView,
    lightweightMode,
    layoutReadyTick,
    introDotsVisible,
    interludeBeforeIndex,
    contentPaddingTop,
    centerActiveLine,
    viewportHeight,
    shouldHideEndFooter,
    animatedScrollRef,
    uiScrollAnimActive,
    uiScrollY,
  ]);

  useEffect(() => {
    return () => {
      if (manualResumeTimerRef.current) {
        clearTimeout(manualResumeTimerRef.current);
        manualResumeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    cancelAnimation(uiScrollY);
    uiScrollAnimActive.value = false;
    uiScrollY.value = 0;
    animatedScrollRef.current?.scrollTo?.({ y: 0, animated: false });
    const pos = positionRef.current;
    const now = Date.now();
    lastAnchorRef.current = { posMs: pos, wallMs: now };
    livePosRef.current = pos;
    setLivePosMs(pos);
    bumpNativeClock(pos, now);
  }, [lyricsData?.cacheKey, positionRef, bumpNativeClock, animatedScrollRef, uiScrollAnimActive, uiScrollY]);

  const formatOffsetLabel = (ms: number) => {
    const sec = ms / 1000;
    const sign = sec > 0 ? '+' : '';
    return `${sign}${sec.toFixed(1)}s`;
  };

  const handlePickCustomLyricsFile = useCallback(async () => {
    if (!onImportCustomLyrics) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/*', 'application/xml', 'text/xml', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const asset = res.assets[0];
      let text = '';
      if (Platform.OS === 'web') {
        if ((asset as any).file && typeof (asset as any).file.text === 'function') {
          text = await (asset as any).file.text();
        } else {
          const resp = await fetch(asset.uri);
          text = await resp.text();
        }
      } else {
        try {
          const { File } = await import('expo-file-system');
          text = await new File(asset.uri).text();
        } catch {
          const LegacyFS = await import('expo-file-system/legacy');
          text = await LegacyFS.readAsStringAsync(asset.uri);
        }
      }
      const ok = await onImportCustomLyrics(text, asset.name);
      if (ok) {
        setPasteMode(false);
        setPasteDraft('');
      }
    } catch {
      // Ignore user cancellation / unreadable files gracefully
    }
  }, [onImportCustomLyrics]);

  const handleSavePastedLyrics = useCallback(async () => {
    if (!onImportCustomLyrics || !pasteDraft.trim()) return;
    const ok = await onImportCustomLyrics(pasteDraft);
    if (ok) {
      setPasteMode(false);
      setPasteDraft('');
    }
  }, [onImportCustomLyrics, pasteDraft]);

  const handleRefetchAltPress = useCallback(async () => {
    if (!onRefetchAlternative || isRefetchingAlt) return;
    setIsRefetchingAlt(true);
    try {
      await onRefetchAlternative();
    } finally {
      setIsRefetchingAlt(false);
    }
  }, [onRefetchAlternative, isRefetchingAlt]);

  const sourceDisplayName = lyricsData
    ? s.lyricsSourceNames[lyricsData.source] || lyricsData.providerDetail
    : '';

  const toolsButtonNode = (
    <Pressable
      onPress={() => {
        onClearStatusNotice?.();
        setToolsOpen(true);
      }}
      style={({ pressed }) => [
        styles.toolsFab,
        pressed && { opacity: 0.72 },
      ]}
      hitSlop={8}
      accessibilityLabel={s.lyricsToolsA11y}
    >
      <Ionicons name="options-outline" size={16} color="rgba(255,255,255,0.9)" />
      {lyricsOffsetMs !== 0 ? (
        <Text style={styles.toolsFabBadge}>{formatOffsetLabel(lyricsOffsetMs)}</Text>
      ) : null}
    </Pressable>
  );

  return (
    <View style={styles.root}>
      {lyricsState.status === 'loading' || isStaleTrackLyrics ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.stateTitle}>{s.loadingLyrics}</Text>
        </View>
      ) : !lyricsData || lines.length === 0 ? (
        <View style={styles.centerState}>
          <Ionicons
            name="chatbox-ellipses-outline"
            size={54}
            color="rgba(255,255,255,0.45)"
          />
          <Text style={styles.stateTitle}>{s.noLyrics}</Text>
          <View style={styles.emptyActionRow}>
            <Pressable style={styles.retryBtn} onPress={onRefreshLyrics}>
              <Ionicons name="refresh" size={16} color="#FFFFFF" />
              <Text style={styles.retryBtnText}>{s.retrySearch}</Text>
            </Pressable>
            {onImportCustomLyrics ? (
              <Pressable
                style={styles.retryBtn}
                onPress={() => {
                  onClearStatusNotice?.();
                  setToolsOpen(true);
                }}
              >
                <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
                <Text style={styles.retryBtnText}>{s.lyricsPasteBtn}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : (
        <Reanimated.View
          style={[
            styles.scrollView,
            lyricsFadeAnimStyle,
            Platform.OS === 'web'
              ? ({
                  maskImage: `linear-gradient(to bottom, transparent 0px, black ${EDGE_FADE_TOP_DP}px, black calc(100% - ${EDGE_FADE_BOTTOM_DP}px), transparent 100%)`,
                  WebkitMaskImage: `linear-gradient(to bottom, transparent 0px, black ${EDGE_FADE_TOP_DP}px, black calc(100% - ${EDGE_FADE_BOTTOM_DP}px), transparent 100%)`,
                } as any)
              : undefined,
          ]}
        >
        <Reanimated.ScrollView
          ref={animatedScrollRef}
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            isTablet && styles.scrollContentTablet,
            { paddingTop: contentPaddingTop, paddingBottom: contentPaddingBottom },
          ]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={64}
          fadingEdgeLength={
            Platform.OS === 'android'
              ? { start: EDGE_FADE_TOP_DP, end: EDGE_FADE_BOTTOM_DP }
              : undefined
          }
          onLayout={(e) => {
            const { width: w, height: h } = e.nativeEvent.layout;
            if (Math.abs(h - viewportHeight) > 4) setViewportHeight(h);
            if (Math.abs(w - viewportWidth) > 4) setViewportWidth(w);
          }}
          onScrollBeginDrag={() => {
            // ONLY real finger drags pause auto-scroll — never programmatic scrollTo!
            userDraggingRef.current = true;
            cancelAnimation(uiScrollY);
            uiScrollAnimActive.value = false;
            scheduleManualScrollResume();
          }}
          onScrollEndDrag={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            currentScrollYRef.current = y;
            uiScrollY.value = y;
            if (userDraggingRef.current) {
              scheduleManualScrollResume();
            }
          }}
          onMomentumScrollBegin={() => {
            // Android ReactScrollView emits momentum events for programmatic scrollTo.
            // Ignoring them when !userDraggingRef prevents auto-scroll from self-pausing for 3s!
            if (userDraggingRef.current) {
              scheduleManualScrollResume();
            }
          }}
          onMomentumScrollEnd={(e) => {
            const y = e.nativeEvent.contentOffset.y;
            currentScrollYRef.current = y;
            uiScrollY.value = y;
            if (userDraggingRef.current) {
              userDraggingRef.current = false;
              scheduleManualScrollResume();
            }
          }}
        >
          {lines[0]?.startMs >= 1800 ? (
            <InterludeDots
              isIntro
              keepExpanded
              visible={Boolean(interludeInfo && interludeInfo.beforeIndex === 0)}
              progressSV={interludeProgressSV}
              resetKey={lyricsData.cacheKey}
              accessibilityLabel={s.interludeA11y}
              lightweightMode={lightweightMode}
            />
          ) : null}

          {lines.map((line, index) => {
            const isActive = isSynced ? activeIndices.has(index) : false;
            const isPast =
              isSynced &&
              !isActive &&
              (isAfterFinalLine || (anchorIndex >= 0 && index < anchorIndex));
            // Keep Kotlin LyricWaveSweepText mounted across a 6-row sliding window
            // (1 behind + active + 4 ahead) so line changes mount/unmount ZERO native views!
            const usePrewarmedNative =
              isNativeSweepTextAvailable &&
              isWordSync &&
              (isActive ||
                (anchorIndex >= 0 &&
                  index >= anchorIndex - PREWARM_BEHIND_ROWS &&
                  index <= anchorIndex + PREWARM_AHEAD_ROWS));
            const showInterludeBefore = Boolean(
              interludeInfo && interludeInfo.beforeIndex === index && index > 0
            );
            const groupIdx = overlapMeta.groupIndexOf[index];
            const prevGroup = groupIdx > 0 ? overlapMeta.groups[groupIdx - 1] : null;
            const isFirstInGroup = overlapMeta.groups[groupIdx]?.indices[0] === index;
            const canHaveInterludeBefore =
              index > 0 &&
              isFirstInGroup &&
              prevGroup !== null &&
              line.startMs - prevGroup.endMs >= INTERLUDE_GAP_THRESHOLD_MS;

            return (
              <React.Fragment key={line.id}>
                {canHaveInterludeBefore ? (
                  <InterludeDots
                    isIntro={false}
                    keepExpanded={isSynced && (isAfterFinalLine || anchorIndex >= index)}
                    visible={showInterludeBefore}
                    progressSV={interludeProgressSV}
                    resetKey={lyricsData.cacheKey}
                    accessibilityLabel={s.interludeA11y}
                    lightweightMode={lightweightMode}
                  />
                ) : null}
                <LyricRow
                  line={line}
                  index={index}
                  isActive={isActive}
                  isPast={isPast}
                  usePrewarmedNative={usePrewarmedNative}
                  effectivePosMs={isActive ? effectivePosMs : 0}
                  nativeClockPosMs={nativeClockSync.posMs}
                  nativeClockWallMs={nativeClockSync.wallMs}
                  nativeIsPlaying={isActive ? isPlaying : false}
                  nativeSyncNonce={nativeClockSync.nonce}
                  isWordSync={isWordSync}
                  showExtraText={true}
                  furigana={keepKanaMounted ? furiganaList[index] : undefined}
                  wordGroupFurigana={
                    keepKanaMounted && isWordSync
                      ? wordGroupFuriganaList[index]
                      : undefined
                  }
                  kanaProgress={kanaProgress}
                  keepKanaMounted={keepKanaMounted}
                  revealActive={effectiveShowFurigana}
                  seekNonce={seekNonce}
                  isTablet={isTablet}
                  compactSplit={compactSplit}
                  lightweightMode={lightweightMode}
                  onPress={handlePressLine}
                  onMeasureLayout={handleMeasureLayout}
                />
              </React.Fragment>
            );
          })}

          <View
            style={[styles.footerCredit, shouldHideEndFooter && { opacity: 0 }]}
            onLayout={(e) => {
              footerYRef.current = e.nativeEvent.layout.y;
              footerHeightRef.current = e.nativeEvent.layout.height;
              if (isAfterFinalLine && lastScrolledKeyRef.current !== 'end_footer') {
                setLayoutReadyTick((t) => t + 1);
              }
            }}
          >
            {!shouldHideEndFooter ? (
              <>
                <Text
                  style={[
                    isTablet ? styles.sourceFooterTextTablet : styles.sourceFooterText,
                  ]}
                >
                  {s.lyricsSourceLabel(sourceDisplayName)}
                </Text>
                {lyricsData.attributionUrl ? (
                  <Pressable onPress={() => Linking.openURL(lyricsData.attributionUrl!)}>
                    <Text style={styles.creditLink}>lrc.red</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}
          </View>
        </Reanimated.ScrollView>
        </Reanimated.View>
      )}

      {/* Compact Lyrics Tools trigger (only when standalone / not controlled by parent mode bar) */}
      {!isControlledTools && (onAdjustOffsetMs || onRefetchAlternative || onImportCustomLyrics) ? (
        <View pointerEvents="box-none" style={styles.toolsFabAnchor}>
          {toolsButtonNode}
        </View>
      ) : null}

      {/* Lyrics Tools & Presets Modal */}
      <Modal
        visible={toolsOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => {
          setPasteMode(false);
          setToolsOpen(false);
        }}
      >
        <View style={styles.toolsBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              setPasteMode(false);
              setToolsOpen(false);
            }}
          />
          <View style={styles.toolsCard}>
            <View style={styles.toolsHeader}>
              <Text style={styles.toolsTitle}>{s.lyricsToolsTitle}</Text>
              <Pressable
                onPress={() => {
                  setPasteMode(false);
                  setToolsOpen(false);
                }}
                hitSlop={10}
                style={styles.toolsCloseBtn}
              >
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </Pressable>
            </View>

            {sourceDisplayName ? (
              <Text style={styles.toolsSourceLine}>
                {s.lyricsSourceLabel(sourceDisplayName)}
              </Text>
            ) : null}

            {lyricsStatusNotice ? (
              <View style={styles.toolsNoticeBox}>
                <Text style={styles.toolsNoticeText}>{lyricsStatusNotice}</Text>
              </View>
            ) : null}

            {/* Per-track Offset Controls (±0.1s / ±0.5s / ±1.0s) */}
            {onAdjustOffsetMs ? (
              <View style={styles.toolsSection}>
                <View style={styles.offsetHeaderRow}>
                  <Text style={styles.toolsSectionTitle}>{s.lyricsOffsetTitle}</Text>
                  <Text style={styles.offsetValueBadge}>
                    {formatOffsetLabel(lyricsOffsetMs)}
                  </Text>
                </View>
                <View style={styles.offsetGrid}>
                  {[-1000, -500, -100, 100, 500, 1000].map((delta) => (
                    <Pressable
                      key={delta}
                      onPress={() => onAdjustOffsetMs(delta)}
                      style={({ pressed }) => [
                        styles.offsetBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Text style={styles.offsetBtnText}>
                        {delta > 0 ? `+${(delta / 1000).toFixed(1)}` : (delta / 1000).toFixed(1)}s
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {onResetOffsetMs ? (
                  <Pressable
                    onPress={onResetOffsetMs}
                    disabled={lyricsOffsetMs === 0}
                    style={({ pressed }) => [
                      styles.resetOffsetBtn,
                      { opacity: lyricsOffsetMs === 0 ? 0.4 : pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={14} color="#FFFFFF" />
                    <Text style={styles.resetOffsetText}>{s.lyricsOffsetReset} (0.0s)</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Refetch alternative candidate (excludes current) */}
            {onRefetchAlternative ? (
              <Pressable
                onPress={handleRefetchAltPress}
                disabled={isRefetchingAlt}
                style={({ pressed }) => [
                  styles.toolsActionBtn,
                  pressed && { opacity: 0.78 },
                ]}
              >
                {isRefetchingAlt ? (
                  <ActivityIndicator size="small" color="#0A0A0C" />
                ) : (
                  <Ionicons name="swap-horizontal" size={18} color="#0A0A0C" />
                )}
                <Text style={styles.toolsActionBtnPrimaryText}>{s.lyricsRefetchAltBtn}</Text>
              </Pressable>
            ) : null}

            {/* Custom lyrics file picker & text paste */}
            {onImportCustomLyrics ? (
              <View style={styles.toolsSection}>
                <Pressable
                  onPress={handlePickCustomLyricsFile}
                  style={({ pressed }) => [
                    styles.toolsSecondaryBtn,
                    pressed && { opacity: 0.75 },
                  ]}
                >
                  <Ionicons name="folder-open-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.toolsSecondaryBtnText}>{s.lyricsImportFileBtn}</Text>
                </Pressable>

                {!pasteMode ? (
                  <Pressable
                    onPress={() => setPasteMode(true)}
                    style={({ pressed }) => [
                      styles.toolsSecondaryBtn,
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Ionicons name="create-outline" size={17} color="#FFFFFF" />
                    <Text style={styles.toolsSecondaryBtnText}>{s.lyricsPasteBtn}</Text>
                  </Pressable>
                ) : (
                  <View style={styles.pasteBox}>
                    <TextInput
                      multiline
                      value={pasteDraft}
                      onChangeText={setPasteDraft}
                      placeholder={s.lyricsPastePlaceholder}
                      placeholderTextColor="rgba(255,255,255,0.4)"
                      style={styles.pasteInput}
                      textAlignVertical="top"
                    />
                    <View style={styles.pasteActions}>
                      <Pressable
                        onPress={() => {
                          setPasteMode(false);
                          setPasteDraft('');
                        }}
                        style={styles.pasteCancelBtn}
                      >
                        <Text style={styles.toolsSecondaryBtnText}>{s.lyricsCancelBtn}</Text>
                      </Pressable>
                      <Pressable
                        onPress={handleSavePastedLyrics}
                        disabled={!pasteDraft.trim()}
                        style={[
                          styles.pasteSaveBtn,
                          !pasteDraft.trim() && { opacity: 0.45 },
                        ]}
                      >
                        <Text style={styles.toolsActionBtnPrimaryText}>{s.lyricsPasteSaveBtn}</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {lyricsData?.source === 'custom' && onRevertCustomLyrics ? (
                  <Pressable
                    onPress={async () => {
                      await onRevertCustomLyrics();
                      setToolsOpen(false);
                    }}
                    style={({ pressed }) => [
                      styles.revertBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={15} color="#FCA5A5" />
                    <Text style={styles.revertBtnText}>{s.lyricsRevertAutoBtn}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 14,
    paddingBottom: 220,
    paddingHorizontal: 2,
  },
  scrollContentTablet: {
    paddingTop: 16,
    paddingBottom: 180,
    paddingHorizontal: 6,
  },
  interludeClipWrap: {
    overflow: 'hidden',
    justifyContent: 'center',
  },
  interludeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 2,
  },
  lineTextWrap: {
    position: 'relative',
  },
  fadeOutOverlayText: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    color: '#FFFFFF',
  },
  interludeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
  },
  lyricLineOuter: {
    width: '100%',
  },
  lyricLineInner: {
    paddingHorizontal: 2,
  },
  lyricLineInnerTablet: {
    paddingHorizontal: 4,
  },
  bgLineIndent: {
    paddingLeft: 10,
  },
  duetRightAlign: {
    alignItems: 'flex-end',
  },
  wordFlowRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  wordColumnLeft: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  wordGroupNoWrap: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'flex-start',
  },
  kanaWordWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
    overflow: 'visible',
    marginTop: 1,
  },
  wordFuriganaText: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  wordFuriganaTextTablet: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  wordFuriganaTextCompact: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 0.05,
  },
  bgWordFuriganaTextCompact: {
    fontSize: 9.5,
    lineHeight: 12.5,
    fontWeight: '700',
    letterSpacing: 0.05,
  },
  bgWordFuriganaText: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  wordWrap: {
    position: 'relative',
    alignSelf: 'flex-start',
    overflow: 'visible',
  },
  invisibleSpacer: {
    opacity: 0,
  },
  sliceClip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  sliceInnerText: {
    position: 'absolute',
    top: 0,
    flexShrink: 0,
  },
  overlayFull: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  litWordText: {
    color: '#FFFFFF',
  },
  noShrinkText: {
    flexShrink: 0,
  },
  lineText: {
    fontSize: 42,
    lineHeight: 52,
    fontWeight: '800',
    letterSpacing: -0.7,
  },
  lineTextTablet: {
    fontSize: 38,
    lineHeight: 47,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  lineTextKana: {
    fontSize: 36,
    lineHeight: 43,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  lineTextKanaTablet: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  bgLineText: {
    fontSize: 27,
    lineHeight: 35,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  bgLineTextTablet: {
    fontSize: 25,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  bgLineTextKana: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.35,
  },
  bgLineTextKanaTablet: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  lineTextCompact: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  lineTextKanaCompact: {
    fontSize: 17.5,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  bgLineTextCompact: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  bgLineTextKanaCompact: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  furiganaText: {
    color: '#FFFFFF',
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: 0.1,
    marginTop: 2,
  },
  furiganaTextTablet: {
    color: '#FFFFFF',
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: 0.1,
    marginTop: 2,
  },
  bgFuriganaText: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '700',
    letterSpacing: 0.1,
    marginTop: 2,
  },
  textRight: {
    textAlign: 'right',
  },
  transliterationText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    marginTop: 5,
  },
  translationText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  stateTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  footerCredit: {
    marginTop: 28,
    paddingTop: 12,
    alignItems: 'flex-start',
    gap: 6,
  },
  sourceFooterText: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: 0.25,
  },
  sourceFooterTextTablet: {
    color: 'rgba(255,255,255,0.52)',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: 0.25,
  },
  creditLink: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    fontWeight: '600',
  },
  emptyActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  toolsFabAnchor: {
    position: 'absolute',
    top: 8,
    right: 4,
    zIndex: 30,
  },
  toolsFab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(20,20,24,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  toolsFabBadge: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  toolsBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  toolsCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#16161A',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    padding: 18,
    gap: 12,
  },
  toolsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toolsTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  toolsCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolsSourceLine: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  toolsNoticeBox: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  toolsNoticeText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
  },
  toolsSection: {
    gap: 8,
  },
  offsetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toolsSectionTitle: {
    color: 'rgba(255,255,255,0.84)',
    fontSize: 12.5,
    fontWeight: '700',
  },
  offsetValueBadge: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  offsetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  offsetBtn: {
    flexGrow: 1,
    minWidth: '30%',
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offsetBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  resetOffsetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  resetOffsetText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  toolsActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  toolsActionBtnPrimaryText: {
    color: '#0A0A0C',
    fontSize: 13.5,
    fontWeight: '800',
  },
  toolsSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  toolsSecondaryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  pasteBox: {
    gap: 8,
  },
  pasteInput: {
    minHeight: 110,
    maxHeight: 180,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    color: '#FFFFFF',
    fontSize: 13,
    padding: 10,
  },
  pasteActions: {
    flexDirection: 'row',
    gap: 8,
  },
  pasteCancelBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasteSaveBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  revertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(239,68,68,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(248,113,113,0.3)',
  },
  revertBtnText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '700',
  },
});
