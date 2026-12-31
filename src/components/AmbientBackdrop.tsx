import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  getNativeDynamicBackdropComponent,
  LyricWaveDynamicBackdrop,
} from '../native/LyricWaveDynamicBackdrop';
import { computeCenterSquareBackdropBox } from '../utils/backdropLayout';
import { hexToRgba } from './uiMath';

interface AmbientBackdropProps {
  artworkUri?: string;
  palette: [string, string, string];
  intensity?: 'normal' | 'lyrics';
  /** Pause subtle breathing while collapsed, covered by opaque Artwork, or in lightweight mode */
  active?: boolean;
  /** Disable motion completely (GPU-cheapest for 2-pane tablets & lightweight mode) */
  staticMode?: boolean;
  /** Use lighter blur radius when lightweight mode is enabled */
  lightweightMode?: boolean;
  /** Opt-in Beta dynamic color-extracted gradient backdrop (default false) */
  dynamicBackdropBeta?: boolean;
  /** True on tablets / wide screens so default static blur uses strong blur on tablet & normal blur on phone */
  isTablet?: boolean;
  /** Crop landscape/pillarboxed images to their center square across 100% tablet width */
  cropCenterSquare?: boolean;
  /** Stronger frosted-glass blur & scrim for Galaxy Flip / 1:1 compact split screens */
  frosted?: boolean;
  containerWidth?: number;
  containerHeight?: number;
}

/**
 * Full-bleed blurred ambient backdrop (120Hz/144Hz-safe, ZERO lateral shifting).
 * - On tablet 2-pane mode (`cropCenterSquare`), measures the image's natural aspect
 *   ratio via `onLoad` and explicitly sizes the `<Image>` so ONLY the center square
 *   crops across the full tablet width — eliminating pillarbox bars from 16:9
 *   thumbnails AND preventing Android `blurRadius` cover-scaling quirks.
 * - On phones / 1-pane mode, keeps the exact original cover layout untouched.
 */
