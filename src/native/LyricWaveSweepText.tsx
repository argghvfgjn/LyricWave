import React from 'react';
import {
  Platform,
  requireNativeComponent,
  StyleProp,
  StyleSheet,
  Text,
  UIManager,
  View,
  ViewStyle,
} from 'react-native';

export interface NativeSweepTextProps {
  text: string;
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  letterSpacing: number;
  baseAlpha: number;
  featherRatio: number;
  startMs: number;
  endMs: number;
  anchorPosMs: number;
  anchorWallMs: number;
  isPlaying: boolean;
  isLineActive: boolean;
  fadeOutMs: number;
  syncNonce: number;
  style?: StyleProp<ViewStyle>;
}

let cachedNativeComp: React.ComponentType<NativeSweepTextProps> | null | undefined;

export function getNativeSweepTextComponent(): React.ComponentType<NativeSweepTextProps> | null {
  if (Platform.OS !== 'android') return null;
  if (cachedNativeComp !== undefined) return cachedNativeComp;
  try {
    const hasCfg = (UIManager as any).hasViewManagerConfig?.('LyricWaveSweepText');
    const cfg = hasCfg || UIManager.getViewManagerConfig?.('LyricWaveSweepText');
    if (cfg) {
      cachedNativeComp = requireNativeComponent<NativeSweepTextProps>('LyricWaveSweepText');
      return cachedNativeComp;
    }
  } catch {
    // Fallback cleanly to JS/Web sweep when native view manager is absent (Web/iOS/older binary)
  }
  cachedNativeComp = null;
  return null;
}

export const isNativeSweepTextAvailable: boolean = getNativeSweepTextComponent() !== null;

interface LyricWaveSweepTextProps {
  text: string;
  textStyle: any;
  wrapStyle?: StyleProp<ViewStyle>;
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  letterSpacing: number;
  baseAlpha: number;
  featherRatio?: number;
  startMs: number;
  endMs: number;
  anchorPosMs: number;
  anchorWallMs: number;
  isPlaying: boolean;
  isLineActive: boolean;
  fadeOutMs?: number;
  syncNonce: number;
}

/**
 * Single-pass Kotlin Canvas gradient sweep word renderer with an invisible
 * spacer <Text> so Yoga layout measurement stays 100% identical to standard RN Text.
 */
export const LyricWaveSweepText = React.memo(function LyricWaveSweepText({
  text,
  textStyle,
  wrapStyle,
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing,
  baseAlpha,
  featherRatio = 0.22,
  startMs,
  endMs,
  anchorPosMs,
  anchorWallMs,
  isPlaying,
  isLineActive,
  fadeOutMs = 45,
  syncNonce,
}: LyricWaveSweepTextProps) {
  const NativeComp = getNativeSweepTextComponent();
  if (!NativeComp) return null;

  return (
    <View style={wrapStyle}>
      <Text style={[textStyle, styles.spacer]} ellipsizeMode="clip">
        {text}
      </Text>
      <NativeComp
        text={text}
        fontSize={fontSize}
        lineHeight={lineHeight}
        fontWeight={fontWeight}
        letterSpacing={letterSpacing}
        baseAlpha={baseAlpha}
        featherRatio={featherRatio}
        startMs={startMs}
        endMs={endMs}
        anchorPosMs={anchorPosMs}
        anchorWallMs={anchorWallMs}
        isPlaying={isPlaying}
        isLineActive={isLineActive}
        fadeOutMs={fadeOutMs}
        syncNonce={syncNonce}
        style={styles.overlay}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  spacer: {
    opacity: 0,
    includeFontPadding: false,
  },
  overlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: -4,
    bottom: 0,
  },
});
