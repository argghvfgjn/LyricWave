import React from 'react';
import {
  Platform,
  requireNativeComponent,
  StyleProp,
  UIManager,
  View,
  ViewStyle,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';

interface NativeKanaRevealProps {
  revealActive: boolean;
  slideOffsetDp: number;
  durationMs: number;
  animated: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

let cachedNativeComp: React.ComponentType<NativeKanaRevealProps> | null | undefined;

function getNativeKanaRevealComponent(): React.ComponentType<NativeKanaRevealProps> | null {
  if (Platform.OS !== 'android') return null;
  if (cachedNativeComp !== undefined) return cachedNativeComp;
  try {
    const hasCfg = (UIManager as any).hasViewManagerConfig?.('LyricWaveKanaReveal');
    const cfg = hasCfg || UIManager.getViewManagerConfig?.('LyricWaveKanaReveal');
    if (cfg) {
      cachedNativeComp = requireNativeComponent<NativeKanaRevealProps>('LyricWaveKanaReveal');
      return cachedNativeComp;
    }
  } catch {
    // Fallback cleanly to Reanimated if native view manager is unavailable (e.g. OTA / older binary)
  }
  cachedNativeComp = null;
  return null;
}

interface LyricWaveKanaRevealProps {
  revealActive: boolean;
  animated: boolean;
  slideOffsetDp?: number;
  durationMs?: number;
  kanaProgress: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

function ReanimatedFallbackReveal({
  slideOffsetDp,
  kanaProgress,
  style,
  children,
}: {
  slideOffsetDp: number;
  kanaProgress: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const animStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(kanaProgress.value, [0, 0.2, 1], [0, 0.6, 1], Extrapolation.CLAMP),
      transform: [
        {
          translateY: interpolate(
            kanaProgress.value,
            [0, 1],
            [-slideOffsetDp, 0],
            Extrapolation.CLAMP
          ),
        },
      ],
    }),
    [slideOffsetDp]
  );

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}

/**
 * Fabric-safe katakana reveal wrapper:
 * - Lightweight mode (`animated={false}`): plain instant snap View (0ms animation overhead).
 * - Standard mode on Android: native Kotlin `LyricWaveKanaReveal` ViewGroup (`ValueAnimator`).
 * - Web / iOS / older binaries: Reanimated UI-thread fallback with matching curve.
 */
export function LyricWaveKanaReveal({
  revealActive,
  animated,
  slideOffsetDp = 8,
  durationMs = 220,
  kanaProgress,
  style,
  children,
}: LyricWaveKanaRevealProps) {
  if (!animated) {
    return <View style={style}>{children}</View>;
  }

  const NativeComp = getNativeKanaRevealComponent();
  if (NativeComp) {
    return (
      <NativeComp
        revealActive={revealActive}
        slideOffsetDp={slideOffsetDp}
        durationMs={durationMs}
        animated={true}
        style={style}
      >
        {children}
      </NativeComp>
    );
  }

  return (
    <ReanimatedFallbackReveal
      slideOffsetDp={slideOffsetDp}
      kanaProgress={kanaProgress}
      style={style}
    >
      {children}
    </ReanimatedFallbackReveal>
  );
}