export const AmbientBackdrop = React.memo(function AmbientBackdrop({
  artworkUri,
  palette,
  intensity = 'normal',
  active = true,
  staticMode = false,
  lightweightMode = false,
  dynamicBackdropBeta = false,
  isTablet = false,
  cropCenterSquare = false,
  frosted = false,
  containerWidth = 0,
  containerHeight = 0,
}: AmbientBackdropProps) {
  const breathe = useSharedValue(0);
  const [measuredBox, setMeasuredBox] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [sourceSize, setSourceSize] = useState<{
    uri: string;
    w: number;
    h: number;
  } | null>(null);

  useEffect(() => {
    setSourceSize((prev) => (prev && prev.uri === artworkUri ? prev : null));
  }, [artworkUri]);

  useEffect(() => {
    cancelAnimation(breathe);
    if (!active || staticMode || !dynamicBackdropBeta || !artworkUri) {
      // Smoothly return to neutral center scale instead of freezing mid-offset
      breathe.value = withTiming(0, {
        duration: 320,
        easing: Easing.out(Easing.cubic),
      });
      return;
    }
    breathe.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 16000, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 16000, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
    return () => {
      cancelAnimation(breathe);
    };
  }, [active, staticMode, dynamicBackdropBeta, artworkUri, breathe]);

  const backdropScaleStyle = useAnimatedStyle(() => {
    // When center-square box already bakes in overscan, keep resting scale at 1.0
    const baseScale = cropCenterSquare ? 1.0 : 1.24;
    const s = baseScale + breathe.value * 0.04;
    return {
      transform: [{ scale: s }],
    };
  }, [cropCenterSquare]);

  const isLyrics = intensity === 'lyrics';
  // Default background is IDENTICAL whether lightweightMode is ON or OFF:
  // - Tablet: strong smooth blur (matches user-preferred tablet look)
  // - Phone: original normal blur
  const useStrongTabletBlur = isTablet || cropCenterSquare;
  const iosBlur = frosted ? 96 : useStrongTabletBlur ? 116 : 70;
  // Keep Android blurRadius strictly constant across tab switches so switching
  // Artwork <-> Lyrics NEVER triggers a full-screen Fresco bitmap re-blur!
  const androidBlur = frosted ? 36 : useStrongTabletBlur ? 58 : 24;
  const webFilter = frosted
    ? 'blur(78px) saturate(1.48) brightness(0.84)'
    : useStrongTabletBlur
      ? 'blur(92px) saturate(1.42) brightness(0.86)'
      : 'blur(60px) saturate(1.80) brightness(0.92)';

  const useKotlinDynamic = dynamicBackdropBeta && getNativeDynamicBackdropComponent() !== null;
  const useWebDynamicGradient = dynamicBackdropBeta && Platform.OS === 'web';
  const fallbackPaletteCsv = `${palette[0]},${palette[1]},${palette[2]}`;
  const dimAmount = frosted ? 0.24 : isLyrics ? 0.16 : 0.10;
  void lightweightMode;

  const effectiveW = containerWidth > 0 ? containerWidth : measuredBox.w;
  const effectiveH = containerHeight > 0 ? containerHeight : measuredBox.h;
  const currentSource = sourceSize && sourceSize.uri === artworkUri ? sourceSize : null;
  const croppedBox =
    cropCenterSquare && effectiveW > 0 && effectiveH > 0
      ? computeCenterSquareBackdropBox({
          viewWidth: effectiveW,
          viewHeight: effectiveH,
          sourceWidth: currentSource?.w,
          sourceHeight: currentSource?.h,
          overscan: 1.12,
        })
      : null;

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.baseDark]}
      pointerEvents="none"
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (Math.abs(width - measuredBox.w) > 1 || Math.abs(height - measuredBox.h) > 1) {
          setMeasuredBox({ w: width, h: height });
        }
      }}
    >
      {useKotlinDynamic ? (
        <LyricWaveDynamicBackdrop
          artworkUri={artworkUri}
          fallbackPaletteCsv={fallbackPaletteCsv}
          active={active && !staticMode}
          dimAmount={dimAmount}
          style={StyleSheet.absoluteFill}
        />
      ) : useWebDynamicGradient ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: palette[2],
              backgroundImage: `radial-gradient(circle at 14% 18%, ${hexToRgba(palette[0], 0.92)} 0%, transparent 48%), radial-gradient(circle at 86% 24%, ${hexToRgba(palette[1], 0.88)} 0%, transparent 46%), radial-gradient(circle at 20% 84%, ${hexToRgba(palette[1], 0.78)} 0%, transparent 48%), radial-gradient(circle at 84% 78%, ${hexToRgba(palette[0], 0.76)} 0%, transparent 46%)`,
            } as any,
          ]}
        >
          <LinearGradient
            colors={
              frosted
                ? ['rgba(20,22,28,0.34)', 'rgba(18,20,26,0.38)', 'rgba(12,14,18,0.52)']
                : ['rgba(0,0,0,0.18)', 'rgba(0,0,0,0.24)', 'rgba(0,0,0,0.42)']
            }
            locations={[0, 0.5, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : !artworkUri ? (
        <LinearGradient
          colors={[palette[0], palette[1], palette[2]]}
          locations={[0, 0.55, 1]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <Animated.View
          collapsable={false}
          style={[
            StyleSheet.absoluteFill,
            styles.imageAnchor,
            { opacity: isLyrics ? 0.9 : 0.95 },
            backdropScaleStyle,
          ]}
        >
          <Image
            key={artworkUri}
            source={{ uri: artworkUri }}
            onLoad={(e) => {
              const src = e.nativeEvent?.source;
              if (src && src.width > 0 && src.height > 0) {
                setSourceSize({ uri: artworkUri, w: src.width, h: src.height });
              }
            }}
            style={[
              croppedBox
                ? {
                    position: 'absolute',
                    left: croppedBox.left,
                    top: croppedBox.top,
                    width: croppedBox.width,
                    height: croppedBox.height,
                  }
                : StyleSheet.absoluteFill,
              Platform.OS === 'web' ? ({ filter: webFilter } as any) : undefined,
            ]}
            blurRadius={Platform.OS === 'ios' ? iosBlur : androidBlur}
            resizeMode="cover"
            fadeDuration={0}
          />
        </Animated.View>
      )}

      {/* Clean neutral dark / frosted-glass scrim for crisp white lyric & jacket contrast */}
      {!useKotlinDynamic && !useWebDynamicGradient ? (
        <LinearGradient
          colors={
            frosted
              ? ['rgba(20,22,28,0.42)', 'rgba(18,20,26,0.48)', 'rgba(12,14,18,0.62)']
              : isLyrics
                ? ['rgba(0,0,0,0.34)', 'rgba(0,0,0,0.40)', 'rgba(0,0,0,0.56)']
                : ['rgba(0,0,0,0.20)', 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0.52)']
          }
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {frosted ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.frostedVeil]}
        />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  baseDark: {
    backgroundColor: '#0E0E10',
    overflow: 'hidden',
  },
  imageAnchor: {
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  frostedVeil: {
    backgroundColor: 'rgba(255, 255, 255, 0.055)',
  },
});
