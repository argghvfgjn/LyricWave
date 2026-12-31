import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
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

/**
 * Right-most "ライブラリ" tab (replaces the old Settings tab position).
 * Centers on the user's Favorites ("お気に入り") + recently played history.
 */
export const FavoritesLibraryScreen = React.memo(function FavoritesLibraryScreen({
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
    history,
    language,
    playTrackList,
    openPlayer,
    toggleFavorite,
  } = usePlayer();
  const s = getStrings(language);

  const favoriteTracks = useMemo(
    () => tracks.filter((t) => favorites.has(t.id)),
    [tracks, favorites]
  );

  const renderTrack = ({ item, index }: { item: Track; index: number }) => {
    const isCurrent = currentTrack?.id === item.id;
    return (
      <Pressable
        onPress={() => {
          playTrackList(favoriteTracks, index);
          openPlayer();
        }}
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
            style={[styles.trackTitle, { color: theme.colors.textPrimary }]}
            numberOfLines={1}
          >
            {item.title}
          </Text>
          <Text
            style={[styles.trackArtist, { color: theme.colors.textSecondary }]}
            numberOfLines={1}
          >
            {item.artist}
          </Text>
        </View>

        <Text style={[styles.durationText, { color: theme.colors.textMuted }]}>
          {item.durationSec > 0 ? formatTimeMs(item.durationSec * 1000) : '--:--'}
        </Text>

        <Pressable
          onPress={() => toggleFavorite(item.id)}
          hitSlop={10}
          style={styles.favBtn}
          accessibilityLabel={s.removeFavoriteA11y}
        >
          <Ionicons name="star" size={19} color={theme.colors.accent} />
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={favoriteTracks}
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
            <View
              style={[
                styles.sectionHeader,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.sectionTitleRow}>
                <Ionicons name="star" size={16} color={theme.colors.accent} />
                <Text style={[styles.sectionCount, { color: theme.colors.textSecondary }]}>
                  {s.tracksCount(favoriteTracks.length)}
                </Text>
              </View>

              {favoriteTracks.length > 0 ? (
                <Pressable
                  onPress={() => {
                    playTrackList(favoriteTracks, 0);
                    openPlayer();
                  }}
                  style={[
                    styles.playAllChip,
                    { backgroundColor: theme.colors.accent },
                  ]}
                >
                  <Ionicons name="play" size={13} color={theme.colors.accentText} />
                  <Text style={[styles.playAllText, { color: theme.colors.accentText }]}>
                    {s.play}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons
              name="star-outline"
              size={44}
              color={theme.colors.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              {s.favoritesEmptyTitle}
            </Text>
            <Text style={[styles.emptySub, { color: theme.colors.textSecondary }]}>
              {s.favoritesEmptySub}
            </Text>
          </View>
        }
        ListFooterComponent={
          history.length > 0 ? (
            <View style={styles.historyBlock}>
              <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
                {s.recentlyPlayed}
              </Text>
              {history.slice(0, 8).map((item, idx) => (
                <Pressable
                  key={`hist-lib-${item.id}-${idx}`}
                  onPress={() => {
                    playTrackList(history, idx);
                    openPlayer();
                  }}
                  style={({ pressed }) => [
                    styles.trackRow,
                    pressed && { backgroundColor: theme.colors.surfacePressed },
                  ]}
                >
                  <ArtworkTile
                    uri={item.artworkUri}
                    palette={item.palette}
                    size={46}
                    borderRadius={9}
                  />
                  <View style={styles.trackMeta}>
                    <Text
                      style={[styles.trackTitle, { color: theme.colors.textPrimary }]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    <Text
                      style={[styles.trackArtist, { color: theme.colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {item.artist}
                    </Text>
                  </View>
                  <Ionicons
                    name="play-outline"
                    size={18}
                    color={theme.colors.textMuted}
                  />
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
      />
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
    paddingBottom: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  sectionCount: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  playAllChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  playAllText: {
    fontSize: 12,
    fontWeight: '800',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 9,
    borderRadius: 12,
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
  trackArtist: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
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
    paddingVertical: 54,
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
  },
  historyBlock: {
    marginTop: 24,
    gap: 8,
  },
});
