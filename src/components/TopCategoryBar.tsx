import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { MainCategoryTab } from '../context/PlayerContext';
import { AppLanguage, getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';
import {
  computeCenteredTabScrollX,
  computePhoneTabSidePadding,
} from './uiMath';

export const CATEGORY_TAB_ORDER: MainCategoryTab[] = [
  'daily',
  'favorites',
  'playlists',
  'tracks',
  'artists',
  'folders',
];

// Over-damped, heavily decelerated landing curve (ZERO spring overshoot / bounce)
const DECEL_TIMING = {
  duration: 240,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};
const DECEL_TIMING_LITE = {
  duration: 140,
  easing: Easing.out(Easing.quad),
};

// Compute a tight safe minWidth for CJK/Latin tab labels so Android bold
// system fonts (e.g. Samsung One UI) never under-measure or clip trailing characters.
function computeSafeTabMinWidth(label: string, fontSize: number): number {
  let width = 0;
  for (let i = 0; i < label.length; i++) {
    const code = label.charCodeAt(i);
    const isWide =
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xff00 && code <= 0xffef);
    width += fontSize * (isWide ? 1.02 : 0.58);
  }
  return Math.ceil(width + 4);
}

function CategoryPill({
  label,
  index,
  active,
  isSettingsOpen,
  isWide,
  lightweightMode,
  activeColor,
  pagerX,
  canvasWidth,
  onPress,
  onLayout,
}: {
  label: string;
  index: number;
  active: boolean;
  isSettingsOpen: boolean;
  isWide: boolean;
  lightweightMode: boolean;
  activeColor: string;
  pagerX?: SharedValue<number>;
  canvasWidth: number;
  onPress: () => void;
  onLayout: (e: LayoutChangeEvent) => void;
}) {
  const activeP = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    cancelAnimation(activeP);
    activeP.value = withTiming(
      active ? 1 : 0,
      lightweightMode ? DECEL_TIMING_LITE : DECEL_TIMING
    );
  }, [active, lightweightMode, activeP]);

  // On phones with a live pagerX, interpolate pill emphasis straight from pagerX on the UI
  // thread so active emphasis tracks the finger 1:1 at 120Hz before setMainTab commits!
  const animStyle = useAnimatedStyle(() => {
    let p = activeP.value;
    if (!isWide && !isSettingsOpen && pagerX && canvasWidth > 0) {
      const dist = Math.abs(-pagerX.value / canvasWidth - index);
      p = Math.max(0, Math.min(1, 1 - dist));
    }
    if (lightweightMode) {
      return {
        opacity: 0.44 + p * 0.56,
        transform: [{ scale: 0.88 + p * 0.12 }],
      };
    }
    return {
      opacity: 0.42 + p * 0.58,
      transform: [{ scale: 0.72 + p * 0.28 }],
    };
  }, [isWide, isSettingsOpen, pagerX, canvasWidth, index, lightweightMode]);

  const labelFontSize = isWide ? 22 : 19;
  const safeMinWidth = computeSafeTabMinWidth(label, labelFontSize);

  return (
    <Pressable
      onPress={onPress}
      onLayout={onLayout}
      hitSlop={6}
      style={[
        styles.pillBtn,
        { minWidth: safeMinWidth },
      ]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
    >
      <Animated.View style={[styles.pillInner, animStyle]}>
        <Text
          style={[
            styles.pillLabel,
            isWide && styles.pillLabelWide,
            { color: activeColor, minWidth: safeMinWidth - 4 },
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Mathematically exact, 100% symmetric geometric settings gear (zero icon-font bearing offset!).
 */
function CenteredGearIcon({
  color,
  holeColor,
  filled,
}: {
  color: string;
  holeColor: string;
  filled: boolean;
}) {
  return (
    <View style={styles.gearBox} pointerEvents="none">
      <View style={[styles.gearToothBar, { backgroundColor: color, transform: [{ rotate: '0deg' }] }]} />
      <View style={[styles.gearToothBar, { backgroundColor: color, transform: [{ rotate: '45deg' }] }]} />
      <View style={[styles.gearToothBar, { backgroundColor: color, transform: [{ rotate: '90deg' }] }]} />
      <View style={[styles.gearToothBar, { backgroundColor: color, transform: [{ rotate: '135deg' }] }]} />
      <View style={[styles.gearBody, { backgroundColor: color }]} />
      <View
        style={[
          styles.gearHole,
          {
            backgroundColor: holeColor,
            width: filled ? 6 : 8,
            height: filled ? 6 : 8,
            borderRadius: filled ? 3 : 4,
          },
        ]}
      />
    </View>
  );
}

/**
 * Fixed-height top horizontal category bar (Daily 3 · Favorites · Playlists · Tracks · Artists · Folders).
 * - Smartphones (`!isWideTablet`): pure GPU `transform: [{ translateX }]` strip driven directly
 *   by `pagerX` (ZERO per-frame native ScrollView `scrollTo` churn -> silky 120Hz!).
 * - Tablets (`isWideTablet`): centered single row beside `LyricWave`.
 */
export const TopCategoryBar = React.memo(function TopCategoryBar({
  activeTab,
  isSettingsOpen,
  language,
  isWideTablet,
  lightweightMode = false,
  pagerX,
  canvasWidth = 0,
  onSelectTab,
  onOpenSettings,
}: {
  activeTab: MainCategoryTab;
  isSettingsOpen: boolean;
  language: AppLanguage;
  isWideTablet: boolean;
  lightweightMode?: boolean;
  pagerX?: SharedValue<number>;
  canvasWidth?: number;
  onSelectTab: (tab: MainCategoryTab) => void;
  onOpenSettings: () => void;
}) {
  const { theme } = useAppTheme();
  const s = getStrings(language);
  const labelFor = (tab: MainCategoryTab): string => {
    switch (tab) {
      case 'daily':
        return s.tabDaily;
      case 'favorites':
        return s.tabFavorites;
      case 'playlists':
        return s.tabPlaylists;
      case 'tracks':
        return s.tabTracks;
      case 'artists':
        return s.tabArtists;
      case 'folders':
        return s.tabFolders;
    }
  };
  const itemLayoutsRef = useRef<Partial<Record<MainCategoryTab, { x: number; width: number }>>>({});
  const fallbackOffsetSV = useSharedValue(0);
  const [viewportW, setViewportW] = useState(0);
  const effectiveViewportW = viewportW > 0 ? viewportW : canvasWidth;
  const phoneSidePad = !isWideTablet ? computePhoneTabSidePadding(effectiveViewportW) : 0;
  const estFontSize = isWideTablet ? 22 : 19;
  const estCenters = CATEGORY_TAB_ORDER.map((tab, idx) => {
    let cursor = phoneSidePad;
    for (let i = 0; i < idx; i++) {
      cursor += computeSafeTabMinWidth(labelFor(CATEGORY_TAB_ORDER[i]), estFontSize);
    }
    const w = computeSafeTabMinWidth(labelFor(tab), estFontSize);
    return cursor + w / 2;
  });

  const c0SV = useSharedValue(estCenters[0]);
  const c1SV = useSharedValue(estCenters[1]);
  const c2SV = useSharedValue(estCenters[2]);
  const c3SV = useSharedValue(estCenters[3]);
  const c4SV = useSharedValue(estCenters[4]);
  const c5SV = useSharedValue(estCenters[5]);
  const hasCentersSV = useSharedValue(1);
  const vpWSV = useSharedValue(effectiveViewportW);
  const canvasWSV = useSharedValue(canvasWidth);
  const isWideSV = useSharedValue(isWideTablet ? 1 : 0);

  vpWSV.value = effectiveViewportW;
  canvasWSV.value = canvasWidth;
  isWideSV.value = isWideTablet ? 1 : 0;

  const measureKey = `${language}|${isWideTablet ? 'W' : 'P'}|${phoneSidePad}`;
  const activeMeasureKeyRef = useRef(measureKey);
  if (activeMeasureKeyRef.current !== measureKey) {
    activeMeasureKeyRef.current = measureKey;
    itemLayoutsRef.current = {};
    c0SV.value = estCenters[0];
    c1SV.value = estCenters[1];
    c2SV.value = estCenters[2];
    c3SV.value = estCenters[3];
    c4SV.value = estCenters[4];
    c5SV.value = estCenters[5];
    hasCentersSV.value = 1;
  }

  useEffect(() => {
    if (!isWideTablet && effectiveViewportW > 0) {
      const layout = itemLayoutsRef.current[activeTab];
      const activeIdx = Math.max(0, CATEGORY_TAB_ORDER.indexOf(activeTab));
      const center = layout ? layout.x + layout.width / 2 : estCenters[activeIdx];
      if (Number.isFinite(center)) {
        const target = computeCenteredTabScrollX(center, effectiveViewportW);
        fallbackOffsetSV.value = withTiming(
          target,
          lightweightMode ? DECEL_TIMING_LITE : DECEL_TIMING
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, measureKey, effectiveViewportW, isWideTablet, lightweightMode, fallbackOffsetSV]);

  // 100% pure GPU translateX directly from `pagerX` using scalar SharedValues so
  // `useAnimatedStyle` NEVER re-creates or drops its SharedValue subscription on Web or Fabric!
  const phoneStripAnimStyle = useAnimatedStyle(() => {
    const livePagerX = pagerX ? pagerX.value : 0;
    const fb = fallbackOffsetSV.value;
    const vpW = vpWSV.value;
    const cW = canvasWSV.value;
    if (isWideSV.value > 0.5) return { transform: [{ translateX: 0 }] };
    if (!pagerX || cW <= 0 || vpW <= 0 || hasCentersSV.value < 0.5) {
      return { transform: [{ translateX: -fb }] };
    }
    const rawIdx = -livePagerX / cW;
    const clamped = Math.max(0, Math.min(5, rawIdx));
    const lo = Math.floor(clamped);
    const hi = Math.min(5, lo + 1);
    const frac = clamped - lo;
    const c0 = c0SV.value;
    const c1 = c1SV.value;
    const c2 = c2SV.value;
    const c3 = c3SV.value;
    const c4 = c4SV.value;
    const c5 = c5SV.value;
    const loCenter = lo === 0 ? c0 : lo === 1 ? c1 : lo === 2 ? c2 : lo === 3 ? c3 : lo === 4 ? c4 : c5;
    const hiCenter = hi === 0 ? c0 : hi === 1 ? c1 : hi === 2 ? c2 : hi === 3 ? c3 : hi === 4 ? c4 : c5;
    if (!Number.isFinite(loCenter) || !Number.isFinite(hiCenter)) {
      return { transform: [{ translateX: -fb }] };
    }
    const center = loCenter + (hiCenter - loCenter) * frac;
    const targetX = Math.max(0, center - vpW / 2);
    return { transform: [{ translateX: -targetX }] };
  }, [pagerX]);

  const transparentBg = theme.isDark ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)';

  const handlePillLayout = (tab: MainCategoryTab, e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    itemLayoutsRef.current[tab] = { x, width };

    const centers: number[] = [];
    for (const key of CATEGORY_TAB_ORDER) {
      const info = itemLayoutsRef.current[key];
      if (!info) break;
      centers.push(info.x + info.width / 2);
    }
    if (centers.length === CATEGORY_TAB_ORDER.length) {
      c0SV.value = centers[0];
      c1SV.value = centers[1];
      c2SV.value = centers[2];
      c3SV.value = centers[3];
      c4SV.value = centers[4];
      c5SV.value = centers[5];
      hasCentersSV.value = 1;
      const activeLayout = itemLayoutsRef.current[activeTab];
      if (!isWideTablet && effectiveViewportW > 0 && activeLayout) {
        fallbackOffsetSV.value = computeCenteredTabScrollX(
          activeLayout.x + activeLayout.width / 2,
          effectiveViewportW
        );
      }
    }
  };

  const settingsButton = (
    <Pressable
      onPress={onOpenSettings}
      style={({ pressed }) => [
        styles.iconBtn,
        {
          backgroundColor: isSettingsOpen ? theme.colors.accent : theme.colors.surface,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
      hitSlop={8}
      accessibilityLabel={s.openSettingsA11y}
    >
      <CenteredGearIcon
        color={isSettingsOpen ? theme.colors.accentText : theme.colors.textPrimary}
        holeColor={isSettingsOpen ? theme.colors.accent : theme.colors.surface}
        filled={isSettingsOpen}
      />
    </Pressable>
  );

  return (
    <View
      style={[
        styles.barRoot,
        isWideTablet ? styles.barRootWide : styles.barRootPhone,
        {
          backgroundColor: theme.colors.background,
          borderBottomColor: theme.colors.border,
        },
      ]}
    >
      {isWideTablet ? (
        <Text style={[styles.brandTitle, { color: theme.colors.textPrimary }]}>
          LyricWave
        </Text>
      ) : null}

      <View
        style={styles.stripViewport}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (Math.abs(w - viewportW) > 1) {
            setViewportW(w);
          }
        }}
      >
        <Animated.View
          style={[
            styles.scrollContent,
            isWideTablet
              ? styles.scrollContentWide
              : [
                  styles.scrollContentPhone,
                  {
                    paddingLeft: phoneSidePad,
                    paddingRight: phoneSidePad,
                    gap: 0,
                  },
                ],
            !isWideTablet && phoneStripAnimStyle,
          ]}
        >
          {CATEGORY_TAB_ORDER.map((tab, idx) => {
            const active = !isSettingsOpen && activeTab === tab;
            return (
              <CategoryPill
                key={`${language}-${tab}`}
                label={labelFor(tab)}
                index={idx}
                active={active}
                isSettingsOpen={isSettingsOpen}
                isWide={isWideTablet}
                lightweightMode={lightweightMode}
                activeColor={theme.colors.textPrimary}
                pagerX={pagerX}
                canvasWidth={canvasWidth}
                onPress={() => onSelectTab(tab)}
                onLayout={(e) => handlePillLayout(tab, e)}
              />
            );
          })}
        </Animated.View>
      </View>

      {isWideTablet ? (
        settingsButton
      ) : (
        <View pointerEvents="box-none" style={styles.phoneGearOverlay}>
          <LinearGradient
            pointerEvents="none"
            colors={[transparentBg, theme.colors.background, theme.colors.background]}
            locations={[0, 0.32, 1]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
          {settingsButton}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  barRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barRootPhone: {
    height: 54,
    paddingHorizontal: 0,
    position: 'relative',
  },
  barRootWide: {
    height: 60,
    paddingHorizontal: 14,
    gap: 10,
  },
  brandTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.35,
    marginRight: 6,
  },
  stripViewport: {
    flex: 1,
    height: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
    gap: 2,
    paddingHorizontal: 6,
    flexShrink: 0,
  },
  scrollContentPhone: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  scrollContentWide: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: 6,
  },
  pillBtn: {
    height: 40,
    paddingHorizontal: 2,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  pillInner: {
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  pillLabel: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: 0,
    textAlign: 'center',
    flexShrink: 0,
  },
  pillLabelWide: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: 0,
  },
  phoneGearOverlay: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 68,
    paddingRight: 10,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    overflow: 'hidden',
  },
  gearBox: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearToothBar: {
    position: 'absolute',
    width: 18,
    height: 3.4,
    borderRadius: 1.7,
  },
  gearBody: {
    position: 'absolute',
    width: 13,
    height: 13,
    borderRadius: 6.5,
  },
  gearHole: {
    position: 'absolute',
  },
});
