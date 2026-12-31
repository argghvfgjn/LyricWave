import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlaybackPosition, usePlayer } from '../context/PlayerContext';
import { getStrings } from '../i18n/strings';
import {
  formatAudioOutputLabel,
  getAudioOutputIconName,
  useAudioOutputDevice,
} from '../services/audioOutput';
import {
  AudioQualityInfo,
  classifyAudioQualityLabel,
  getCachedAudioQuality,
  resolveAudioQualityForTrack,
} from '../services/audioQuality';
import { useAppTheme } from '../theme/theme';
import { AmbientBackdrop } from './AmbientBackdrop';
import { ArtworkTile } from './ArtworkTile';
import { formatTimeMs, ProgressBar } from './ProgressBar';
import { QueueView } from './QueueView';
import { SyncedLyricsView } from './SyncedLyricsView';
import { hexToRgba } from './uiMath';

interface NowPlayingModalProps {
  sheetProgress: SharedValue<number>;
  canvasWidth: number;
  sheetHeight: number;
  /** Exact rendered height of the bottom area offset (measured via safe area insets) */
  miniBottomOffset: number;
  /** True only after open spring finishes so heavy drift/rAF don't stutter button opens */
  isSheetSettled: boolean;
  /** True on tablets / wide screens (>= 600dp); keeps smartphone portrait layout untouched */
  isTablet?: boolean;
  onExpandSheet: (velocity?: number, tab?: 'artwork' | 'lyrics' | 'queue') => void;
  onCollapseSheet: (velocity?: number) => void;
}

const MINI_HEIGHT = 66;
const COMPACT_HEADER_CLEARANCE = 78;
const TAB_EXIT_CONFIG = {
  duration: 120,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};
const TAB_ENTER_CONFIG = {
  duration: 220,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};
const TAB_LITE_CONFIG = {
  duration: 115,
  easing: Easing.out(Easing.quad),
};
const HEADER_TRANSITION_CONFIG = {
  duration: 230,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};
const JACKET_EXPAND_CONFIG = {
  duration: 250,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};
const JACKET_COLLAPSE_CONFIG = {
  duration: 215,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};
// Heavily decelerated zero-bounce button feedback easing
const DECEL_PRESS_CONFIG = {
  duration: 145,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
};

/**
 * Isolated MiniPlayer hairline progress bar subscribing to fast-ticking
 * `PlaybackPositionContext` using pure GPU `scaleX` + `translateX` (no `width: '%'`).
 */
const ConnectedMiniProgress = React.memo(function ConnectedMiniProgress({
  bgColor,
  fillColor,
}: {
  bgColor: string;
  fillColor: string;
}) {
  const { positionMs, durationMs } = usePlaybackPosition();
  const [barW, setBarW] = useState(0);
  const frac = Math.max(0, Math.min(1, positionMs / Math.max(1000, durationMs)));
  const translateX = barW > 0 ? -(barW * (1 - frac)) / 2 : 0;

  return (
    <View
      style={[styles.miniProgressBg, { backgroundColor: bgColor }]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - barW) > 1) setBarW(w);
      }}
    >
      {barW > 0 ? (
        <View
          style={[
            styles.miniProgressFill,
            {
              width: barW,
              backgroundColor: fillColor,
              transform: [{ translateX }, { scaleX: frac }],
            },
          ]}
        />
      ) : null}
    </View>
  );
});

/**
 * Isolated seekbar wrapper subscribing to `PlaybackPositionContext` so
 * `NowPlayingModal` itself stays at 0 re-renders/sec during steady playback.
 */
const ConnectedProgressBar = React.memo(function ConnectedProgressBar({
  onSeekMs,
  compact,
  accessibilityLabel,
  lightweightMode,
  qualityLabel,
}: {
  onSeekMs: (ms: number) => void;
  compact: boolean;
  accessibilityLabel: string;
  lightweightMode: boolean;
  qualityLabel?: string | null;
}) {
  const { positionMs, durationMs } = usePlaybackPosition();
  return (
    <ProgressBar
      positionMs={positionMs}
      durationMs={durationMs}
      onSeekMs={onSeekMs}
      compact={compact}
      accessibilityLabel={accessibilityLabel}
      lightweightMode={lightweightMode}
      qualityLabel={qualityLabel}
    />
  );
});

/**
 * Minimal thick rounded seekbar for 1:1 / Galaxy Flip cover-screen mode.
 * Displays elapsed time left and total duration right (matching cover UI).
 */
const CoverProgressBar = React.memo(function CoverProgressBar({
  onSeekMs,
  accessibilityLabel,
}: {
  onSeekMs: (ms: number) => void;
  accessibilityLabel: string;
}) {
  const { positionMs, durationMs } = usePlaybackPosition();
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const barWidthRef = useRef(1);
  const barPageXRef = useRef(0);
  const safeDurationRef = useRef(Math.max(1000, durationMs));
  const onSeekMsRef = useRef(onSeekMs);
  const isScrubbingRef = useRef(false);
  const scrubFractionRef = useRef(0);

  safeDurationRef.current = Math.max(1000, durationMs);
  onSeekMsRef.current = onSeekMs;

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubFraction, setScrubFraction] = useState(0);
  const [trackW, setTrackW] = useState(0);

  const clampFraction = (f: number) => Math.max(0, Math.min(1, f));
  const measureBar = () => {
    const node = containerRef.current;
    if (node && typeof (node as any).measureInWindow === 'function') {
      (node as any).measureInWindow((x: number, _y: number, w: number) => {
        if (Number.isFinite(x)) barPageXRef.current = x;
        if (Number.isFinite(w) && w > 0) barWidthRef.current = w;
      });
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          measureBar();
          const pageX = evt.nativeEvent.pageX;
          const locX = evt.nativeEvent.locationX;
          const width = Math.max(1, barWidthRef.current);
          if (Number.isFinite(pageX) && Number.isFinite(locX) && locX >= -12 && locX <= width + 12) {
            barPageXRef.current = pageX - locX;
          }
          const next = clampFraction(
            Number.isFinite(pageX) ? (pageX - barPageXRef.current) / width : locX / width
          );
          isScrubbingRef.current = true;
          scrubFractionRef.current = next;
          setIsScrubbing(true);
          setScrubFraction(next);
        },
        onPanResponderMove: (evt, gestureState) => {
          const width = Math.max(1, barWidthRef.current);
          const x =
            Number.isFinite(gestureState.moveX) && gestureState.moveX > 0
              ? gestureState.moveX - barPageXRef.current
              : evt.nativeEvent.pageX - barPageXRef.current;
          const next = clampFraction(x / width);
          scrubFractionRef.current = next;
          setScrubFraction(next);
        },
        onPanResponderRelease: () => {
          const finalFrac = scrubFractionRef.current;
          isScrubbingRef.current = false;
          setIsScrubbing(false);
          onSeekMsRef.current(Math.round(finalFrac * safeDurationRef.current));
        },
        onPanResponderTerminate: () => {
          isScrubbingRef.current = false;
          setIsScrubbing(false);
        },
      }),
    []
  );

  const safeDuration = Math.max(1000, durationMs);
  const frac = isScrubbing ? scrubFraction : clampFraction(positionMs / safeDuration);
  const displayPosMs = isScrubbing ? Math.round(scrubFraction * safeDuration) : positionMs;
  const fillTranslateX = trackW > 0 ? -(trackW * (1 - frac)) / 2 : 0;
  const knobTranslateX = trackW > 0 ? frac * trackW - 11 : -11;

  const formatCoverTime = (ms: number) => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };
  void formatTimeMs;

  return (
    <View style={styles.coverSeekWrapper}>
      <View
        ref={containerRef}
        onLayout={(e: LayoutChangeEvent) => {
          const w = Math.max(1, e.nativeEvent.layout.width);
          barWidthRef.current = w;
          if (Math.abs(w - trackW) > 0.5) setTrackW(w);
          measureBar();
        }}
        {...panResponder.panHandlers}
        style={styles.coverSeekHitArea}
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
      >
        <View pointerEvents="none" style={styles.coverSeekTrackHost}>
          <View style={styles.coverSeekTrack}>
            {trackW > 0 ? (
              <View
                style={[
                  styles.coverSeekFill,
                  {
                    width: trackW,
                    transform: [{ translateX: fillTranslateX }, { scaleX: frac }],
                  },
                ]}
              />
            ) : null}
          </View>
          {trackW > 0 ? (
            <View
              style={[
                styles.coverSeekKnob,
                { transform: [{ translateX: knobTranslateX }] },
              ]}
            />
          ) : null}
        </View>
      </View>
      <View style={styles.coverTimeRow}>
        <Text style={styles.coverTimeText}>{formatCoverTime(displayPosMs)}</Text>
        <Text style={styles.coverTimeText}>{formatCoverTime(safeDuration)}</Text>
      </View>
    </View>
  );
});

/**
 * Full-screen Now Playing experience driven by a shared UI-thread `sheetProgress`
 * (0 = collapsed MiniPlayer card, 1 = expanded full-screen).
 * Uses pure GPU opacity/transform Reanimated transitions for zero-relayout 120Hz fluidity.
 */
