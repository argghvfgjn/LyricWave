import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

interface ProgressBarProps {
  positionMs: number;
  durationMs: number;
  onSeekMs: (ms: number) => void;
  compact?: boolean;
  accessibilityLabel?: string;
  lightweightMode?: boolean;
  qualityLabel?: string | null;
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

/**
 * 120Hz Reanimated seekbar (zero `useNativeDriver: false` height relayout):
 * - Continuously tracks finger/pointer movement via `moveX` vs `measureInWindow`
 * - Scales track vertically via pure GPU `scaleY` and enlarges thumb via GPU `scale`
 * - Commits `onSeekMs` strictly on release (never on cancel/terminate!)
 */
export function ProgressBar({
  positionMs,
  durationMs,
  onSeekMs,
  compact = false,
  accessibilityLabel = 'Seek bar',
  lightweightMode = false,
  qualityLabel = null,
}: ProgressBarProps) {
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
  const scrubP = useSharedValue(0);
  const qualityPillP = useSharedValue(qualityLabel ? 1 : 0);

  useEffect(() => {
    if (!qualityLabel) {
      cancelAnimation(qualityPillP);
      qualityPillP.value = 0;
      return;
    }
    cancelAnimation(qualityPillP);
    qualityPillP.value = 0;
    qualityPillP.value = withTiming(1, {
      duration: lightweightMode ? 110 : 200,
      easing: Easing.out(Easing.cubic),
    });
  }, [qualityLabel, lightweightMode, qualityPillP]);

  const qualityPillAnimStyle = useAnimatedStyle(() => ({
    opacity: qualityPillP.value,
    transform: [{ scale: 0.9 + qualityPillP.value * 0.1 }],
  }));

  useEffect(() => {
    cancelAnimation(scrubP);
    scrubP.value = withTiming(isScrubbing ? 1 : 0, {
      duration: lightweightMode ? 90 : 150,
      easing: Easing.bezier(0.16, 1, 0.3, 1),
    });
  }, [isScrubbing, lightweightMode, scrubP]);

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
          const frac =
            Number.isFinite(locX) && locX >= -12 && locX <= width + 12
              ? clampFraction(locX / width)
              : clampFraction((pageX - barPageXRef.current) / width);

          isScrubbingRef.current = true;
          scrubFractionRef.current = frac;
          setIsScrubbing(true);
          setScrubFraction(frac);
        },
        onPanResponderMove: (_evt, gestureState) => {
          if (!isScrubbingRef.current) return;
          const width = Math.max(1, barWidthRef.current);
          const frac = clampFraction((gestureState.moveX - barPageXRef.current) / width);
          scrubFractionRef.current = frac;
          setScrubFraction(frac);
        },
        onPanResponderRelease: () => {
          const finalMs = Math.round(scrubFractionRef.current * safeDurationRef.current);
          isScrubbingRef.current = false;
          setIsScrubbing(false);
          onSeekMsRef.current(finalMs);
        },
        onPanResponderTerminate: () => {
          // Cancel cleanly without firing an unintended seek when gesture is interrupted
          isScrubbingRef.current = false;
          setIsScrubbing(false);
        },
      }),
    []
  );

  const safeDuration = Math.max(1000, durationMs);
  const currentFraction = isScrubbing
    ? scrubFraction
    : clampFraction(positionMs / safeDuration);

  const displayPosMs = isScrubbing ? Math.round(scrubFraction * safeDuration) : positionMs;
  const remainingMs = Math.max(0, safeDuration - displayPosMs);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.max(1, e.nativeEvent.layout.width);
    barWidthRef.current = w;
    if (Math.abs(w - trackW) > 0.5) {
      setTrackW(w);
    }
    measureBar();
  };

  void compact;
  const trackAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 + scrubP.value * 0.72 }],
  }));

  const knobScaleStyle = useAnimatedStyle(() => ({
    opacity: 0.88 + scrubP.value * 0.12,
    transform: [{ scale: 0.82 + scrubP.value * 0.5 }],
  }));

  const fillTranslateX = trackW > 0 ? -(trackW * (1 - currentFraction)) / 2 : 0;
  const knobTranslateX = trackW > 0 ? currentFraction * trackW - 7 : -7;

  return (
    <View style={styles.wrapper}>
      <View
        ref={containerRef}
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={styles.hitArea}
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
      >
        <View pointerEvents="none" style={styles.trackHost}>
          <Animated.View style={[styles.track, trackAnimStyle]}>
            {trackW > 0 ? (
              <View
                style={[
                  styles.fill,
                  {
                    width: trackW,
                    backgroundColor: isScrubbing
                      ? '#FFFFFF'
                      : 'rgba(255, 255, 255, 0.88)',
                    transform: [{ translateX: fillTranslateX }, { scaleX: currentFraction }],
                  },
                ]}
              />
            ) : null}
          </Animated.View>
          {trackW > 0 ? (
            <View
              style={[
                styles.knobPos,
                { transform: [{ translateX: knobTranslateX }] },
              ]}
            >
              <Animated.View style={[styles.knob, knobScaleStyle]} />
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.timeRow}>
        <Text style={[styles.timeText, styles.timeLeft, isScrubbing && styles.timeTextActive]}>
          {formatTimeMs(displayPosMs)}
        </Text>
        {qualityLabel ? (
          <Animated.View style={[styles.qualityPill, qualityPillAnimStyle]}>
            <View style={styles.qualityWaveIcon} pointerEvents="none">
              <View style={[styles.qualityWaveBar, styles.qualityWaveShort]} />
              <View style={[styles.qualityWaveBar, styles.qualityWaveTall]} />
              <View style={[styles.qualityWaveBar, styles.qualityWaveMid]} />
            </View>
            <Text style={styles.qualityLabelText} numberOfLines={1}>
              {qualityLabel}
            </Text>
          </Animated.View>
        ) : null}
        <Text style={[styles.timeText, styles.timeRight, isScrubbing && styles.timeTextActive]}>
          -{formatTimeMs(remainingMs)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    userSelect: 'none' as any,
  },
  hitArea: {
    paddingVertical: 14,
    justifyContent: 'center',
  },
  trackHost: {
    width: '100%',
    height: 14,
    justifyContent: 'center',
    position: 'relative',
  },
  track: {
    width: '100%',
    height: 5.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
  knobPos: {
    position: 'absolute',
    left: 0,
  },
  knob: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 1 },
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 0,
  },
  timeText: {
    color: 'rgba(255, 255, 255, 0.62)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  timeLeft: {
    flex: 1,
    textAlign: 'left',
  },
  timeRight: {
    flex: 1,
    textAlign: 'right',
  },
  qualityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3.5,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  qualityWaveIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1.2,
    height: 9,
  },
  qualityWaveBar: {
    width: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
  qualityWaveShort: {
    height: 4,
  },
  qualityWaveTall: {
    height: 8.5,
  },
  qualityWaveMid: {
    height: 5.5,
  },
  qualityLabelText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.80)',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  timeTextActive: {
    color: '#FFFFFF',
  },
});
