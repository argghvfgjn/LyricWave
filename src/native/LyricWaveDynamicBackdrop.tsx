import React from 'react';
import { Platform, requireNativeComponent, StyleProp, UIManager, ViewStyle } from 'react-native';

interface NativeDynamicBackdropProps {
  artworkUri?: string;
  fallbackPaletteCsv?: string;
  active: boolean;
  dimAmount: number;
  style?: StyleProp<ViewStyle>;
}

let cachedNativeComp: React.ComponentType<NativeDynamicBackdropProps> | null | undefined;

export function getNativeDynamicBackdropComponent(): React.ComponentType<NativeDynamicBackdropProps> | null {
  if (Platform.OS !== 'android') return null;
  if (cachedNativeComp !== undefined) return cachedNativeComp;
  try {
    const hasCfg = (UIManager as any).hasViewManagerConfig?.('LyricWaveDynamicBackdrop');
    const cfg = hasCfg || UIManager.getViewManagerConfig?.('LyricWaveDynamicBackdrop');
    if (cfg) {
      cachedNativeComp = requireNativeComponent<NativeDynamicBackdropProps>(
        'LyricWaveDynamicBackdrop'
      );
      return cachedNativeComp;
    }
  } catch {
    // Cleanly fallback on older binaries / OTA
  }
  cachedNativeComp = null;
  return null;
}

export const LyricWaveDynamicBackdrop = React.memo(function LyricWaveDynamicBackdrop(
  props: NativeDynamicBackdropProps
) {
  const NativeComp = getNativeDynamicBackdropComponent();
  if (!NativeComp) return null;
  return <NativeComp {...props} />;
});