export const NowPlayingModal = React.memo(function NowPlayingModal({
  sheetProgress,
  canvasWidth,
  sheetHeight,
  miniBottomOffset,
  isSheetSettled,
  isTablet = false,
  onExpandSheet,
  onCollapseSheet,
}: NowPlayingModalProps) {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const {
    tracks,
    currentTrack,
    isPlaying,
    positionRef,
    seekNonce,
    queue,
    history,
    favorites,
    shuffle,
    repeatMode,
    autoplay,
    showFurigana,
    tabletSplitScreen,
    lightweightMode,
    dynamicBackdropBeta,
    language,
    isPlayerOpen,
    playerTab,
    lyricsState,
    lyricsOffsetMs,
    lyricsStatusNotice,
    effectiveRefreshRateHz,
    setPlayerTab,
    playTrack,
    togglePlayPause,
    seekToMs,
    playNext,
    playPrevious,
    toggleShuffle,
    cycleRepeatMode,
    toggleAutoplay,
    toggleFurigana,
    toggleFavorite,
    moveQueueItem,
    removeQueueItem,
    addTrackToQueue,
    clearHistory,
    refreshCurrentLyrics,
    refetchAlternativeLyrics,
    adjustLyricsOffsetMs,
    resetLyricsOffsetMs,
    importCustomLyricsFromText,
    revertCustomLyrics,
    clearLyricsStatusNotice,
  } = usePlayer();
  const s = getStrings(language);
  const showKanaControls = language === 'ja';
  const effectiveShowFurigana = showFurigana && showKanaControls;
  const audioOutput = useAudioOutputDevice();
  const audioOutputLabel = useMemo(
    () => formatAudioOutputLabel(audioOutput, language),
    [audioOutput, language]
  );
  const audioOutputIconName = getAudioOutputIconName(audioOutput.kind);

  const [audioQualityInfo, setAudioQualityInfo] = useState<AudioQualityInfo | null>(() =>
    getCachedAudioQuality(currentTrack)
  );
  useEffect(() => {
    let active = true;
    if (!currentTrack) {
      setAudioQualityInfo(null);
      return;
    }
    const cached = getCachedAudioQuality(currentTrack);
    setAudioQualityInfo(cached);
    if (!cached) {
      resolveAudioQualityForTrack(currentTrack)
        .then((info) => {
          if (active) setAudioQualityInfo(info);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [currentTrack]);
  const qualityLabel = useMemo(
    () => classifyAudioQualityLabel(audioQualityInfo, language),
    [audioQualityInfo, language]
  );

  // Micro-animations (100% UI-thread Reanimated)
  const favScale = useSharedValue(1);
  const prevBtnScale = useSharedValue(1);
  const playBtnScale = useSharedValue(1);
  const nextBtnScale = useSharedValue(1);
  const closeBtnScale = useSharedValue(1);
  const modeLyricsScale = useSharedValue(1);
  const modeKanaScale = useSharedValue(1);
  const modeRepeatScale = useSharedValue(1);
  const modeToolsScale = useSharedValue(1);
  const modeQueueScale = useSharedValue(1);
  const trackSwipeX = useSharedValue(0);
  const hSwipeStartX = useSharedValue(0);
  const hSwipeStartY = useSharedValue(0);
  const hSwipeDecided = useSharedValue(false);
  const hSwipeActive = useSharedValue(false);

  const safeCanvasWidth = Math.max(320, canvasWidth);
  const safeSheetHeight = Math.max(320, sheetHeight);
  const useSplitLayout = isTablet && safeCanvasWidth > safeSheetHeight && tabletSplitScreen;
  // Dedicated Galaxy Flip / 1:1 split-screen minimal cover-screen player
  const useCompactSquareSplit =
    !useSplitLayout &&
    (safeSheetHeight < 560 ||
      (safeCanvasWidth < 600 &&
        safeSheetHeight < 660 &&
        safeCanvasWidth / safeSheetHeight >= 0.72));
  // Unify ALL modes (phone, tablet 1-pane, lightweight) to the clean standalone rounded jacket
  // (no full-bleed black fade overlay, no p=0.72 handoff, rock-solid 1-image expansion!)
  const useTabletStyleArtwork = true;
  const usePhoneFullBleed = false;

  // Simple 180ms opacity fade on prev/next track switch (no heavy slide)
  const trackFadeOpacity = useSharedValue(1);
  const prevTrackIdRef = useRef<string | undefined>(currentTrack?.id);
  useEffect(() => {
    const nextId = currentTrack?.id;
    const prevId = prevTrackIdRef.current;
    prevTrackIdRef.current = nextId;
    if (prevId && nextId && prevId !== nextId) {
      cancelAnimation(trackFadeOpacity);
      trackFadeOpacity.value = 0.15;
      trackFadeOpacity.value = withTiming(1, {
        duration: 180,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [currentTrack?.id, trackFadeOpacity]);

  // Independent, interruptible UI-thread tab visibility values (ZERO double-reset flicker!)
  const artworkP = useSharedValue(!useSplitLayout && playerTab === 'artwork' ? 1 : 0);
  const lyricsP = useSharedValue(
    useSplitLayout ? (playerTab !== 'queue' ? 1 : 0) : playerTab === 'lyrics' ? 1 : 0
  );
  const queueP = useSharedValue(playerTab === 'queue' ? 1 : 0);
  const compactHeaderP = useSharedValue(playerTab !== 'artwork' ? 1 : 0);
  const wasPlayerOpenRef = useRef(isPlayerOpen);
  const prevDimsRef = useRef({ w: safeCanvasWidth, h: safeSheetHeight });
  const [measuredStageH, setMeasuredStageH] = useState(0);
  const [lyricsToolsOpen, setLyricsToolsOpen] = useState(false);

  // Reset stale measuredStageH whenever viewport dimensions change (split-screen/rotation)
  useEffect(() => {
    const prev = prevDimsRef.current;
    if (Math.abs(safeCanvasWidth - prev.w) > 8 || Math.abs(safeSheetHeight - prev.h) > 8) {
      prevDimsRef.current = { w: safeCanvasWidth, h: safeSheetHeight };
      setMeasuredStageH(0);
    }
  }, [safeCanvasWidth, safeSheetHeight]);

  useEffect(() => {
    const justOpened = isPlayerOpen && !wasPlayerOpenRef.current;
    wasPlayerOpenRef.current = isPlayerOpen;

    const toArtwork = !useSplitLayout && !useCompactSquareSplit && playerTab === 'artwork' ? 1 : 0;
    const toLyrics = useSplitLayout || useCompactSquareSplit
      ? playerTab !== 'queue'
        ? 1
        : 0
      : playerTab === 'lyrics'
        ? 1
        : 0;
    const toQueue = playerTab === 'queue' ? 1 : 0;
    const toHeader = playerTab !== 'artwork' ? 1 : 0;

    cancelAnimation(artworkP);
    cancelAnimation(lyricsP);
    cancelAnimation(queueP);
    cancelAnimation(compactHeaderP);

    if (justOpened && sheetProgress.value < 0.05) {
      artworkP.value = toArtwork;
      lyricsP.value = toLyrics;
      queueP.value = toQueue;
      compactHeaderP.value = toHeader;
      return;
    }

    if (lightweightMode) {
      artworkP.value = withTiming(toArtwork, TAB_LITE_CONFIG);
      lyricsP.value = withTiming(toLyrics, TAB_LITE_CONFIG);
      queueP.value = withTiming(toQueue, TAB_LITE_CONFIG);
      compactHeaderP.value = withTiming(toHeader, TAB_LITE_CONFIG);
      return;
    }

    const jacketTiming = toHeader === 1 ? JACKET_COLLAPSE_CONFIG : JACKET_EXPAND_CONFIG;
    artworkP.value =
      toArtwork === 1
        ? withTiming(1, JACKET_EXPAND_CONFIG)
        : withTiming(0, TAB_EXIT_CONFIG);
    lyricsP.value =
      toLyrics === 1
        ? withDelay(35, withTiming(1, TAB_ENTER_CONFIG))
        : withTiming(0, TAB_EXIT_CONFIG);
    queueP.value =
      toQueue === 1
        ? withDelay(35, withTiming(1, TAB_ENTER_CONFIG))
        : withTiming(0, TAB_EXIT_CONFIG);
    compactHeaderP.value = withTiming(toHeader, jacketTiming ?? HEADER_TRANSITION_CONFIG);
  }, [isPlayerOpen, playerTab, useSplitLayout, useCompactSquareSplit, lightweightMode, artworkP, lyricsP, queueP, compactHeaderP, sheetProgress]);

  const pulsePop = useCallback(
    (val: SharedValue<number>, peak = 1.12) => {
      cancelAnimation(val);
      if (lightweightMode) {
        val.value = withSequence(
          withTiming(0.94, { duration: 55, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) })
        );
        return;
      }
      if (peak > 1.2) {
        val.value = withSequence(
          withTiming(1.18, { duration: 95, easing: Easing.out(Easing.cubic) }),
          withTiming(1, { duration: 220, easing: Easing.bezier(0.16, 1, 0.3, 1) })
        );
      } else {
        val.value = withSequence(
          withTiming(0.9, { duration: 65, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 200, easing: Easing.bezier(0.16, 1, 0.3, 1) })
        );
      }
    },
    [lightweightMode]
  );

  const animatePress = useCallback(
    (val: SharedValue<number>, toValue: number) => {
      cancelAnimation(val);
      val.value = withTiming(toValue, lightweightMode ? TAB_LITE_CONFIG : DECEL_PRESS_CONFIG);
    },
    [lightweightMode]
  );

  const handleToggleFavorite = useCallback(() => {
    if (!currentTrack) return;
    pulsePop(favScale, 1.32);
    toggleFavorite(currentTrack.id);
  }, [currentTrack, favScale, pulsePop, toggleFavorite]);

  const switchPlayerTab = useCallback(
    (next: 'artwork' | 'lyrics' | 'queue') => {
      if (next === playerTab) return;
      setPlayerTab(next);
    },
    [playerTab, setPlayerTab]
  );

  const miniSideInset = 0;
  const miniBottomPad = Math.max(0, insets.bottom);
  const miniTotalHeight = MINI_HEIGHT + miniBottomPad;
  const horizontalPad = useSplitLayout
    ? Math.max(24, Math.min(44, Math.round(safeCanvasWidth * 0.032)))
    : isTablet
      ? Math.max(28, Math.round((safeCanvasWidth - Math.min(safeCanvasWidth - 56, 760)) / 2))
      : 24;

  const miniTopY = Math.max(0, safeSheetHeight - miniTotalHeight);
  const headerArtLeft = horizontalPad;
  const headerArtTop = insets.top + 8;

  // Exact 50% / 50% horizontal split dimensions for 2-pane landscape tablet mode
  // Tighten bottom gap cleanly while keeping top/middle spacing balanced
  const splitOuterPad = Math.max(24, Math.min(44, Math.round(safeCanvasWidth * 0.03)));
  const splitInnerGap = Math.max(20, Math.min(34, Math.round(safeCanvasWidth * 0.022)));
  const splitHalfW = safeCanvasWidth / 2;
  const splitLeftInnerW = Math.max(220, splitHalfW - splitOuterPad - splitInnerGap);
  const splitSafeInnerH = Math.max(360, safeSheetHeight - insets.top - insets.bottom - 8);
  const splitControlsEstH = 236;
  const splitBottomPad = Math.max(2, Math.round(safeSheetHeight * 0.008));
  const splitMinEdgeGap = 14;
  const splitMaxJacketH = Math.max(
    170,
    splitSafeInnerH - splitControlsEstH - splitBottomPad - splitMinEdgeGap * 2
  );
  const splitJacketSize = Math.round(
    Math.max(170, Math.min(476, splitLeftInnerW - 4, splitMaxJacketH))
  );
  const splitEqualGap = Math.max(
    14,
    Math.round((splitSafeInnerH - splitJacketSize - splitControlsEstH - splitBottomPad) / 2)
  );
  const splitJacketCenterX = splitOuterPad + splitLeftInnerW / 2;
  const splitJacketCenterY = insets.top + splitEqualGap + splitJacketSize / 2;

  // Standalone centered rounded jacket for standard 1-pane modes (phone 24px margin, tablet max 380px)
  const fallbackStageH = Math.max(
    110,
    safeSheetHeight - insets.top - insets.bottom - (useCompactSquareSplit ? 204 : 265)
  );
  const effectiveStageH = measuredStageH > 88 ? measuredStageH : fallbackStageH;
  const maxJacketByHeight = Math.max(96, effectiveStageH - (isTablet ? 112 : 96));
  const standaloneJacketSize = isTablet
    ? Math.round(Math.max(120, Math.min(380, safeCanvasWidth * 0.44, maxJacketByHeight)))
    : Math.round(Math.max(120, Math.min(safeCanvasWidth - 48, maxJacketByHeight)));
  const standaloneArtCenterX = safeCanvasWidth / 2;
  const standaloneArtCenterY = insets.top + Math.max(72, (effectiveStageH - 64) / 2);

  const targetArtworkSize = standaloneJacketSize;
  const targetArtworkCenterX = standaloneArtCenterX;
  const targetArtworkCenterY = standaloneArtCenterY;

  const floatingBaseSize = useSplitLayout ? splitJacketSize : standaloneJacketSize;

  // Exact center coordinates inside the full-width bottom-docked MiniPlayer bar
  const miniArtSize = isTablet ? 48 : 46;
  const miniLeftPad = isTablet ? 18 : 14;
  const miniCenterX = miniLeftPad + miniArtSize / 2;
  const miniCenterY = miniTopY + 2 + (MINI_HEIGHT - 2) / 2;
  const headerCenterX = headerArtLeft + 30;
  const headerCenterY = headerArtTop + 30;

  const lastDragAtRef = useRef(0);
  const markDragEnded = useCallback(() => {
    lastDragAtRef.current = Date.now();
  }, []);

  const handleGestureExpand = useCallback(
    (velocity: number, tab?: 'artwork' | 'lyrics' | 'queue') => {
      lastDragAtRef.current = Date.now();
      onExpandSheet(velocity, tab);
    },
    [onExpandSheet]
  );

  const handleGestureCollapse = useCallback(
    (velocity: number) => {
      lastDragAtRef.current = Date.now();
      onCollapseSheet(velocity);
    },
    [onCollapseSheet]
  );

  // Interactive swipe-UP gesture on the collapsed MiniPlayer face (UI-thread worklet)
  const dragUpGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!isPlayerOpen)
        .activeOffsetY(-8)
        .failOffsetX([-20, 20])
        .onUpdate((e) => {
          'worklet';
          const progress = Math.max(0, Math.min(1.03, -e.translationY / safeSheetHeight));
          sheetProgress.value = progress;
        })
        .onEnd((e) => {
          'worklet';
          const progress = Math.max(0, Math.min(1, -e.translationY / safeSheetHeight));
          const progressVelocity = -e.velocityY / Math.max(300, safeSheetHeight);
          if (progress > 0.2 || e.velocityY < -380) {
            runOnJS(handleGestureExpand)(progressVelocity);
          } else {
            runOnJS(handleGestureCollapse)(progressVelocity);
          }
        })
        .onFinalize((_e, success) => {
          'worklet';
          if (!success && sheetProgress.value > 0 && sheetProgress.value < 0.99) {
            runOnJS(handleGestureCollapse)(0);
          }
        }),
    [isPlayerOpen, safeSheetHeight, sheetProgress, handleGestureExpand, handleGestureCollapse]
  );

  const buildDragDownGesture = useCallback(
    (activatedFlag: SharedValue<boolean>, activeOffsetY = 8) =>
      Gesture.Pan()
        .enabled(isPlayerOpen)
        .activeOffsetY(activeOffsetY)
        .failOffsetX([-24, 24])
        .onStart(() => {
          'worklet';
          activatedFlag.value = true;
        })
        .onUpdate((e) => {
          'worklet';
          if (e.translationY < 0) {
            sheetProgress.value = 1;
            return;
          }
          const progress = Math.max(0, Math.min(1, 1 - e.translationY / safeSheetHeight));
          sheetProgress.value = progress;
        })
        .onEnd((e) => {
          'worklet';
          activatedFlag.value = false;
          const progress = Math.max(0, Math.min(1, 1 - e.translationY / safeSheetHeight));
          const progressVelocity = -e.velocityY / Math.max(300, safeSheetHeight);
          if (progress < 0.78 || e.velocityY > 380) {
            runOnJS(handleGestureCollapse)(progressVelocity);
          } else {
            runOnJS(handleGestureExpand)(progressVelocity);
          }
        })
        .onFinalize((_e, success) => {
          'worklet';
          const wasActive = activatedFlag.value;
          activatedFlag.value = false;
          if (wasActive && sheetProgress.value > 0.01 && sheetProgress.value < 1) {
            if (!success) {
              runOnJS(handleGestureExpand)(0);
            } else {
              runOnJS(markDragEnded)();
            }
          }
        }),
    [isPlayerOpen, safeSheetHeight, sheetProgress, handleGestureExpand, handleGestureCollapse, markDragEnded]
  );

  const headerDragActive = useSharedValue(false);
  const artworkDragActive = useSharedValue(false);
  const splitDragActive = useSharedValue(false);
  const jacketDragActive = useSharedValue(false);
  const headerDragDownGesture = useMemo(
    () => buildDragDownGesture(headerDragActive, 8),
    [buildDragDownGesture, headerDragActive]
  );
  const artworkDragDownGesture = useMemo(
    () => buildDragDownGesture(artworkDragActive, 8),
    [buildDragDownGesture, artworkDragActive]
  );
  const splitDragDownGesture = useMemo(
    () => buildDragDownGesture(splitDragActive, 8),
    [buildDragDownGesture, splitDragActive]
  );
  const jacketDragDownGesture = useMemo(
    () => buildDragDownGesture(jacketDragActive, 10),
    [buildDragDownGesture, jacketDragActive]
  );

  const jacketSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(isPlayerOpen)
        .activeOffsetX([-24, 24])
        .failOffsetY([-18, 18])
        .onUpdate((e) => {
          'worklet';
          const damped = Math.max(-44, Math.min(44, e.translationX * 0.24));
          trackSwipeX.value = damped;
        })
        .onEnd((e) => {
          'worklet';
          const bigLeft = e.translationX < -safeCanvasWidth * 0.32 || e.velocityX < -950;
          const bigRight = e.translationX > safeCanvasWidth * 0.32 || e.velocityX > 950;
          if (bigLeft) {
            runOnJS(playNext)();
          } else if (bigRight) {
            runOnJS(playPrevious)();
          }
          trackSwipeX.value = withTiming(0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          });
        })
        .onFinalize(() => {
          'worklet';
          if (trackSwipeX.value !== 0) {
            trackSwipeX.value = withTiming(0, {
              duration: 180,
              easing: Easing.out(Easing.cubic),
            });
          }
        }),
    [isPlayerOpen, safeCanvasWidth, trackSwipeX, playNext, playPrevious]
  );

  const jacketCombinedGesture = useMemo(
    () => Gesture.Race(jacketDragDownGesture, jacketSwipeGesture),
    [jacketDragDownGesture, jacketSwipeGesture]
  );

  // 1-pane tablet left/right 25% vertical swipe-down gesture across ALL 3 tabs (Artwork, Lyrics, Queue),
  // wrapped strictly around the upper stage ABOVE `controlsArea` so seekbar & bottom buttons are never blocked!
  // Uses manualActivation so taps on Star/Close/Lyrics/Queue buttons pass straight through untouched.
  const sideTouchStartX = useSharedValue(-1);
  const sideTouchStartY = useSharedValue(-1);
  const sideTouchDecided = useSharedValue(false);
  const sideDragActive = useSharedValue(false);

  const tabletSideDismissGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(isPlayerOpen && isTablet && !useSplitLayout)
        .manualActivation(true)
        .onTouchesDown((evt, stateManager) => {
          'worklet';
          const touch = evt.allTouches[0];
          if (!touch || evt.numberOfTouches !== 1) {
            sideTouchStartX.value = -1;
            sideTouchDecided.value = true;
            stateManager.fail();
            return;
          }
          const x = touch.x;
          if (x > safeCanvasWidth * 0.25 && x < safeCanvasWidth * 0.75) {
            sideTouchStartX.value = -1;
            sideTouchDecided.value = true;
            stateManager.fail();
            return;
          }
          sideTouchStartX.value = x;
          sideTouchStartY.value = touch.y;
          sideTouchDecided.value = false;
        })
        .onTouchesMove((evt, stateManager) => {
          'worklet';
          if (sideTouchDecided.value || sideTouchStartX.value < 0) return;
          const touch = evt.allTouches[0];
          if (!touch) return;
          const dx = touch.x - sideTouchStartX.value;
          const dy = touch.y - sideTouchStartY.value;
          if (Math.abs(dx) > 14 || dy < -8) {
            sideTouchDecided.value = true;
            stateManager.fail();
          } else if (dy > 12 && dy > Math.abs(dx) * 1.35) {
            sideTouchDecided.value = true;
            stateManager.activate();
          }
        })
        .onStart(() => {
          'worklet';
          sideDragActive.value = true;
        })
        .onUpdate((e) => {
          'worklet';
          if (e.translationY < 0) {
            sheetProgress.value = 1;
            return;
          }
          const progress = Math.max(0, Math.min(1, 1 - e.translationY / safeSheetHeight));
          sheetProgress.value = progress;
        })
        .onEnd((e) => {
          'worklet';
          sideDragActive.value = false;
          const progress = Math.max(0, Math.min(1, 1 - e.translationY / safeSheetHeight));
          const progressVelocity = -e.velocityY / Math.max(300, safeSheetHeight);
          if (progress < 0.78 || e.velocityY > 380) {
            runOnJS(handleGestureCollapse)(progressVelocity);
          } else {
            runOnJS(handleGestureExpand)(progressVelocity);
          }
        })
        .onFinalize((_e, success) => {
          'worklet';
          const wasActive = sideDragActive.value;
          sideDragActive.value = false;
          sideTouchStartX.value = -1;
          sideTouchDecided.value = true;
          if (wasActive && sheetProgress.value > 0.01 && sheetProgress.value < 1) {
            if (!success) {
              runOnJS(handleGestureExpand)(0);
            } else {
              runOnJS(markDragEnded)();
            }
          }
        }),
    [
      isPlayerOpen,
      isTablet,
      useSplitLayout,
      safeCanvasWidth,
      safeSheetHeight,
      sheetProgress,
      sideTouchStartX,
      sideTouchStartY,
      sideTouchDecided,
      sideDragActive,
      handleGestureCollapse,
      handleGestureExpand,
      markDragEnded,
    ]
  );

  // Strong horizontal swipe left/right anywhere on Now Playing -> Next / Previous track
  const trackSwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(isPlayerOpen)
        .manualActivation(true)
        .onTouchesDown((evt, stateManager) => {
          'worklet';
          hSwipeDecided.value = false;
          hSwipeActive.value = false;
          const touch = evt.allTouches[0];
          if (!touch || evt.numberOfTouches !== 1) {
            hSwipeDecided.value = true;
            stateManager.fail();
            return;
          }
          // Avoid interfering with seekbar scrubbing area near bottom controls
          hSwipeStartX.value = touch.x;
          hSwipeStartY.value = touch.y;
        })
        .onTouchesMove((evt, stateManager) => {
          'worklet';
          if (hSwipeDecided.value) return;
          const touch = evt.allTouches[0];
          if (!touch) return;
          const dx = touch.x - hSwipeStartX.value;
          const dy = touch.y - hSwipeStartY.value;
          if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
          if (Math.abs(dy) > 16 && Math.abs(dy) >= Math.abs(dx) * 0.85) {
            hSwipeDecided.value = true;
            stateManager.fail();
          } else if (Math.abs(dx) > 22 && Math.abs(dx) > Math.abs(dy) * 1.65) {
            hSwipeDecided.value = true;
            hSwipeActive.value = true;
            cancelAnimation(trackSwipeX);
            stateManager.activate();
          }
        })
        .onUpdate((e) => {
          'worklet';
          if (!hSwipeActive.value) return;
          // Damped rubber-band feedback showing swipe direction cleanly
          const damped = Math.max(-44, Math.min(44, e.translationX * 0.24));
          trackSwipeX.value = damped;
        })
        .onEnd((e) => {
          'worklet';
          if (!hSwipeActive.value) return;
          hSwipeActive.value = false;
          const bigLeft = e.translationX < -safeCanvasWidth * 0.32 || e.velocityX < -950;
          const bigRight = e.translationX > safeCanvasWidth * 0.32 || e.velocityX > 950;
          if (bigLeft) {
            runOnJS(playNext)();
          } else if (bigRight) {
            runOnJS(playPrevious)();
          }
          trackSwipeX.value = withTiming(0, {
            duration: 180,
            easing: Easing.out(Easing.cubic),
          });
        })
        .onFinalize(() => {
          'worklet';
          if (hSwipeActive.value) {
            hSwipeActive.value = false;
            trackSwipeX.value = withTiming(0, {
              duration: 180,
              easing: Easing.out(Easing.cubic),
            });
          }
        }),
    [
      isPlayerOpen,
      safeCanvasWidth,
      hSwipeStartX,
      hSwipeStartY,
      hSwipeDecided,
      hSwipeActive,
      trackSwipeX,
      playNext,
      playPrevious,
    ]
  );

  // Pure GPU vertical translateY-only slide: full-width bottom-docked bar glides straight up/down
  // with ZERO left/right/height/borderRadius Yoga relayouts for rock-solid 120Hz/144Hz performance!
  const modalContainerStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    const translateY = interpolate(p, [0, 1], [miniTopY, 0], Extrapolation.CLAMP);
    return {
      transform: [{ translateY }],
    };
  }, [miniTopY]);

  // Color floods smoothly over the first 1/5 (p = 0 -> 0.20) inside the sliding container
  const ambientBackdropStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    const containerY = interpolate(p, [0, 1], [miniTopY, 0], Extrapolation.CLAMP);
    return {
      opacity: interpolate(p, [0, 0.2, 1], [0, 1, 1], Extrapolation.CLAMP),
      transform: [{ translateY: -containerY }],
    };
  }, [miniTopY]);

  // Controls & lyrics fade in seamlessly over the final ~24% (p = 0.76 -> 1.0)
  // using smoothstep (zero start/end slope) so landing at p = 1.0 has ZERO cliff/snap!
  const fullChromeStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    const containerY = interpolate(p, [0, 1], [miniTopY, 0], Extrapolation.CLAMP);
    const rawFade = interpolate(p, [0.76, 1], [0, 1], Extrapolation.CLAMP);
    const smoothFade = rawFade * rawFade * (3 - 2 * rawFade);
    return {
      opacity: smoothFade,
      transform: [{ translateY: -containerY }],
    };
  }, [miniTopY]);

  // Dedicated horizontal swipe wrapper so trackSwipeX never conflicts with Kotlin sheet transforms
  const trackSwipeOnlyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: trackSwipeX.value }],
  }));

  // MiniPlayer row sits INSIDE the sliding container and fades cleanly out (p = 0 -> 0.08)
  const miniBarStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    return {
      opacity: interpolate(p, [0, 0.08], [1, 0], Extrapolation.CLAMP),
      pointerEvents: p < 0.1 ? 'auto' : 'none',
    };
  });

  // Single shared jacket image strictly INSIDE `modalContainer` (overflow: 'hidden'):
  // Linear 1:1 GPU interpolation across [0, 1] with zero inset/Yoga churn!
  const sharedArtStyle = useAnimatedStyle(() => {
    const p = sheetProgress.value;
    const h = compactHeaderP.value;
    const halfBase = floatingBaseSize / 2;
    const containerY = interpolate(p, [0, 1], [miniTopY, 0], Extrapolation.CLAMP);

    if (useSplitLayout) {
      const targetScale = splitJacketSize / floatingBaseSize;
      const startScale = miniArtSize / floatingBaseSize;
      const cx = miniCenterX + (splitJacketCenterX - miniCenterX) * p;
      const cy = miniCenterY + (splitJacketCenterY - miniCenterY) * p;
      const sc = startScale + (targetScale - startScale) * p;
      return {
        opacity: 1,
        transform: [
          { translateX: cx - halfBase },
          { translateY: cy - containerY - halfBase },
          { scale: sc },
        ],
      };
    }

    if (useCompactSquareSplit) {
      // Keep thumbnail visible only at collapsed MiniPlayer state (p = 0); full-bleed cover takes over cleanly
      const startScale = miniArtSize / floatingBaseSize;
      return {
        opacity: interpolate(p, [0, 0.2], [1, 0], Extrapolation.CLAMP),
        pointerEvents: p < 0.15 ? 'auto' : 'none',
        transform: [
          { translateX: miniCenterX - halfBase },
          { translateY: miniCenterY - containerY - halfBase },
          { scale: startScale },
        ],
      };
    }

    const expandedCX = targetArtworkCenterX + (headerCenterX - targetArtworkCenterX) * h;
    const expandedCY = targetArtworkCenterY + (headerCenterY - targetArtworkCenterY) * h;
    const expandedSize = targetArtworkSize + (60 - targetArtworkSize) * h;

    const startScale = miniArtSize / floatingBaseSize;
    const endScale = expandedSize / floatingBaseSize;
    const cx = miniCenterX + (expandedCX - miniCenterX) * p;
    const cy = miniCenterY + (expandedCY - miniCenterY) * p;
    const sc = startScale + (endScale - startScale) * p;
    return {
      opacity: 1,
      pointerEvents: 'auto',
      transform: [
        { translateX: cx - halfBase },
        { translateY: cy - containerY - halfBase },
        { scale: sc },
      ],
    };
  }, [
    useSplitLayout,
    useCompactSquareSplit,
    isTablet,
    lightweightMode,
    floatingBaseSize,
    splitJacketSize,
    splitJacketCenterX,
    splitJacketCenterY,
    targetArtworkSize,
    targetArtworkCenterX,
    targetArtworkCenterY,
    miniTopY,
    miniCenterX,
    miniCenterY,
    headerCenterX,
    headerCenterY,
  ]);

  const trackFadeAnimStyle = useAnimatedStyle(() => ({
    opacity: trackFadeOpacity.value,
  }));

  // Smooth zero-reflow tab layer styles (explicit CSS pointerEvents for react-native-web!)
  const compactHeaderAnimStyle = useAnimatedStyle(() => {
    const h = compactHeaderP.value;
    const pe = h > 0.2 ? 'auto' : 'none';
    if (lightweightMode) return { opacity: h, pointerEvents: pe };
    return {
      opacity: h,
      pointerEvents: pe,
      transform: [{ translateY: interpolate(h, [0, 1], [-10, 0], Extrapolation.CLAMP) }],
    };
  }, [lightweightMode]);

  const artworkLayerAnimStyle = useAnimatedStyle(() => {
    const a = artworkP.value;
    const pe = a > 0.2 ? 'auto' : 'none';
    if (lightweightMode) return { opacity: a, pointerEvents: pe };
    return {
      opacity: a,
      pointerEvents: pe,
      transform: [{ scale: interpolate(a, [0, 1], [0.96, 1], Extrapolation.CLAMP) }],
    };
  }, [lightweightMode]);

  const lyricsLayerAnimStyle = useAnimatedStyle(() => {
    const l = lyricsP.value;
    const pe = l > 0.2 ? 'auto' : 'none';
    if (lightweightMode) return { opacity: l, pointerEvents: pe };
    return {
      opacity: l,
      pointerEvents: pe,
      transform: [
        { translateY: interpolate(l, [0, 1], [12, 0], Extrapolation.CLAMP) },
        { scale: interpolate(l, [0, 1], [0.982, 1], Extrapolation.CLAMP) },
      ],
    };
  }, [lightweightMode]);

  const queueLayerAnimStyle = useAnimatedStyle(() => {
    const q = queueP.value;
    const pe = q > 0.2 ? 'auto' : 'none';
    if (lightweightMode) return { opacity: q, pointerEvents: pe };
    return {
      opacity: q,
      pointerEvents: pe,
      transform: [
        { translateY: interpolate(q, [0, 1], [14, 0], Extrapolation.CLAMP) },
        { scale: interpolate(q, [0, 1], [0.982, 1], Extrapolation.CLAMP) },
      ],
    };
  }, [lightweightMode]);

  const favAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: favScale.value }],
  }));
  const closeBtnAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: closeBtnScale.value }],
  }));
  const prevBtnAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: prevBtnScale.value }],
  }));
  const playBtnAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: playBtnScale.value }],
  }));
  const nextBtnAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: nextBtnScale.value }],
  }));
  const modeLyricsAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: modeLyricsScale.value }],
  }));
  const modeKanaAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: modeKanaScale.value }],
  }));
  const modeRepeatAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: modeRepeatScale.value }],
  }));
  const modeToolsAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: modeToolsScale.value }],
  }));
  const modeQueueAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: modeQueueScale.value }],
  }));

  if (!currentTrack) return null;

  const isFav = favorites.has(currentTrack.id);

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      {/* ONE SINGLE morphing container: the MiniPlayer card ITSELF expands in all 4 directions
          (left, right, top/translateY, height, borderRadius) with overflow: hidden.
          ZERO separate overlay box placed on top of the MiniPlayer! */}
      <Animated.View
        collapsable={false}
        pointerEvents="auto"
        style={[
          styles.modalContainer,
          {
            width: safeCanvasWidth,
            height: safeSheetHeight + 4,
            backgroundColor: theme.colors.miniPlayerBg,
          },
          modalContainerStyle,
        ]}
      >
        {/* Fixed full-screen AmbientBackdrop inside clipping card; floods in over first 1/5 (0 -> 0.20) */}
        <Animated.View
          collapsable={false}
          pointerEvents="none"
          style={[
            styles.fixedBackdropWrap,
            {
              width: safeCanvasWidth,
              height: safeSheetHeight + 64,
            },
            ambientBackdropStyle,
          ]}
        >
          <AmbientBackdrop
            artworkUri={currentTrack.artworkUri}
            palette={currentTrack.palette}
            intensity={useSplitLayout || playerTab === 'lyrics' ? 'lyrics' : 'normal'}
            active={isPlayerOpen && dynamicBackdropBeta && !useCompactSquareSplit}
            staticMode={!dynamicBackdropBeta}
            lightweightMode={lightweightMode}
            dynamicBackdropBeta={dynamicBackdropBeta}
            isTablet={isTablet}
            cropCenterSquare={useSplitLayout}
            frosted={useCompactSquareSplit}
            containerWidth={safeCanvasWidth}
            containerHeight={safeSheetHeight + 64}
          />
        </Animated.View>

        {/* Grounded full-width bottom-docked MiniPlayer bar (zero floating margins/handle) */}
        <GestureDetector gesture={dragUpGesture}>
          <Animated.View
            collapsable={false}
            pointerEvents={!isPlayerOpen ? 'auto' : 'none'}
            style={[
              styles.miniBarInside,
              {
                height: miniTotalHeight,
                paddingBottom: miniBottomPad,
                backgroundColor: theme.colors.miniPlayerBg,
                borderTopColor: theme.colors.border,
              },
              miniBarStyle,
            ]}
          >
            <ConnectedMiniProgress
              bgColor={
                theme.isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)'
              }
              fillColor={theme.colors.accent}
            />
            <Pressable
              style={[styles.miniRow, isTablet && styles.miniRowTablet]}
              onPress={() => onExpandSheet(undefined)}
              accessibilityLabel={s.openPlayerA11y}
            >
              {isTablet ? (
                <>
                  <View style={styles.miniTabletLeft}>
                    <View style={{ width: miniArtSize, height: miniArtSize }} />
                    <View style={styles.miniMeta}>
                      <Text
                        style={[styles.miniTitleTablet, { color: theme.colors.textPrimary }]}
                        numberOfLines={1}
                      >
                        {currentTrack.title}
                      </Text>
                      <View style={styles.miniSubRow}>
                        <Text
                          style={[styles.miniArtistTablet, { color: theme.colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {currentTrack.composer
                            ? `${currentTrack.artist} · ${currentTrack.composer}`
                            : currentTrack.artist}
                        </Text>
                        {lyricsState.data ? (
                          <View
                            style={[
                              styles.miniSyncTag,
                              { backgroundColor: theme.colors.badgeBg },
                            ]}
                          >
                            <Text
                              style={[
                                styles.miniSyncTagText,
                                { color: theme.colors.badgeText },
                              ]}
                            >
                              {lyricsState.data.syncType === 'word'
                                ? 'WORD'
                                : lyricsState.data.syncType === 'line'
                                  ? 'SYNC'
                                  : 'TEXT'}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>

                  <View style={styles.miniTabletRightControls}>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation?.();
                        playPrevious();
                      }}
                      style={({ pressed }) => [styles.miniTabletIconBtn, pressed && { opacity: 0.65 }]}
                      hitSlop={8}
                      accessibilityLabel={s.prevTrackA11y}
                    >
                      <Ionicons
                        name="play-back"
                        size={22}
                        color={theme.colors.textPrimary}
                      />
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation?.();
                        togglePlayPause();
                      }}
                      style={({ pressed }) => [styles.miniTabletIconBtn, pressed && { opacity: 0.65 }]}
                      hitSlop={8}
                      accessibilityLabel={isPlaying ? s.pauseA11y : s.playA11y}
                    >
                      <Ionicons
                        name={isPlaying ? 'pause' : 'play'}
                        size={26}
                        color={theme.colors.textPrimary}
                      />
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation?.();
                        playNext();
                      }}
                      style={({ pressed }) => [styles.miniTabletIconBtn, pressed && { opacity: 0.65 }]}
                      hitSlop={8}
                      accessibilityLabel={s.nextTrackA11y}
                    >
                      <Ionicons
                        name="play-forward"
                        size={22}
                        color={theme.colors.textPrimary}
                      />
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onExpandSheet(undefined, 'lyrics');
                      }}
                      style={({ pressed }) => [styles.miniTabletIconBtn, pressed && { opacity: 0.65 }]}
                      hitSlop={8}
                      accessibilityLabel={s.openLyricsA11y}
                    >
                      <Ionicons
                        name="chatbox-ellipses-outline"
                        size={21}
                        color={theme.colors.textPrimary}
                      />
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  {/* Empty spacer — the single shared jacket glides straight out of this slot */}
                  <View style={{ width: miniArtSize, height: miniArtSize }} />
                  <View style={styles.miniMeta}>
                    <Text
                      style={[styles.miniTitle, { color: theme.colors.textPrimary }]}
                      numberOfLines={1}
                    >
                      {currentTrack.title}
                    </Text>
                    <View style={styles.miniSubRow}>
                      <Text
                        style={[styles.miniArtist, { color: theme.colors.textSecondary }]}
                        numberOfLines={1}
                      >
                        {currentTrack.artist}
                      </Text>
                      {lyricsState.data ? (
                        <View
                          style={[
                            styles.miniSyncTag,
                            { backgroundColor: theme.colors.badgeBg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniSyncTagText,
                              { color: theme.colors.badgeText },
                            ]}
                          >
                            {lyricsState.data.syncType === 'word'
                              ? 'WORD'
                              : lyricsState.data.syncType === 'line'
                                ? 'SYNC'
                                : 'TEXT'}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation?.();
                      onExpandSheet(undefined, 'lyrics');
                    }}
                    style={({ pressed }) => [styles.miniIconBtn, pressed && { opacity: 0.65 }]}
                    hitSlop={8}
                    accessibilityLabel={s.openLyricsA11y}
                  >
                    <Ionicons
                      name="chatbox-ellipses-outline"
                      size={21}
                      color={theme.colors.textPrimary}
                    />
                  </Pressable>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation?.();
                      togglePlayPause();
                    }}
                    style={({ pressed }) => [styles.miniIconBtn, pressed && { opacity: 0.65 }]}
                    hitSlop={8}
                    accessibilityLabel={isPlaying ? s.pauseA11y : s.playA11y}
                  >
                    <Ionicons
                      name={isPlaying ? 'pause' : 'play'}
                      size={24}
                      color={theme.colors.textPrimary}
                    />
                  </Pressable>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation?.();
                      playNext();
                    }}
                    style={({ pressed }) => [styles.miniIconBtn, pressed && { opacity: 0.65 }]}
                    hitSlop={8}
                    accessibilityLabel={s.nextTrackA11y}
                  >
                    <Ionicons
                      name="play-forward"
                      size={22}
                      color={theme.colors.textPrimary}
                    />
                  </Pressable>
                </>
              )}
            </Pressable>
          </Animated.View>
        </GestureDetector>

        {/* Full Player UI at FIXED width/height so lyrics NEVER reflow during expansion;
            wrapped in strong horizontal swipe gesture to skip prev/next tracks! */}
        <GestureDetector gesture={trackSwipeGesture}>
        <Animated.View
          collapsable={false}
          pointerEvents={isPlayerOpen ? 'auto' : 'none'}
          style={[
            styles.fullChromeWrap,
            { width: safeCanvasWidth, height: safeSheetHeight },
            fullChromeStyle,
          ]}
        >
          <Animated.View style={[styles.flexFill, trackSwipeOnlyStyle]}>
          <SafeAreaView
            style={[
              styles.safeArea,
              { paddingHorizontal: useSplitLayout || useCompactSquareSplit ? 0 : horizontalPad },
              useCompactSquareSplit && { paddingBottom: 0 },
            ]}
            edges={useCompactSquareSplit ? [] : ['top', 'bottom']}
          >
            {useSplitLayout ? (
              <View style={styles.splitRoot}>
                {/* Left 50%: Equal vertical spacing above jacket, between jacket and controls, and below mode row */}
                <View
                  style={[
                    styles.splitHalfCol,
                    {
                      paddingLeft: splitOuterPad,
                      paddingRight: splitInnerGap,
                      paddingTop: splitEqualGap,
                      paddingBottom: splitBottomPad,
                    },
                  ]}
                >
                  <GestureDetector gesture={splitDragDownGesture}>
                    <View
                      style={[
                        styles.splitJacketSlot,
                        { height: splitJacketSize },
                      ]}
                    />
                  </GestureDetector>

                  <View style={styles.splitLowerBlock}>
                  <Animated.View style={[styles.splitMetaBelowRow, trackFadeAnimStyle]}>
                    <View style={styles.splitHeaderMeta}>
                      <Text style={styles.splitTitle} numberOfLines={1}>
                        {currentTrack.title}
                      </Text>
                      <Text style={styles.splitArtist} numberOfLines={1}>
                        {currentTrack.artist}
                      </Text>
                    </View>
                    <View style={styles.artworkActionBtns}>
                      <Animated.View style={favAnimStyle}>
                        <Pressable
                          style={[styles.circleBtn, isFav && styles.circleBtnActive]}
                          onPress={handleToggleFavorite}
                          hitSlop={8}
                          accessibilityLabel={s.toggleFavoriteBtnA11y}
                        >
                          <Ionicons
                            name={isFav ? 'star' : 'star-outline'}
                            size={19}
                            color={isFav ? '#0A0A0C' : '#FFFFFF'}
                          />
                        </Pressable>
                      </Animated.View>
                      <Animated.View style={closeBtnAnimStyle}>
                        <Pressable
                          style={({ pressed }) => [styles.circleBtn, pressed && { opacity: 0.72 }]}
                          onPressIn={() => animatePress(closeBtnScale, 0.88)}
                          onPressOut={() => animatePress(closeBtnScale, 1)}
                          onPress={() => onCollapseSheet()}
                          hitSlop={8}
                          accessibilityLabel={s.backToHome}
                        >
                          <Ionicons name="close" size={20} color="#FFFFFF" />
                        </Pressable>
                      </Animated.View>
                    </View>
                  </Animated.View>

                  <View style={styles.splitControlsArea}>
                    <ConnectedProgressBar
                      onSeekMs={seekToMs}
                      compact={false}
                      accessibilityLabel={s.seekbarA11y}
                      lightweightMode={lightweightMode}
                      qualityLabel={qualityLabel}
                    />

                    <View style={styles.transportRow}>
                      <Animated.View style={prevBtnAnimStyle}>
                        <Pressable
                          onPressIn={() => animatePress(prevBtnScale, 0.84)}
                          onPressOut={() => animatePress(prevBtnScale, 1)}
                          onPress={playPrevious}
                          style={styles.transportBtn}
                          accessibilityLabel={s.prevTrackA11y}
                        >
                          <Ionicons name="play-back" size={32} color="#FFFFFF" />
                        </Pressable>
                      </Animated.View>

                      <Animated.View style={playBtnAnimStyle}>
                        <Pressable
                          onPressIn={() => animatePress(playBtnScale, 0.86)}
                          onPressOut={() => animatePress(playBtnScale, 1)}
                          onPress={togglePlayPause}
                          style={styles.playPauseBtn}
                          accessibilityLabel={isPlaying ? s.pauseA11y : s.playA11y}
                        >
                          <Ionicons
                            name={isPlaying ? 'pause' : 'play'}
                            size={40}
                            color="#FFFFFF"
                            style={!isPlaying ? { marginLeft: 4 } : undefined}
                          />
                        </Pressable>
                      </Animated.View>

                      <Animated.View style={nextBtnAnimStyle}>
                        <Pressable
                          onPressIn={() => animatePress(nextBtnScale, 0.84)}
                          onPressOut={() => animatePress(nextBtnScale, 1)}
                          onPress={playNext}
                          style={styles.transportBtn}
                          accessibilityLabel={s.nextTrackA11y}
                        >
                          <Ionicons name="play-forward" size={32} color="#FFFFFF" />
                        </Pressable>
                      </Animated.View>
                    </View>

                    <View style={styles.bottomModeRow}>
                      <Animated.View style={modeLyricsAnimStyle}>
                        <Pressable
                          onPress={() => {
                            pulsePop(modeLyricsScale);
                            switchPlayerTab('lyrics');
                          }}
                          style={[
                            styles.modeBtn,
                            playerTab !== 'queue' && styles.modeBtnActive,
                          ]}
                          accessibilityLabel={s.toggleLyricsA11y}
                          accessibilityState={{ selected: playerTab !== 'queue' }}
                        >
                          <Ionicons
                            name="chatbox-ellipses"
                            size={22}
                            color={
                              playerTab !== 'queue' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                            }
                          />
                        </Pressable>
                      </Animated.View>

                      {showKanaControls ? (
                        <Animated.View style={modeKanaAnimStyle}>
                          <Pressable
                            onPress={() => {
                              pulsePop(modeKanaScale);
                              toggleFurigana();
                            }}
                            style={[
                              styles.modeBtn,
                              showFurigana && styles.modeBtnActive,
                            ]}
                            accessibilityLabel={s.toggleFuriganaA11y}
                            accessibilityState={{ selected: showFurigana }}
                          >
                            <Text
                              style={[
                                styles.kanaBtnText,
                                {
                                  color: showFurigana
                                    ? '#0A0A0C'
                                    : 'rgba(255,255,255,0.82)',
                                },
                              ]}
                            >
                              {s.kanaLabel}
                            </Text>
                          </Pressable>
                        </Animated.View>
                      ) : null}

                      <Animated.View style={modeRepeatAnimStyle}>
                        <Pressable
                          onPress={() => {
                            pulsePop(modeRepeatScale);
                            cycleRepeatMode();
                          }}
                          style={[
                            styles.modeBtn,
                            repeatMode !== 'off' && styles.modeBtnActive,
                          ]}
                          accessibilityLabel={
                            repeatMode === 'off'
                              ? s.repeatOffA11y
                              : repeatMode === 'all'
                                ? s.repeatAllA11y
                                : s.repeatOneA11y
                          }
                        >
                          <View style={styles.repeatIconWrap}>
                            <Ionicons
                              name="repeat"
                              size={22}
                              color={
                                repeatMode !== 'off' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                              }
                            />
                            {repeatMode === 'one' ? (
                              <View style={styles.repeatOneBadge}>
                                <Text style={styles.repeatOneBadgeText}>1</Text>
                              </View>
                            ) : null}
                          </View>
                        </Pressable>
                      </Animated.View>

                      <Pressable
                        onPress={() => {
                          clearLyricsStatusNotice();
                          setLyricsToolsOpen(true);
                        }}
                        style={({ pressed }) => [
                          styles.modeBtn,
                          lyricsOffsetMs !== 0 && styles.modeBtnActive,
                          pressed && { opacity: 0.72 },
                        ]}
                        accessibilityLabel={s.lyricsToolsA11y}
                      >
                        <Ionicons
                          name="options-outline"
                          size={21}
                          color={lyricsOffsetMs !== 0 ? '#0A0A0C' : 'rgba(255,255,255,0.82)'}
                        />
                      </Pressable>

                      <Animated.View style={modeQueueAnimStyle}>
                        <Pressable
                          onPress={() => {
                            pulsePop(modeQueueScale);
                            switchPlayerTab(playerTab === 'queue' ? 'lyrics' : 'queue');
                          }}
                          style={[
                            styles.modeBtn,
                            playerTab === 'queue' && styles.modeBtnActive,
                          ]}
                          accessibilityLabel={s.toggleQueueA11y}
                          accessibilityState={{ selected: playerTab === 'queue' }}
                        >
                          <Ionicons
                            name="list"
                            size={23}
                            color={
                              playerTab === 'queue' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                            }
                          />
                        </Pressable>
                      </Animated.View>
                    </View>
                    <View style={styles.outputRouteRow}>
                      <Ionicons
                        name={audioOutputIconName}
                        size={12}
                        color="rgba(255,255,255,0.68)"
                      />
                      <Text style={styles.outputRouteText} numberOfLines={1}>
                        {audioOutputLabel}
                      </Text>
                    </View>
                  </View>
                  </View>
                </View>

                {/* Right 50%: Exact 1-pane Lyrics view structure / Queue */}
                <View
                  style={[
                    styles.splitHalfCol,
                    styles.splitRightPane,
                    {
                      paddingLeft: splitInnerGap,
                      paddingRight: splitOuterPad,
                    },
                  ]}
                >
                  <Animated.View
                    pointerEvents={playerTab !== 'queue' ? 'auto' : 'none'}
                    style={[
                      styles.splitRightInner,
                      { left: splitInnerGap, right: splitOuterPad },
                      lyricsLayerAnimStyle,
                    ]}
                  >
                    <SyncedLyricsView
                      lyricsState={lyricsState}
                      currentTrackId={currentTrack?.id}
                      positionRef={positionRef}
                      seekNonce={seekNonce}
                      isPlaying={isPlaying}
                      isSheetOpen={isPlayerOpen}
                      sheetProgress={sheetProgress}
                      isActiveView={isPlayerOpen && playerTab !== 'queue'}
                      showFurigana={effectiveShowFurigana}
                      isTablet={true}
                      hideEndFooter={true}
                      centerActiveLine={false}
                      lightweightMode={lightweightMode}
                      targetRefreshRateHz={effectiveRefreshRateHz}
                      lyricsOffsetMs={lyricsOffsetMs}
                      lyricsStatusNotice={lyricsStatusNotice}
                      toolsOpen={lyricsToolsOpen}
                      onSetToolsOpen={setLyricsToolsOpen}
                      language={language}
                      onSeekToMs={seekToMs}
                      onRefreshLyrics={refreshCurrentLyrics}
                      onRefetchAlternative={refetchAlternativeLyrics}
                      onAdjustOffsetMs={adjustLyricsOffsetMs}
                      onResetOffsetMs={resetLyricsOffsetMs}
                      onImportCustomLyrics={importCustomLyricsFromText}
                      onRevertCustomLyrics={revertCustomLyrics}
                      onClearStatusNotice={clearLyricsStatusNotice}
                    />
                  </Animated.View>

                  <Animated.View
                    pointerEvents={playerTab === 'queue' ? 'auto' : 'none'}
                    style={[
                      styles.splitRightInner,
                      { left: splitInnerGap, right: splitOuterPad },
                      queueLayerAnimStyle,
                    ]}
                  >
                    <QueueView
                      queue={queue}
                      history={history}
                      allTracks={tracks}
                      shuffle={shuffle}
                      repeatMode={repeatMode}
                      autoplay={autoplay}
                      language={language}
                      onToggleShuffle={toggleShuffle}
                      onCycleRepeat={cycleRepeatMode}
                      onToggleAutoplay={toggleAutoplay}
                      onPlayTrack={(t) => playTrack(t)}
                      onMoveItem={moveQueueItem}
                      onRemoveItem={removeQueueItem}
                      onAddTrack={addTrackToQueue}
                      onClearHistory={clearHistory}
                    />
                  </Animated.View>
                </View>
              </View>
            ) : useCompactSquareSplit ? (
              <GestureDetector gesture={splitDragDownGesture}>
                <View style={styles.coverScreenRoot}>
                  {/* Full-bleed edge-to-edge background layer (width 100%, ZERO side gaps).
                      If taller than 1:1, center a crisp full-width square jacket and fill
                      top/bottom overflow with blurred matching artwork + soft feathered blend. */}
                  <Animated.View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, trackFadeAnimStyle]}
                  >
                    {currentTrack.artworkUri ? (
                      safeSheetHeight > safeCanvasWidth ? (
                        <>
                          <Image
                            source={{ uri: currentTrack.artworkUri }}
                            style={styles.coverBgImage}
                            resizeMode="cover"
                            blurRadius={Platform.OS === 'ios' ? 92 : 42}
                            fadeDuration={0}
                          />
                          <Image
                            source={{ uri: currentTrack.artworkUri }}
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: Math.round((safeSheetHeight - safeCanvasWidth) / 2),
                              width: safeCanvasWidth,
                              height: safeCanvasWidth,
                            }}
                            resizeMode="cover"
                            fadeDuration={0}
                          />
                          <LinearGradient
                            colors={[
                              'rgba(0,0,0,0.52)',
                              'rgba(0,0,0,0.22)',
                              'rgba(0,0,0,0.0)',
                            ]}
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              right: 0,
                              height: Math.max(
                                48,
                                Math.round((safeSheetHeight - safeCanvasWidth) / 2 + 36)
                              ),
                            }}
                          />
                          <LinearGradient
                            colors={[
                              'rgba(0,0,0,0.0)',
                              'rgba(0,0,0,0.26)',
                              'rgba(0,0,0,0.58)',
                            ]}
                            style={{
                              position: 'absolute',
                              bottom: 0,
                              left: 0,
                              right: 0,
                              height: Math.max(
                                48,
                                Math.round((safeSheetHeight - safeCanvasWidth) / 2 + 36)
                              ),
                            }}
                          />
                        </>
                      ) : (
                        <Image
                          source={{ uri: currentTrack.artworkUri }}
                          style={styles.coverBgImage}
                          resizeMode="cover"
                          fadeDuration={0}
                        />
                      )
                    ) : (
                      <View
                        style={[
                          styles.coverBgImage,
                          { backgroundColor: currentTrack.palette[0] || '#18181D' },
                        ]}
                      />
                    )}
                    <View style={styles.coverDarkScrim} />
                    <LinearGradient
                      colors={['rgba(0,0,0,0.48)', 'rgba(0,0,0,0.08)', 'rgba(0,0,0,0.56)']}
                      locations={[0, 0.48, 1]}
                      style={StyleSheet.absoluteFill}
                    />
                  </Animated.View>

                  <View
                    style={[
                      styles.coverContentWrap,
                      {
                        paddingTop: Math.max(12, insets.top + 8),
                        paddingBottom: Math.max(16, insets.bottom + 8),
                      },
                    ]}
                  >
                    {/* Minimal Top Bar: live audio output device left + collapse icon right */}
                    <View style={styles.coverTopBar}>
                      <View style={styles.coverOutputRow}>
                        <Ionicons
                          name={audioOutputIconName}
                          size={15}
                          color="#FFFFFF"
                          style={styles.coverOutputIcon}
                        />
                        <Text style={styles.coverDeviceLabel} numberOfLines={1}>
                          {audioOutputLabel}
                        </Text>
                      </View>
                      <Animated.View style={closeBtnAnimStyle}>
                        <Pressable
                          onPressIn={() => animatePress(closeBtnScale, 0.88)}
                          onPressOut={() => animatePress(closeBtnScale, 1)}
                          onPress={() => onCollapseSheet()}
                          style={({ pressed }) => [styles.coverCloseBtn, pressed && { opacity: 0.7 }]}
                          hitSlop={10}
                          accessibilityLabel={s.backToHome}
                        >
                          <Ionicons name="chevron-down" size={24} color="#FFFFFF" />
                        </Pressable>
                      </Animated.View>
                    </View>

                    {/* Centered Bold Title & Artist */}
                    <Animated.View style={[styles.coverCenterMeta, trackFadeAnimStyle]}>
                      <Text style={styles.coverTitle} numberOfLines={2}>
                        {currentTrack.title}
                      </Text>
                      <Text style={styles.coverArtist} numberOfLines={1}>
                        {currentTrack.artist}
                      </Text>
                    </Animated.View>

                    {/* Bottom: Thick rounded seekbar + elapsed/total + large Prev/Play-Pause/Next */}
                    <View style={styles.coverBottomArea}>
                      <CoverProgressBar
                        onSeekMs={seekToMs}
                        accessibilityLabel={s.seekbarA11y}
                      />
                      <View style={styles.coverTransportRow}>
                        <Animated.View style={prevBtnAnimStyle}>
                          <Pressable
                            onPressIn={() => animatePress(prevBtnScale, 0.84)}
                            onPressOut={() => animatePress(prevBtnScale, 1)}
                            onPress={playPrevious}
                            style={styles.coverSideBtn}
                            accessibilityLabel={s.prevTrackA11y}
                          >
                            <Ionicons name="play-back" size={34} color="#FFFFFF" />
                          </Pressable>
                        </Animated.View>
                        <Animated.View style={playBtnAnimStyle}>
                          <Pressable
                            onPressIn={() => animatePress(playBtnScale, 0.86)}
                            onPressOut={() => animatePress(playBtnScale, 1)}
                            onPress={togglePlayPause}
                            style={styles.coverPlayCircleBtn}
                            accessibilityLabel={isPlaying ? s.pauseA11y : s.playA11y}
                          >
                            <Ionicons
                              name={isPlaying ? 'pause' : 'play'}
                              size={38}
                              color="#FFFFFF"
                              style={!isPlaying ? { marginLeft: 4 } : undefined}
                            />
                          </Pressable>
                        </Animated.View>
                        <Animated.View style={nextBtnAnimStyle}>
                          <Pressable
                            onPressIn={() => animatePress(nextBtnScale, 0.84)}
                            onPressOut={() => animatePress(nextBtnScale, 1)}
                            onPress={playNext}
                            style={styles.coverSideBtn}
                            accessibilityLabel={s.nextTrackA11y}
                          >
                            <Ionicons name="play-forward" size={34} color="#FFFFFF" />
                          </Pressable>
                        </Animated.View>
                      </View>
                    </View>
                  </View>
                </View>
              </GestureDetector>
            ) : (
            <>
              {/* Upper Stage wrapped in 1-pane tablet left/right 25% swipe-down zone (strictly ABOVE controlsArea!) */}
              <GestureDetector gesture={tabletSideDismissGesture}>
                <View
                  style={[
                    styles.stageDismissHost,
                    { marginHorizontal: -horizontalPad, paddingHorizontal: horizontalPad },
                  ]}
                >
                  <View
                    style={styles.stageContainer}
                    onLayout={(e) => {
                      const h = Math.round(e.nativeEvent.layout.height);
                      if (h > 88 && Math.abs(h - measuredStageH) > 2) {
                        setMeasuredStageH(h);
                      }
                    }}
                  >
                    {/* 1. Compact Header (drag area wrapped separately so ☆ and × NEVER get intercepted!) */}
                    <Animated.View
                      pointerEvents={playerTab !== 'artwork' ? 'auto' : 'none'}
                      style={[styles.compactHeaderOverlay, compactHeaderAnimStyle]}
                    >
                      <View style={styles.compactHeader}>
                        <GestureDetector gesture={headerDragDownGesture}>
                          <View style={styles.compactHeaderDragArea}>
                            <Pressable
                              onPress={() => {
                                if (Date.now() - lastDragAtRef.current < 260) return;
                                switchPlayerTab('artwork');
                              }}
                              style={{ width: 60, height: 60 }}
                              accessibilityLabel={s.expandArtworkA11y}
                            />
                            <Pressable
                              style={styles.compactMeta}
                              onPress={() => {
                                if (Date.now() - lastDragAtRef.current < 260) return;
                                switchPlayerTab('artwork');
                              }}
                            >
                              <Animated.View style={trackFadeAnimStyle}>
                                <Text style={styles.compactTitle} numberOfLines={1}>
                                  {currentTrack.title}
                                </Text>
                                <Text style={styles.compactArtist} numberOfLines={1}>
                                  {currentTrack.artist}
                                </Text>
                              </Animated.View>
                            </Pressable>
                          </View>
                        </GestureDetector>
                        <View style={styles.artworkActionBtns}>
                          <Animated.View style={favAnimStyle}>
                            <Pressable
                              style={[styles.circleBtn, isFav && styles.circleBtnActive]}
                              onPress={handleToggleFavorite}
                              hitSlop={8}
                              accessibilityLabel={s.toggleFavoriteBtnA11y}
                            >
                              <Ionicons
                                name={isFav ? 'star' : 'star-outline'}
                                size={19}
                                color={isFav ? '#0A0A0C' : '#FFFFFF'}
                              />
                            </Pressable>
                          </Animated.View>
                          <Animated.View style={closeBtnAnimStyle}>
                            <Pressable
                              style={({ pressed }) => [styles.circleBtn, pressed && { opacity: 0.72 }]}
                              onPressIn={() => animatePress(closeBtnScale, 0.88)}
                              onPressOut={() => animatePress(closeBtnScale, 1)}
                              onPress={() => onCollapseSheet()}
                              hitSlop={8}
                              accessibilityLabel={s.backToHome}
                            >
                              <Ionicons name="close" size={20} color="#FFFFFF" />
                            </Pressable>
                          </Animated.View>
                        </View>
                      </View>
                    </Animated.View>

                    {/* 2. Artwork Layer */}
                    <Animated.View
                      pointerEvents={playerTab === 'artwork' ? 'auto' : 'none'}
                      style={[styles.stageLayerFull, artworkLayerAnimStyle]}
                    >
                      <View style={styles.artworkStage}>
                        <GestureDetector gesture={artworkDragDownGesture}>
                          {useTabletStyleArtwork ? (
                            <Pressable
                              style={styles.tabletJacketCenterWrap}
                              onPress={() => {
                                if (Date.now() - lastDragAtRef.current < 260) return;
                                switchPlayerTab('lyrics');
                              }}
                              accessibilityLabel={s.showLyricsA11y}
                            />
                          ) : (
                            <Pressable
                              style={styles.artworkTapZone}
                              onPress={() => {
                                if (Date.now() - lastDragAtRef.current < 260) return;
                                switchPlayerTab('lyrics');
                              }}
                              accessibilityLabel={s.showLyricsA11y}
                            >
                              {!currentTrack.artworkUri ? (
                                <View style={styles.emptyArtworkPlaceholder}>
                                  <Ionicons
                                    name="disc-outline"
                                    size={112}
                                    color="rgba(255,255,255,0.28)"
                                  />
                                </View>
                              ) : null}
                            </Pressable>
                          )}
                        </GestureDetector>

                        <Animated.View style={[styles.artworkMetaRow, trackFadeAnimStyle]}>
                          <View style={styles.artworkMetaText}>
                            <Text style={styles.bigTitle} numberOfLines={1}>
                              {currentTrack.title}
                            </Text>
                            <Text style={styles.bigArtist} numberOfLines={1}>
                              {currentTrack.artist}
                            </Text>
                          </View>

                          <View style={styles.artworkActionBtns}>
                            <Animated.View style={favAnimStyle}>
                              <Pressable
                                style={[styles.circleBtn, isFav && styles.circleBtnActive]}
                                onPress={handleToggleFavorite}
                                hitSlop={8}
                                accessibilityLabel={s.toggleFavoriteBtnA11y}
                              >
                                <Ionicons
                                  name={isFav ? 'star' : 'star-outline'}
                                  size={19}
                                  color={isFav ? '#0A0A0C' : '#FFFFFF'}
                                />
                              </Pressable>
                            </Animated.View>
                            <Animated.View style={closeBtnAnimStyle}>
                              <Pressable
                                style={({ pressed }) => [styles.circleBtn, pressed && { opacity: 0.72 }]}
                                onPressIn={() => animatePress(closeBtnScale, 0.88)}
                                onPressOut={() => animatePress(closeBtnScale, 1)}
                                onPress={() => onCollapseSheet()}
                                hitSlop={8}
                                accessibilityLabel={s.backToHome}
                              >
                                <Ionicons name="close" size={20} color="#FFFFFF" />
                              </Pressable>
                            </Animated.View>
                          </View>
                        </Animated.View>
                      </View>
                    </Animated.View>

                    {/* 3. Synced Lyrics Layer */}
                    <Animated.View
                      pointerEvents={playerTab === 'lyrics' ? 'auto' : 'none'}
                      style={[styles.stageLayerBelowHeader, lyricsLayerAnimStyle]}
                    >
                      <SyncedLyricsView
                        lyricsState={lyricsState}
                        currentTrackId={currentTrack?.id}
                        positionRef={positionRef}
                        seekNonce={seekNonce}
                        isPlaying={isPlaying}
                        isSheetOpen={isPlayerOpen}
                        sheetProgress={sheetProgress}
                        isActiveView={isPlayerOpen && playerTab === 'lyrics'}
                        showFurigana={effectiveShowFurigana}
                        isTablet={isTablet}
                        lightweightMode={lightweightMode}
                        targetRefreshRateHz={effectiveRefreshRateHz}
                        lyricsOffsetMs={lyricsOffsetMs}
                        lyricsStatusNotice={lyricsStatusNotice}
                        toolsOpen={lyricsToolsOpen}
                        onSetToolsOpen={setLyricsToolsOpen}
                        language={language}
                        onSeekToMs={seekToMs}
                        onRefreshLyrics={refreshCurrentLyrics}
                        onRefetchAlternative={refetchAlternativeLyrics}
                        onAdjustOffsetMs={adjustLyricsOffsetMs}
                        onResetOffsetMs={resetLyricsOffsetMs}
                        onImportCustomLyrics={importCustomLyricsFromText}
                        onRevertCustomLyrics={revertCustomLyrics}
                        onClearStatusNotice={clearLyricsStatusNotice}
                      />
                    </Animated.View>

                    {/* 4. Queue / Up Next Layer */}
                    <Animated.View
                      pointerEvents={playerTab === 'queue' ? 'auto' : 'none'}
                      style={[styles.stageLayerBelowHeader, queueLayerAnimStyle]}
                    >
                      <QueueView
                        queue={queue}
                        history={history}
                        allTracks={tracks}
                        shuffle={shuffle}
                        repeatMode={repeatMode}
                        autoplay={autoplay}
                        language={language}
                        onToggleShuffle={toggleShuffle}
                        onCycleRepeat={cycleRepeatMode}
                        onToggleAutoplay={toggleAutoplay}
                        onPlayTrack={(t) => playTrack(t)}
                        onMoveItem={moveQueueItem}
                        onRemoveItem={removeQueueItem}
                        onAddTrack={addTrackToQueue}
                        onClearHistory={clearHistory}
                      />
                    </Animated.View>
                  </View>
                </View>
              </GestureDetector>

              {/* Seekbar + Transport Controls (strictly BELOW side dismiss zones!) */}
              <View style={[styles.controlsArea, useCompactSquareSplit && styles.controlsAreaCompact]}>
                <ConnectedProgressBar
                  onSeekMs={seekToMs}
                  compact={playerTab !== 'artwork' || useCompactSquareSplit}
                  accessibilityLabel={s.seekbarA11y}
                  lightweightMode={lightweightMode}
                  qualityLabel={qualityLabel}
                />

                <View style={[styles.transportRow, useCompactSquareSplit && styles.transportRowCompact]}>
                  <Animated.View style={prevBtnAnimStyle}>
                    <Pressable
                      onPressIn={() => animatePress(prevBtnScale, 0.84)}
                      onPressOut={() => animatePress(prevBtnScale, 1)}
                      onPress={playPrevious}
                      style={[styles.transportBtn, useCompactSquareSplit && styles.transportBtnCompact]}
                      accessibilityLabel={s.prevTrackA11y}
                    >
                      <Ionicons name="play-back" size={useCompactSquareSplit ? 29 : 34} color="#FFFFFF" />
                    </Pressable>
                  </Animated.View>

                  <Animated.View style={playBtnAnimStyle}>
                    <Pressable
                      onPressIn={() => animatePress(playBtnScale, 0.86)}
                      onPressOut={() => animatePress(playBtnScale, 1)}
                      onPress={togglePlayPause}
                      style={[styles.playPauseBtn, useCompactSquareSplit && styles.playPauseBtnCompact]}
                      accessibilityLabel={isPlaying ? s.pauseA11y : s.playA11y}
                    >
                      <Ionicons
                        name={isPlaying ? 'pause' : 'play'}
                        size={useCompactSquareSplit ? 36 : 42}
                        color="#FFFFFF"
                        style={!isPlaying ? { marginLeft: 4 } : undefined}
                      />
                    </Pressable>
                  </Animated.View>

                  <Animated.View style={nextBtnAnimStyle}>
                    <Pressable
                      onPressIn={() => animatePress(nextBtnScale, 0.84)}
                      onPressOut={() => animatePress(nextBtnScale, 1)}
                      onPress={playNext}
                      style={[styles.transportBtn, useCompactSquareSplit && styles.transportBtnCompact]}
                      accessibilityLabel={s.nextTrackA11y}
                    >
                      <Ionicons name="play-forward" size={useCompactSquareSplit ? 29 : 34} color="#FFFFFF" />
                    </Pressable>
                  </Animated.View>
                </View>

                <View style={styles.bottomModeRow}>
                  <Animated.View style={modeLyricsAnimStyle}>
                    <Pressable
                      onPress={() => {
                        pulsePop(modeLyricsScale);
                        switchPlayerTab(playerTab === 'lyrics' ? 'artwork' : 'lyrics');
                      }}
                      style={[
                        styles.modeBtn,
                        playerTab === 'lyrics' && styles.modeBtnActive,
                      ]}
                      accessibilityLabel={s.toggleLyricsA11y}
                      accessibilityState={{ selected: playerTab === 'lyrics' }}
                    >
                      <Ionicons
                        name="chatbox-ellipses"
                        size={22}
                        color={
                          playerTab === 'lyrics' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                        }
                      />
                    </Pressable>
                  </Animated.View>

                  {showKanaControls ? (
                    <Animated.View style={modeKanaAnimStyle}>
                      <Pressable
                        onPress={() => {
                          pulsePop(modeKanaScale);
                          toggleFurigana();
                        }}
                        style={[
                          styles.modeBtn,
                          showFurigana && styles.modeBtnActive,
                        ]}
                        accessibilityLabel={s.toggleFuriganaA11y}
                        accessibilityState={{ selected: showFurigana }}
                      >
                        <Text
                          style={[
                            styles.kanaBtnText,
                            {
                              color: showFurigana
                                ? '#0A0A0C'
                                : 'rgba(255,255,255,0.82)',
                            },
                          ]}
                        >
                          {s.kanaLabel}
                        </Text>
                      </Pressable>
                    </Animated.View>
                  ) : null}

                  <Animated.View style={modeRepeatAnimStyle}>
                    <Pressable
                      onPress={() => {
                        pulsePop(modeRepeatScale);
                        cycleRepeatMode();
                      }}
                      style={[
                        styles.modeBtn,
                        repeatMode !== 'off' && styles.modeBtnActive,
                      ]}
                      accessibilityLabel={
                        repeatMode === 'off'
                          ? s.repeatOffA11y
                          : repeatMode === 'all'
                            ? s.repeatAllA11y
                            : s.repeatOneA11y
                      }
                    >
                      <View style={styles.repeatIconWrap}>
                        <Ionicons
                          name="repeat"
                          size={22}
                          color={
                            repeatMode !== 'off' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                          }
                        />
                        {repeatMode === 'one' ? (
                          <View style={styles.repeatOneBadge}>
                            <Text style={styles.repeatOneBadgeText}>1</Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>
                  </Animated.View>

                  <Animated.View style={modeToolsAnimStyle}>
                    <Pressable
                      onPress={() => {
                        pulsePop(modeToolsScale);
                        clearLyricsStatusNotice();
                        setLyricsToolsOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.modeBtn,
                        lyricsOffsetMs !== 0 && styles.modeBtnActive,
                        pressed && { opacity: 0.72 },
                      ]}
                      accessibilityLabel={s.lyricsToolsA11y}
                    >
                      <Ionicons
                        name="options-outline"
                        size={21}
                        color={lyricsOffsetMs !== 0 ? '#0A0A0C' : 'rgba(255,255,255,0.82)'}
                      />
                    </Pressable>
                  </Animated.View>

                  <Animated.View style={modeQueueAnimStyle}>
                    <Pressable
                      onPress={() => {
                        pulsePop(modeQueueScale);
                        switchPlayerTab(playerTab === 'queue' ? 'artwork' : 'queue');
                      }}
                      style={[
                        styles.modeBtn,
                        playerTab === 'queue' && styles.modeBtnActive,
                      ]}
                      accessibilityLabel={s.toggleQueueA11y}
                      accessibilityState={{ selected: playerTab === 'queue' }}
                    >
                      <Ionicons
                        name="list"
                        size={23}
                        color={
                          playerTab === 'queue' ? '#0A0A0C' : 'rgba(255,255,255,0.82)'
                        }
                      />
                    </Pressable>
                  </Animated.View>
                </View>
                <View style={styles.outputRouteRow}>
                  <Ionicons
                    name={audioOutputIconName}
                    size={12}
                    color="rgba(255,255,255,0.68)"
                  />
                  <Text style={styles.outputRouteText} numberOfLines={1}>
                    {audioOutputLabel}
                  </Text>
                </View>
              </View>
            </>
            )}
          </SafeAreaView>
          </Animated.View>
        </Animated.View>
        </GestureDetector>

        {/* Single shared jacket image strictly INSIDE `modalContainer` (overflow: 'hidden'):
            always clipped inside the expanding rounded card across all 4 directions! */}
        <Animated.View
          collapsable={false}
          pointerEvents={useCompactSquareSplit && isPlayerOpen ? 'none' : 'auto'}
          style={[
            styles.sharedArtworkFloat,
            {
              width: floatingBaseSize,
              height: floatingBaseSize,
              borderRadius: isTablet ? 22 : 24,
            },
            sharedArtStyle,
          ]}
        >
          <Animated.View style={[styles.flexFill, trackSwipeOnlyStyle, trackFadeAnimStyle]}>
          <GestureDetector gesture={jacketCombinedGesture}>
            <Pressable
              onPress={() => {
                if (Date.now() - lastDragAtRef.current < 260) return;
                if (!isPlayerOpen) {
                  onExpandSheet(undefined);
                } else if (useSplitLayout) {
                  switchPlayerTab(playerTab === 'queue' ? 'lyrics' : 'queue');
                } else if (playerTab === 'artwork') {
                  switchPlayerTab('lyrics');
                } else {
                  switchPlayerTab('artwork');
                }
              }}
              style={({ pressed }) => [pressed && { opacity: 0.88 }]}
              accessibilityLabel={
                !isPlayerOpen
                  ? s.openPlayerA11y
                  : useSplitLayout
                    ? playerTab === 'queue'
                      ? s.showLyricsA11y
                      : s.toggleQueueA11y
                    : playerTab === 'artwork'
                      ? s.showLyricsA11y
                      : s.expandArtworkA11y
              }
            >
              <ArtworkTile
                uri={currentTrack.artworkUri}
                palette={currentTrack.palette}
                size={floatingBaseSize}
                borderRadius={0}
              />
            </Pressable>
          </GestureDetector>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 20,
    overflow: 'hidden',
  },
  miniBarInside: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    zIndex: 12,
  },
  modalContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
    zIndex: 18,
  },
  fixedBackdropWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  sharedArtworkFloat: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 25,
  },

  fullChromeWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 15,
  },
  flexFill: {
    flex: 1,
  },
  miniProgressBg: {
    height: 2,
    width: '100%',
    overflow: 'hidden',
  },
  miniProgressFill: {
    height: '100%',
  },
  miniRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  miniRowTablet: {
    paddingLeft: 18,
    paddingRight: 12,
    gap: 0,
  },
  miniTabletLeft: {
    flex: 2,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingRight: 12,
  },
  miniTabletRightControls: {
    width: '33.33%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  miniTabletIconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniMeta: {
    flex: 1,
    minWidth: 0,
  },
  miniTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  miniTitleTablet: {
    fontSize: 15.5,
    fontWeight: '800',
  },
  miniSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  miniArtist: {
    fontSize: 12,
    fontWeight: '500',
    flexShrink: 1,
  },
  miniArtistTablet: {
    fontSize: 13,
    fontWeight: '500',
    flexShrink: 1,
  },
  miniSyncTag: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  miniSyncTagText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  miniIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    paddingBottom: 8,
  },
  stageDismissHost: {
    flex: 1,
  },
  stageContainer: {
    flex: 1,
    position: 'relative',
  },
  compactHeaderOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  compactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 10,
  },
  compactHeaderDragArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    minWidth: 0,
  },
  emptyArtworkPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 24,
  },
  compactMeta: {
    flex: 1,
    minWidth: 0,
  },
  compactTitle: {
    color: '#FFFFFF',
    fontSize: 18.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  compactArtist: {
    color: 'rgba(255,255,255,0.74)',
    fontSize: 14.5,
    fontWeight: '500',
    marginTop: 2,
  },
  stageLayerFull: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 4,
  },
  stageLayerBelowHeader: {
    position: 'absolute',
    top: COMPACT_HEADER_CLEARANCE,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 6,
  },
  artworkStage: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: 10,
  },
  compactSplitArtworkStage: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 8,
  },
  compactSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  compactSplitMetaCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 12,
  },
  compactSplitMetaPress: {
    gap: 4,
  },
  compactSplitTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
    lineHeight: 24,
  },
  compactSplitArtist: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 14.5,
    fontWeight: '600',
  },
  compactSplitActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  controlsAreaCompact: {
    paddingTop: 4,
    gap: 6,
  },
  transportRowCompact: {
    paddingVertical: 2,
  },
  transportBtnCompact: {
    width: 48,
    height: 48,
  },
  playPauseBtnCompact: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  artworkTapZone: {
    flex: 1,
    width: '100%',
  },
  tabletJacketCenterWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 14,
    paddingBottom: 12,
  },
  artworkMetaRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 6,
  },
  artworkMetaText: {
    flex: 1,
    minWidth: 0,
  },
  bigTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  bigArtist: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 3,
  },
  artworkActionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  controlsArea: {
    paddingTop: 8,
    gap: 10,
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingVertical: 4,
  },
  transportBtn: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPauseBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 4,
    paddingBottom: 4,
  },
  modeBtn: {
    width: 46,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeBtnActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
  },
  kanaBtnText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  repeatIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  repeatOneBadge: {
    position: 'absolute',
    top: -4,
    right: -7,
    minWidth: 13,
    height: 13,
    borderRadius: 6.5,
    backgroundColor: '#0A0A0C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  repeatOneBadgeText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '800',
    lineHeight: 11,
  },
  splitRoot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  splitHalfCol: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    justifyContent: 'space-between',
  },
  splitJacketSlot: {
    width: '100%',
  },
  splitLowerBlock: {
    gap: 10,
  },
  splitMetaBelowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  splitHeaderMeta: {
    flex: 1,
    minWidth: 0,
  },
  splitTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  splitArtist: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 15,
    fontWeight: '600',
    marginTop: 2,
  },
  splitControlsArea: {
    gap: 6,
  },
  splitRightPane: {
    position: 'relative',
  },
  splitRightInner: {
    position: 'absolute',
    top: 8,
    bottom: 0,
  },
  coverScreenRoot: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  coverContentWrap: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    zIndex: 4,
  },
  coverOutputRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 12,
  },
  coverOutputIcon: {
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  outputRouteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 2,
    paddingHorizontal: 12,
  },
  outputRouteText: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.1,
    flexShrink: 1,
  },
  coverBgImage: {
    width: '100%',
    height: '100%',
  },
  coverDarkScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.34)',
  },
  coverTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 4,
  },
  coverDeviceLabel: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  coverCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  coverCenterMeta: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 6,
    zIndex: 4,
  },
  coverTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: -0.4,
    textShadowColor: 'rgba(0,0,0,0.52)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  coverArtist: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  coverBottomArea: {
    gap: 10,
    zIndex: 4,
  },
  coverSeekWrapper: {
    width: '100%',
  },
  coverSeekHitArea: {
    paddingVertical: 10,
    justifyContent: 'center',
  },
  coverSeekTrackHost: {
    width: '100%',
    height: 22,
    justifyContent: 'center',
    position: 'relative',
  },
  coverSeekTrack: {
    width: '100%',
    height: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  coverSeekFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  coverSeekKnob: {
    position: 'absolute',
    left: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  coverTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  coverTimeText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  coverTransportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 32,
  },
  coverSideBtn: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverPlayCircleBtn: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
