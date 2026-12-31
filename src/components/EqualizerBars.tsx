import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

interface EqualizerBarsProps {
  isPlaying: boolean;
  color: string;
  size?: number;
  /** Pause infinite Reanimated loops when hidden under NowPlayingModal or in lightweight mode */
  active?: boolean;
  playingA11y?: string;
  pausedA11y?: string;
}

const PAUSED_LEVEL = 0.36;
const STATIC_PLAY_1 = 0.56;
const STATIC_PLAY_2 = 0.94;
const STATIC_PLAY_3 = 0.68;

/**
 * Three-bar vertical wave indicator running on the UI thread via Reanimated:
 * - While playing & active: three vertically centered bars wave smoothly with staggered phases.
 * - While offscreen / lightweight mode: cancels infinite loops immediately and renders crisp static bars.
 * - While paused: settles cleanly into three centered flat, low static bars.
 */
export const EqualizerBars = React.memo(function EqualizerBars({
  isPlaying,
  color,
  size = 12,
  active = true,
  playingA11y = 'Playing',
  pausedA11y = 'Paused',
}: EqualizerBarsProps) {
  const shouldAnimate = isPlaying && active;
  const bar1 = useSharedValue(isPlaying ? STATIC_PLAY_1 : PAUSED_LEVEL);
  const bar2 = useSharedValue(isPlaying ? STATIC_PLAY_2 : PAUSED_LEVEL);
  const bar3 = useSharedValue(isPlaying ? STATIC_PLAY_3 : PAUSED_LEVEL);

  useEffect(() => {
    if (shouldAnimate) {
      const ease = Easing.inOut(Easing.sin);

      bar1.value = withRepeat(
        withSequence(
          withTiming(0.95, { duration: 360, easing: ease }),
          withTiming(0.38, { duration: 320, easing: ease }),
          withTiming(0.8, { duration: 280, easing: ease }),
          withTiming(0.34, { duration: 340, easing: ease })
        ),
        -1,
        false
      );

      bar2.value = withRepeat(
        withSequence(
          withTiming(0.45, { duration: 260, easing: ease }),
          withTiming(1.0, { duration: 340, easing: ease }),
          withTiming(0.36, { duration: 300, easing: ease }),
          withTiming(0.88, { duration: 320, easing: ease })
        ),
        -1,
        false
      );

      bar3.value = withRepeat(
        withSequence(
          withTiming(0.74, { duration: 300, easing: ease }),
          withTiming(0.35, { duration: 340, easing: ease }),
          withTiming(0.96, { duration: 360, easing: ease }),
          withTiming(0.42, { duration: 280, easing: ease })
        ),
        -1,
        false
      );
    } else {
      cancelAnimation(bar1);
      cancelAnimation(bar2);
      cancelAnimation(bar3);
      if (isPlaying) {
        bar1.value = STATIC_PLAY_1;
        bar2.value = STATIC_PLAY_2;
        bar3.value = STATIC_PLAY_3;
      } else if (active) {
        bar1.value = withTiming(PAUSED_LEVEL, { duration: 160, easing: Easing.out(Easing.quad) });
        bar2.value = withTiming(PAUSED_LEVEL, { duration: 160, easing: Easing.out(Easing.quad) });
        bar3.value = withTiming(PAUSED_LEVEL, { duration: 160, easing: Easing.out(Easing.quad) });
      } else {
        bar1.value = PAUSED_LEVEL;
        bar2.value = PAUSED_LEVEL;
        bar3.value = PAUSED_LEVEL;
      }
    }

    return () => {
      cancelAnimation(bar1);
      cancelAnimation(bar2);
      cancelAnimation(bar3);
    };
  }, [shouldAnimate, isPlaying, active, bar1, bar2, bar3]);

  const barWidth = Math.max(2, Math.round(size * 0.22));
  const barRadius = barWidth / 2;
  const barGap = Math.max(1.5, Math.round(size * 0.16));

  const style1 = useAnimatedStyle(() => ({
    transform: [{ scaleY: bar1.value }],
  }));

  const style2 = useAnimatedStyle(() => ({
    transform: [{ scaleY: bar2.value }],
  }));

  const style3 = useAnimatedStyle(() => ({
    transform: [{ scaleY: bar3.value }],
  }));

  const baseBarStyle = {
    width: barWidth,
    height: size,
    borderRadius: barRadius,
    backgroundColor: color,
  };

  return (
    <View
      style={[styles.container, { height: size, gap: barGap }]}
      accessibilityLabel={isPlaying ? playingA11y : pausedA11y}
    >
      <Animated.View style={[baseBarStyle, style1]} />
      <Animated.View style={[baseBarStyle, style2]} />
      <Animated.View style={[baseBarStyle, style3]} />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
