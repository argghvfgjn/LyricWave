import { Ionicons } from '@expo/vector-icons';
import * as Updates from 'expo-updates';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { usePlayer } from '../context/PlayerContext';
import { AppLanguage, getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';
import { RefreshRatePreset, ThemePreference } from '../types/music';

const DISPLAY_APP_VERSION = '1.0.18';

const DECEL_BTN_TIMING = {
  duration: 180,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

function SmoothSegmentButton({
  selected,
  accentColor,
  onPress,
  children,
}: {
  selected: boolean;
  accentColor: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const pressScale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        cancelAnimation(pressScale);
        pressScale.value = withTiming(0.95, DECEL_BTN_TIMING);
      }}
      onPressOut={() => {
        cancelAnimation(pressScale);
        pressScale.value = withTiming(1, DECEL_BTN_TIMING);
      }}
      onPress={onPress}
      style={styles.segmentBtnFlex}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      <Animated.View
        style={[
          styles.segmentBtn,
          selected && { backgroundColor: accentColor },
          animStyle,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

type UpdateStatus =
  | { state: 'idle'; message: string }
  | { state: 'checking'; message: string }
  | { state: 'downloading'; message: string }
  | { state: 'up_to_date'; message: string }
  | { state: 'unsupported'; message: string }
  | { state: 'error'; message: string };

export function SettingsScreen({
  isTablet,
  onOpenDailyHistory,
  onOpenDeletedTracks,
}: {
  isTablet?: boolean;
  onOpenDailyHistory?: () => void;
  onOpenDeletedTracks?: () => void;
}) {
  const { theme, setThemePreference } = useAppTheme();
  const {
    cacheCount,
    artworkCacheCount,
    deletedTracks,
    clearCache,
    showFurigana,
    setShowFurigana,
    tabletSplitScreen,
    setTabletSplitScreen,
    lightweightMode,
    setLightweightMode,
    dynamicBackdropBeta,
    setDynamicBackdropBeta,
    refreshRatePreset,
    detectedRefreshRateHz,
    setRefreshRatePreset,
    language,
    setLanguage,
  } = usePlayer();
  const s = getStrings(language);
  const { width } = useWindowDimensions();
  const isWideTablet = isTablet ?? (Platform.OS !== 'web' && width >= 600);

  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({
    state: 'idle',
    message: '',
  });
  const [cacheClearedMsg, setCacheClearedMsg] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [equalizerMsgKey, setEqualizerMsgKey] = useState<'unsupported' | 'failed' | null>(null);

  const handleOpenEqualizer = async () => {
    setEqualizerMsgKey(null);
    if (Platform.OS !== 'android') {
      setEqualizerMsgKey('unsupported');
      return;
    }
    try {
      await Linking.sendIntent('android.media.action.DISPLAY_AUDIO_EFFECT_CONTROL_PANEL', [
        { key: 'android.media.extra.PACKAGE_NAME', value: 'com.LyricWave.app' },
        { key: 'android.media.extra.CONTENT_TYPE', value: 0 },
      ]);
    } catch {
      try {
        await Linking.sendIntent('android.settings.SOUND_SETTINGS');
      } catch {
        setEqualizerMsgKey('failed');
      }
    }
  };

  const handleCheckEasUpdate = async () => {
    if (Platform.OS === 'web') {
      setUpdateStatus({
        state: 'unsupported',
        message: s.updateWebUnsupported,
      });
      return;
    }

    if (__DEV__ || !Updates.isEnabled) {
      setUpdateStatus({
        state: 'unsupported',
        message: s.updateDevUnsupported,
      });
      return;
    }

    try {
      setUpdateStatus({
        state: 'checking',
        message: s.updateChecking,
      });
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        setUpdateStatus({
          state: 'up_to_date',
          message: s.updateUpToDate,
        });
        return;
      }

      setUpdateStatus({
        state: 'downloading',
        message: s.updateDownloading,
      });
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (err) {
      setUpdateStatus({
        state: 'error',
        message: `${s.updateFailedPrefix}${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }> = [
    { id: 'light', label: s.themeLight, icon: 'sunny-outline' },
    { id: 'dark', label: s.themeDark, icon: 'moon-outline' },
    { id: 'system', label: s.themeSystem, icon: 'phone-portrait-outline' },
  ];

  const languageOptions: Array<{
    id: AppLanguage;
    label: string;
  }> = [
    { id: 'ja', label: s.languageJa },
    { id: 'en', label: s.languageEn },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, isWideTablet && styles.contentTablet]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>
          {s.settingsTitle}
        </Text>
      </View>

      {/* Theme */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionAppearance}
        </Text>

        <View
          style={[
            styles.segmentWrap,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {themeOptions.map((opt) => {
            const selected = theme.preference === opt.id;
            return (
              <SmoothSegmentButton
                key={opt.id}
                selected={selected}
                accentColor={theme.colors.accent}
                onPress={() => setThemePreference(opt.id)}
              >
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={selected ? theme.colors.accentText : theme.colors.textSecondary}
                />
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: selected ? theme.colors.accentText : theme.colors.textSecondary },
                  ]}
                >
                  {opt.label}
                </Text>
              </SmoothSegmentButton>
            );
          })}
        </View>
      </View>

      {/* Language */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionLanguage}
        </Text>

        <View
          style={[
            styles.segmentWrap,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {languageOptions.map((opt) => {
            const selected = language === opt.id;
            return (
              <SmoothSegmentButton
                key={opt.id}
                selected={selected}
                accentColor={theme.colors.accent}
                onPress={() => setLanguage(opt.id)}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: selected ? theme.colors.accentText : theme.colors.textSecondary },
                  ]}
                >
                  {opt.label}
                </Text>
              </SmoothSegmentButton>
            );
          })}
        </View>
      </View>

      {/* Performance / Lightweight Mode */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionPerformance}
        </Text>

        <Pressable
          onPress={() => setLightweightMode(!lightweightMode)}
          style={[
            styles.toggleRow,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
          accessibilityRole="switch"
          accessibilityState={{ checked: lightweightMode }}
          accessibilityLabel={s.lightweightModeTitle}
        >
          <View style={styles.toggleTextGroup}>
            <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
              {s.lightweightModeTitle}
            </Text>
            <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
              {s.lightweightModeDesc}
            </Text>
          </View>
          <Switch
            value={lightweightMode}
            onValueChange={setLightweightMode}
            trackColor={{
              false: theme.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.16)',
              true: theme.colors.accent,
            }}
            thumbColor={lightweightMode ? theme.colors.accentText : '#FFFFFF'}
          />
        </Pressable>

        <Pressable
          onPress={() => setDynamicBackdropBeta(!dynamicBackdropBeta)}
          style={[
            styles.toggleRow,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
          accessibilityRole="switch"
          accessibilityState={{ checked: dynamicBackdropBeta }}
          accessibilityLabel={
            language === 'ja' ? '動的グラデーション (Beta)' : 'Dynamic Gradient (Beta)'
          }
        >
          <View style={styles.toggleTextGroup}>
            <View style={styles.betaTitleRow}>
              <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
                {language === 'ja' ? '動的グラデーション' : 'Dynamic Gradient'}
              </Text>
              <View
                style={[
                  styles.betaPill,
                  {
                    backgroundColor: theme.isDark
                      ? 'rgba(255, 196, 86, 0.18)'
                      : 'rgba(217, 119, 6, 0.14)',
                    borderColor: theme.isDark
                      ? 'rgba(255, 196, 86, 0.48)'
                      : 'rgba(217, 119, 6, 0.42)',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.betaPillText,
                    { color: theme.isDark ? '#FFC456' : '#B45309' },
                  ]}
                >
                  Beta
                </Text>
              </View>
            </View>
            <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
              {language === 'ja'
                ? 'ジャケット画像から抽出した複数の色を分離したまま滑らかに動かします（試験機能・標準はオフ）。'
                : 'Drifts distinct colors extracted from artwork without blending to gray (experimental, off by default).'}
            </Text>
          </View>
          <Switch
            value={dynamicBackdropBeta}
            onValueChange={setDynamicBackdropBeta}
            trackColor={{
              false: theme.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.16)',
              true: theme.colors.accent,
            }}
            thumbColor={dynamicBackdropBeta ? theme.colors.accentText : '#FFFFFF'}
          />
        </Pressable>

        {/* Refresh Rate Presets (Auto device max + manual 60/90/120/144Hz) */}
        <View style={styles.refreshRateBlock}>
          <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
            {s.refreshRateTitle}
          </Text>
          <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
            {s.refreshRateDesc}
          </Text>
          <View style={styles.refreshChipRow}>
            {(
              [
                { id: 'auto', label: s.refreshRateAuto(detectedRefreshRateHz) },
                { id: 60, label: '60Hz' },
                { id: 90, label: '90Hz' },
                { id: 120, label: '120Hz' },
                { id: 144, label: '144Hz' },
              ] as Array<{ id: RefreshRatePreset; label: string }>
            ).map((opt) => {
              const selected = refreshRatePreset === opt.id;
              return (
                <Pressable
                  key={String(opt.id)}
                  onPress={() => setRefreshRatePreset(opt.id)}
                  style={({ pressed }) => [
                    styles.refreshChip,
                    {
                      backgroundColor: selected
                        ? theme.colors.accent
                        : theme.colors.background,
                      borderColor: selected
                        ? theme.colors.accent
                        : theme.colors.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text
                    style={[
                      styles.refreshChipText,
                      {
                        color: selected
                          ? theme.colors.accentText
                          : theme.colors.textSecondary,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      {/* Lyrics & Layout */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionLyricsLayout}
        </Text>

        {language === 'ja' ? (
          <Pressable
            onPress={() => setShowFurigana(!showFurigana)}
            style={[
              styles.toggleRow,
              {
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.border,
              },
            ]}
            accessibilityRole="switch"
            accessibilityState={{ checked: showFurigana }}
            accessibilityLabel={s.furiganaTitle}
          >
            <View style={styles.toggleTextGroup}>
              <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
                {s.furiganaTitle}
              </Text>
              <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
                {s.furiganaDesc}
              </Text>
            </View>
            <Switch
              value={showFurigana}
              onValueChange={setShowFurigana}
              trackColor={{
                false: theme.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.16)',
                true: theme.colors.accent,
              }}
              thumbColor={showFurigana ? theme.colors.accentText : '#FFFFFF'}
            />
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => setTabletSplitScreen(!tabletSplitScreen)}
          style={[
            styles.toggleRow,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
          accessibilityRole="switch"
          accessibilityState={{ checked: tabletSplitScreen }}
          accessibilityLabel={s.splitScreenTitle}
        >
          <View style={styles.toggleTextGroup}>
            <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
              {s.splitScreenTitle}
            </Text>
            <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
              {s.splitScreenDesc}
            </Text>
          </View>
          <Switch
            value={tabletSplitScreen}
            onValueChange={setTabletSplitScreen}
            trackColor={{
              false: theme.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.16)',
              true: theme.colors.accent,
            }}
            thumbColor={tabletSplitScreen ? theme.colors.accentText : '#FFFFFF'}
          />
        </Pressable>
      </View>

      {/* Audio / Android System Equalizer */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionAudio}
        </Text>

        <Pressable
          onPress={handleOpenEqualizer}
          style={({ pressed }) => [
            styles.toggleRow,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
              opacity: pressed ? 0.78 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={s.equalizerTitle}
        >
          <View style={styles.toggleTextGroup}>
            <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
              {s.equalizerTitle}
            </Text>
            <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
              {s.equalizerDesc}
            </Text>
          </View>
          <View
            style={[
              styles.outlineBtn,
              {
                borderColor: theme.colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={14}
              color={theme.colors.textPrimary}
            />
            <Text style={[styles.outlineBtnText, { color: theme.colors.textPrimary }]}>
              {s.equalizerOpenBtn}
            </Text>
          </View>
        </Pressable>

        {equalizerMsgKey ? (
          <Text style={[styles.statusMsg, { color: theme.colors.textSecondary }]}>
            {equalizerMsgKey === 'unsupported'
              ? s.equalizerUnsupported
              : s.equalizerFailed}
          </Text>
        ) : null}
      </View>

      {/* Daily 3 History tab entry */}
      {onOpenDailyHistory ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Pressable
            onPress={onOpenDailyHistory}
            style={({ pressed }) => [
              styles.toggleRow,
              {
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={s.dailyHistoryTitle}
          >
            <View style={styles.toggleTextGroup}>
              <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
                {s.dailyHistoryTitle}
              </Text>
              <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
                {s.dailyHistoryMenuDesc}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        </View>
      ) : null}

      {/* Deleted Tracks (Blacklist Restore) */}
      {onOpenDeletedTracks ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Pressable
            onPress={onOpenDeletedTracks}
            style={({ pressed }) => [
              styles.toggleRow,
              {
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.border,
                opacity: pressed ? 0.78 : 1,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel={language === 'en' ? 'Deleted Tracks' : '削除した曲'}
          >
            <View style={styles.toggleTextGroup}>
              <Text style={[styles.toggleTitle, { color: theme.colors.textPrimary }]}>
                {language === 'en' ? 'Deleted Tracks' : '削除した曲'}
              </Text>
              <Text style={[styles.toggleDesc, { color: theme.colors.textMuted }]}>
                {language === 'en'
                  ? `${deletedTracks.length} hidden · Restore excluded tracks`
                  : `${deletedTracks.length} 曲非表示・復元すると再スキャン対象に戻ります`}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        </View>
      ) : null}

      {/* EAS Update */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionUpdate}
        </Text>

        <View
          style={[
            styles.metaGrid,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <View style={styles.metaRow}>
            <Text style={[styles.metaKey, { color: theme.colors.textMuted }]}>
              {s.versionLabel}
            </Text>
            <Text style={[styles.metaVal, { color: theme.colors.textPrimary }]}>
              {DISPLAY_APP_VERSION}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={[styles.metaKey, { color: theme.colors.textMuted }]}>
              {s.channelLabel}
            </Text>
            <Text style={[styles.metaVal, { color: theme.colors.textPrimary }]}>
              {Updates.channel || 'local-production'}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={[styles.metaKey, { color: theme.colors.textMuted }]}>
              Update ID
            </Text>
            <Text style={[styles.metaVal, { color: theme.colors.textPrimary }]}>
              {Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded'}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={handleCheckEasUpdate}
          disabled={
            updateStatus.state === 'checking' ||
            updateStatus.state === 'downloading'
          }
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: theme.colors.accent,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          {updateStatus.state === 'checking' ||
          updateStatus.state === 'downloading' ? (
            <ActivityIndicator size="small" color={theme.colors.accentText} />
          ) : (
            <Ionicons name="sync" size={18} color={theme.colors.accentText} />
          )}
          <Text style={[styles.primaryBtnText, { color: theme.colors.accentText }]}>
            {s.checkEasUpdate}
          </Text>
        </Pressable>

        {updateStatus.message ? (
          <Text
            style={[
              styles.statusMsg,
              {
                color:
                  updateStatus.state === 'error'
                    ? theme.colors.danger
                    : updateStatus.state === 'up_to_date'
                      ? theme.colors.success
                      : theme.colors.textSecondary,
              },
            ]}
          >
            {updateStatus.message}
          </Text>
        ) : null}
      </View>

      {/* App Cache */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Text style={[styles.cardTitle, { color: theme.colors.textPrimary }]}>
          {s.sectionCache}
        </Text>

        <View
          style={[
            styles.cacheRow,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <View style={styles.cacheInfoCol}>
            <Text style={[styles.cacheCountLabel, { color: theme.colors.textMuted }]}>
              {s.cacheMetaLine(cacheCount, artworkCacheCount)}
            </Text>
            <Text style={[styles.cacheCountNum, { color: theme.colors.textPrimary }]}>
              {s.itemsCount(cacheCount + artworkCacheCount)}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setCacheClearedMsg(null);
              setConfirmClearOpen(true);
            }}
            style={[
              styles.outlineBtn,
              styles.clearCacheBtn,
              { borderColor: theme.colors.danger },
            ]}
            accessibilityRole="button"
            accessibilityLabel={s.clearCacheBtn}
          >
            <Ionicons name="trash-outline" size={14} color={theme.colors.danger} />
            <Text style={[styles.outlineBtnText, { color: theme.colors.danger }]}>
              {s.clearCacheBtn}
            </Text>
          </Pressable>
        </View>

        {cacheClearedMsg ? (
          <Text style={[styles.statusMsg, { color: theme.colors.success }]}>
            {cacheClearedMsg}
          </Text>
        ) : null}
      </View>

      <Modal
        visible={confirmClearOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setConfirmClearOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.isDark ? '#18181B' : '#FFFFFF',
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              {s.clearCacheModalTitle}
            </Text>
            <Text style={[styles.modalBody, { color: theme.colors.textSecondary }]}>
              {s.clearCacheModalBody(cacheCount, artworkCacheCount)}
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setConfirmClearOpen(false)}
                disabled={isClearingCache}
                style={[
                  styles.modalBtn,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: theme.colors.textPrimary }]}>
                  {s.cancel}
                </Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  setIsClearingCache(true);
                  try {
                    await clearCache();
                    setCacheClearedMsg(s.clearCacheSuccess);
                  } finally {
                    setIsClearingCache(false);
                    setConfirmClearOpen(false);
                  }
                }}
                disabled={isClearingCache}
                style={[
                  styles.modalBtn,
                  { backgroundColor: theme.colors.danger },
                ]}
              >
                {isClearingCache ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                    {s.confirmDeleteBtn}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 120,
    gap: 14,
  },
  contentTablet: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 28,
  },
  headerBlock: {
    marginBottom: 4,
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  segmentWrap: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  segmentBtnFlex: {
    flex: 1,
  },
  segmentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  toggleTextGroup: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  betaTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  betaPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  betaPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  toggleDesc: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  metaGrid: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaKey: {
    fontSize: 13,
    fontWeight: '600',
  },
  metaVal: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  primaryBtn: {
    height: 46,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  statusMsg: {
    fontSize: 12,
    fontWeight: '600',
  },
  cacheRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  cacheCountLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  cacheCountNum: {
    fontSize: 20,
    fontWeight: '900',
    marginTop: 2,
  },
  outlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  outlineBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  cacheInfoCol: {
    flex: 1,
    minWidth: 0,
    paddingRight: 10,
  },
  clearCacheBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  refreshRateBlock: {
    gap: 6,
    paddingTop: 4,
  },
  refreshChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  refreshChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  refreshChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '500',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
