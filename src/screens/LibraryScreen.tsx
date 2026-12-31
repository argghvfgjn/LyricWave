import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { ArtworkTile } from '../components/ArtworkTile';
import { EqualizerBars } from '../components/EqualizerBars';
import { formatTimeMs } from '../components/ProgressBar';
import { usePlayer } from '../context/PlayerContext';
import { getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';
import { Track } from '../types/music';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

const CHIP_DECEL = {
  duration: 180,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

function SmoothFilterChip({
  label,
  active,
  accentBg,
  surfaceBg,
  accentBorder,
  borderColor,
  activeText,
  inactiveText,
  onPress,
}: {
  label: string;
  active: boolean;
  accentBg: string;
  surfaceBg: string;
  accentBorder: string;
  borderColor: string;
  activeText: string;
  inactiveText: string;
  onPress: () => void;
}) {
  const pressScale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPressIn={() => {
        cancelAnimation(pressScale);
        pressScale.value = withTiming(0.94, CHIP_DECEL);
      }}
      onPressOut={() => {
        cancelAnimation(pressScale);
        pressScale.value = withTiming(1, CHIP_DECEL);
      }}
      onPress={onPress}
    >
      <Animated.View
        style={[
          styles.filterChip,
          {
            backgroundColor: active ? accentBg : surfaceBg,
            borderColor: active ? accentBorder : borderColor,
          },
          animStyle,
        ]}
      >
        <Text
          style={[
            styles.filterChipText,
            { color: active ? activeText : inactiveText },
          ]}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

type FilterKind = 'all' | 'favorites';

export const LibraryScreen = React.memo(function LibraryScreen({
  isTablet,
  isActiveTab = true,
}: {
  isTablet?: boolean;
  isActiveTab?: boolean;
}) {
  const { theme } = useAppTheme();
  const { width } = useWindowDimensions();
  const isWideTablet = isTablet ?? (Platform.OS !== 'web' && width >= 600);
  const {
    tracks,
    currentTrack,
    isPlaying,
    isPlayerOpen,
    lightweightMode,
    favorites,
    language,
    scanStatusMessage,
    isScanning,
    playTrackList,
    openPlayer,
    toggleFavorite,
    deleteTrack,
    scanLocalMusic,
    importLocalMusic,
  } = usePlayer();
  const s = getStrings(language);
  const isEn = language === 'en';

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [pendingDeleteTrack, setPendingDeleteTrack] = useState<Track | null>(null);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      if (filter === 'favorites' && !favorites.has(t.id)) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
      );
    });
  }, [tracks, favorites, filter, query]);

  const renderTrack = ({ item, index }: { item: Track; index: number }) => {
    const isCurrent = currentTrack?.id === item.id;
    const isFav = favorites.has(item.id);

    return (
      <Pressable
        onPress={() => {
          playTrackList(filteredTracks, index);
          openPlayer();
        }}
        onLongPress={() => setPendingDeleteTrack(item)}
        delayLongPress={380}
        style={({ pressed }) => [
          styles.trackRow,
          {
            backgroundColor: isCurrent
              ? theme.colors.accentSoft
              : pressed
                ? theme.colors.surfacePressed
                : 'transparent',
          },
        ]}
      >
        <View style={styles.artWrap}>
          <ArtworkTile
            uri={item.artworkUri}
            palette={item.palette}
            size={52}
            borderRadius={10}
          />
          {isCurrent ? (
            <View
              style={[
                styles.playingBadge,
                {
                  backgroundColor: theme.colors.accent,
                  borderColor: theme.colors.background,
                },
              ]}
            >
              <EqualizerBars
                isPlaying={isPlaying}
                active={isActiveTab && !isPlayerOpen && !lightweightMode}
                color={theme.colors.accentText}
                size={11}
                playingA11y={s.statusPlaying}
                pausedA11y={s.statusPaused}
              />
            </View>
          ) : null}
        </View>

        <View style={styles.trackMeta}>
          <Text
            style={[
              styles.trackTitle,
              {
                color: isCurrent ? theme.colors.accent : theme.colors.textPrimary,
              },
            ]}
            numberOfLines={1}
          >
            {item.title}
          </Text>
          <View style={styles.trackSubRow}>
            <Text
              style={[styles.trackArtist, { color: theme.colors.textSecondary }]}
              numberOfLines={1}
            >
              {item.artist}
            </Text>
          </View>
        </View>

        <Text style={[styles.durationText, { color: theme.colors.textMuted }]}>
          {item.durationSec > 0 ? formatTimeMs(item.durationSec * 1000) : '--:--'}
        </Text>

        <Pressable
          onPress={() => toggleFavorite(item.id)}
          hitSlop={10}
          style={styles.favBtn}
          accessibilityLabel={s.toggleFavoriteA11y(item.title)}
        >
          <Ionicons
            name={isFav ? 'star' : 'star-outline'}
            size={19}
            color={isFav ? theme.colors.accent : theme.colors.textMuted}
          />
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={filteredTracks}
        keyExtractor={(item) => item.id}
        renderItem={renderTrack}
        windowSize={7}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        removeClippedSubviews={Platform.OS !== 'web'}
        contentContainerStyle={[
          styles.listContent,
          isWideTablet && styles.listContentTablet,
        ]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {/* Search Input */}
            <View
              style={[
                styles.searchBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Ionicons name="search" size={18} color={theme.colors.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={s.searchPlaceholder}
                placeholderTextColor={theme.colors.textMuted}
                style={[styles.searchInput, { color: theme.colors.textPrimary }]}
              />
              {query.length > 0 ? (
                <Pressable onPress={() => setQuery('')}>
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={theme.colors.textMuted}
                  />
                </Pressable>
              ) : null}
            </View>

            {/* Local Audio Scan & Manual File Import Buttons */}
            <View style={styles.actionRow}>
              <Pressable
                onPress={scanLocalMusic}
                disabled={isScanning}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.accent,
                    opacity: pressed || isScanning ? 0.82 : 1,
                  },
                ]}
              >
                {isScanning ? (
                  <ActivityIndicator size="small" color={theme.colors.accentText} />
                ) : (
                  <Ionicons name="phone-portrait-outline" size={17} color={theme.colors.accentText} />
                )}
                <Text style={[styles.actionBtnPrimaryText, { color: theme.colors.accentText }]}>
                  {s.scanDevice}
                </Text>
              </Pressable>

              <Pressable
                onPress={importLocalMusic}
                disabled={isScanning}
                style={({ pressed }) => [
                  styles.actionBtn,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="folder-open-outline"
                  size={17}
                  color={theme.colors.textPrimary}
                />
                <Text
                  style={[
                    styles.actionBtnSecondaryText,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  {s.addFiles}
                </Text>
              </Pressable>
            </View>

            {scanStatusMessage ? (
              <View
                style={[
                  styles.noticeBanner,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="information-circle-outline"
                  size={16}
                  color={theme.colors.accent}
                />
                <Text
                  style={[styles.noticeText, { color: theme.colors.textSecondary }]}
                >
                  {scanStatusMessage}
                </Text>
              </View>
            ) : null}

            {/* Filter Chips + Filtered Track Count */}
            <View style={styles.filterRow}>
              <View style={styles.filterChipGroup}>
                {(
                  [
                    { id: 'all', label: s.filterAll },
                    { id: 'favorites', label: s.filterFavorites },
                  ] as const
                ).map((chip) => {
                  const active = filter === chip.id;
                  return (
                    <SmoothFilterChip
                      key={chip.id}
                      label={chip.label}
                      active={active}
                      accentBg={theme.colors.accent}
                      surfaceBg={theme.colors.surface}
                      accentBorder={theme.colors.accent}
                      borderColor={theme.colors.border}
                      activeText={theme.colors.accentText}
                      inactiveText={theme.colors.textSecondary}
                      onPress={() => setFilter(chip.id)}
                    />
                  );
                })}
              </View>
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Text style={[styles.countText, { color: theme.colors.textSecondary }]}>
                  {s.tracksCount(filteredTracks.length)}
                </Text>
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons
              name="disc-outline"
              size={44}
              color={theme.colors.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              {s.emptyLibraryTitle}
            </Text>
            <Text style={[styles.emptySub, { color: theme.colors.textSecondary }]}>
              {s.emptyLibrarySub}
            </Text>
          </View>
        }
      />

      <Modal
        visible={pendingDeleteTrack !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setPendingDeleteTrack(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View
            style={[
              styles.confirmCard,
              {
                backgroundColor: theme.isDark ? '#18181B' : '#FFFFFF',
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.confirmTitle, { color: theme.colors.textPrimary }]}>
              {isEn ? 'Delete this track?' : 'この曲を削除しますか？'}
            </Text>
            <Text style={[styles.confirmSub, { color: theme.colors.textSecondary }]} numberOfLines={2}>
              {pendingDeleteTrack
                ? isEn
                  ? `"${pendingDeleteTrack.title}" will be hidden and skipped on rescans. You can restore it in Settings → Deleted Tracks.`
                  : `「${pendingDeleteTrack.title}」を一覧から削除し、再スキャン時も除外します（設定の「削除した曲」から復元できます）。`
                : ''}
            </Text>
            <View style={styles.confirmBtnRow}>
              <Pressable
                onPress={() => setPendingDeleteTrack(null)}
                style={[styles.confirmBtn, { borderColor: theme.colors.border, borderWidth: 1 }]}
              >
                <Text style={[styles.confirmBtnText, { color: theme.colors.textPrimary }]}>
                  {isEn ? 'Cancel' : 'キャンセル'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (pendingDeleteTrack) {
                    deleteTrack(pendingDeleteTrack.id);
                  }
                  setPendingDeleteTrack(null);
                }}
                style={[styles.confirmBtn, { backgroundColor: theme.colors.danger }]}
              >
                <Text style={[styles.confirmBtnText, { color: '#FFFFFF' }]}>
                  {isEn ? 'Delete' : '削除'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 120,
  },
  listContentTablet: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 28,
  },
  headerBlock: {
    paddingTop: 14,
    paddingBottom: 10,
    gap: 12,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    height: 44,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  actionBtnPrimaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  actionBtnSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterChipGroup: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: 14,
    gap: 12,
    marginBottom: 4,
  },
  artWrap: {
    position: 'relative',
  },
  playingBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  trackMeta: {
    flex: 1,
    minWidth: 0,
  },
  trackTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  trackSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  trackArtist: {
    fontSize: 13,
    fontWeight: '500',
    flexShrink: 1,
  },
  durationText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  favBtn: {
    padding: 4,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 4,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 10,
  },
  confirmTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  confirmSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  confirmBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
