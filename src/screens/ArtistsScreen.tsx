import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState, useEffect } from 'react';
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
import {
  PredictiveDetailShell,
  PredictiveDetailShellHandle,
} from '../components/PredictiveDetailShell';
import { formatTimeMs } from '../components/ProgressBar';
import { usePlayer } from '../context/PlayerContext';
import { getStrings } from '../i18n/strings';
import { groupTracksByArtist } from '../services/libraryGrouping';
import { useAppTheme } from '../theme/theme';

export const ArtistsScreen = React.memo(function ArtistsScreen({
  isTablet,
  isActiveTab = true,
  onRegisterBackHandler,
}: {
  isTablet?: boolean;
  isActiveTab?: boolean;
  onRegisterBackHandler?: (fn: (() => boolean) | null) => void;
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
    language,
    playTrackList,
    openPlayer,
  } = usePlayer();
  const s = getStrings(language);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const detailShellRef = useRef<PredictiveDetailShellHandle>(null);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    if (selectedKey !== null) {
      onRegisterBackHandler(() => {
        if (detailShellRef.current) {
          detailShellRef.current.dismiss();
        } else {
          setSelectedKey(null);
        }
        return true;
      });
    } else {
      onRegisterBackHandler(null);
    }
    return () => onRegisterBackHandler(null);
  }, [selectedKey, onRegisterBackHandler]);

  const groups = useMemo(
    () => groupTracksByArtist(tracks, s.unknownArtist),
    [tracks, s.unknownArtist]
  );

  const selectedGroup = useMemo(
    () => groups.find((g) => g.key === selectedKey) ?? null,
    [groups, selectedKey]
  );

  const detailNode = selectedGroup ? (
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <FlatList
          data={selectedGroup.tracks}
          keyExtractor={(item) => item.id}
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
            <View style={styles.detailHeader}>
              <Pressable
                onPress={() => detailShellRef.current?.dismiss()}
                style={styles.backBtn}
              >
                <Ionicons name="chevron-back" size={20} color={theme.colors.textPrimary} />
                <Text style={[styles.backText, { color: theme.colors.textPrimary }]}>
                  {s.artistsTitle}
                </Text>
              </Pressable>
              <View style={styles.titleRow}>
                <View style={styles.trackMeta}>
                  <Text
                    style={[styles.pageTitle, { color: theme.colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {selectedGroup.name}
                  </Text>
                  <Text style={[styles.subCount, { color: theme.colors.textMuted }]}>
                    {s.tracksCount(selectedGroup.tracks.length)}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    playTrackList(selectedGroup.tracks, 0);
                    openPlayer();
                  }}
                  style={[styles.playChip, { backgroundColor: theme.colors.accent }]}
                >
                  <Ionicons name="play" size={14} color={theme.colors.accentText} />
                  <Text style={[styles.playChipText, { color: theme.colors.accentText }]}>
                    {s.play}
                  </Text>
                </Pressable>
              </View>
            </View>
          }
          renderItem={({ item, index }) => {
            const isCurrent = currentTrack?.id === item.id;
            return (
              <Pressable
                onPress={() => {
                  playTrackList(selectedGroup.tracks, index);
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
                    size={50}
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
                    {item.album || item.artist}
                  </Text>
                </View>
                <Text style={[styles.durText, { color: theme.colors.textMuted }]}>
                  {item.durationSec > 0 ? formatTimeMs(item.durationSec * 1000) : '--:--'}
                </Text>
              </Pressable>
            );
          }}
        />
      </View>
  ) : null;

  return (
    <PredictiveDetailShell
      ref={detailShellRef}
      visible={selectedGroup !== null}
      width={width}
      backgroundColor={theme.colors.background}
      lightweightMode={lightweightMode}
      onDismissComplete={() => setSelectedKey(null)}
      detail={detailNode}
    >
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={groups}
        keyExtractor={(item) => item.key}
        windowSize={7}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        removeClippedSubviews={Platform.OS !== 'web'}
        contentContainerStyle={[
          styles.listContent,
          isWideTablet && styles.listContentTablet,
        ]}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => {
          const sample = item.tracks[0];
          return (
            <Pressable
              onPress={() => setSelectedKey(item.key)}
              style={({ pressed }) => [
                styles.groupRow,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <ArtworkTile
                uri={sample?.artworkUri}
                palette={sample?.palette ?? ['#27272A', '#18181B', '#09090B']}
                size={52}
                borderRadius={26}
              />
              <View style={styles.trackMeta}>
                <Text
                  style={[styles.groupTitle, { color: theme.colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <Text style={[styles.trackArtist, { color: theme.colors.textSecondary }]}>
                  {s.tracksCount(item.tracks.length)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons name="people-outline" size={44} color={theme.colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              {s.artistsEmptyTitle}
            </Text>
            <Text style={[styles.emptySub, { color: theme.colors.textSecondary }]}>
              {s.artistsEmptySub}
            </Text>
          </View>
        }
      />
    </View>
    </PredictiveDetailShell>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 120, gap: 10 },
  listContentTablet: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 28,
  },
  detailHeader: { gap: 10, marginBottom: 8 },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    alignSelf: 'flex-start',
  },
  backText: { fontSize: 14, fontWeight: '700' },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pageTitle: { fontSize: 28, fontWeight: '900', letterSpacing: -0.5 },
  subCount: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  playChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  playChipText: { fontSize: 13, fontWeight: '800' },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  groupTitle: { fontSize: 16, fontWeight: '800' },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 12,
  },
  artWrap: { position: 'relative' },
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
  trackMeta: { flex: 1, minWidth: 0 },
  trackTitle: { fontSize: 15, fontWeight: '700' },
  trackArtist: { fontSize: 13, fontWeight: '500', marginTop: 2 },
  durText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  emptySub: { fontSize: 13, textAlign: 'center' },
});
