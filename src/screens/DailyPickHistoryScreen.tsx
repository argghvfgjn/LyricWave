import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ArtworkTile } from '../components/ArtworkTile';
import { usePlayer } from '../context/PlayerContext';
import { getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';

export function DailyPickHistoryScreen({ isTablet }: { isTablet?: boolean }) {
  const { theme } = useAppTheme();
  const { width } = useWindowDimensions();
  const isWideTablet = isTablet ?? (Platform.OS !== 'web' && width >= 600);
  const { tracks, dailyPick, language, playTrackList, openPlayer } = usePlayer();
  const s = getStrings(language);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const historyEntries = dailyPick?.history ?? [];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, isWideTablet && styles.contentTablet]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>
          {s.dailyHistoryTitle}
        </Text>
      </View>

      {historyEntries.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Ionicons name="time-outline" size={28} color={theme.colors.textMuted} />
          <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
            {s.dailyHistoryEmpty}
          </Text>
        </View>
      ) : (
        <View style={styles.entriesWrap}>
          {historyEntries.map((entry) => {
            const resolvedTracks = entry.trackIds
              .map((id) => trackById.get(id))
              .filter((t): t is NonNullable<typeof t> => Boolean(t));
            return (
              <View
                key={entry.date}
                style={[
                  styles.entryCard,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <View style={styles.entryHeader}>
                  <Text style={[styles.entryDate, { color: theme.colors.textPrimary }]}>
                    {entry.date}
                  </Text>
                  <Text style={[styles.entryCount, { color: theme.colors.textMuted }]}>
                    {s.tracksCount(resolvedTracks.length)}
                  </Text>
                </View>

                {resolvedTracks.length > 0 ? (
                  resolvedTracks.map((track, idx) => (
                    <Pressable
                      key={`${entry.date}-${track.id}`}
                      onPress={() => {
                        playTrackList(resolvedTracks, idx);
                        openPlayer();
                      }}
                      style={({ pressed }) => [
                        styles.trackRow,
                        { borderTopColor: theme.colors.border },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <ArtworkTile
                        uri={track.artworkUri}
                        palette={track.palette}
                        size={42}
                        borderRadius={8}
                      />
                      <View style={styles.trackMeta}>
                        <Text
                          style={[styles.trackTitle, { color: theme.colors.textPrimary }]}
                          numberOfLines={1}
                        >
                          {track.title}
                        </Text>
                        <Text
                          style={[styles.trackArtist, { color: theme.colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {track.artist}
                        </Text>
                      </View>
                      <Ionicons name="play" size={16} color={theme.colors.textMuted} />
                    </Pressable>
                  ))
                ) : (
                  <Text
                    style={[
                      styles.removedHint,
                      { color: theme.colors.textMuted, borderTopColor: theme.colors.border },
                    ]}
                  >
                    {entry.trackIds.length} {language === 'ja' ? '曲（削除済み）' : 'tracks (removed)'}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 120,
    gap: 14,
  },
  contentTablet: {
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 24,
  },
  headerBlock: {
    paddingHorizontal: 2,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 36,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '600',
  },
  entriesWrap: {
    gap: 12,
  },
  entryCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  entryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  entryDate: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  entryCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  trackMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  trackTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  trackArtist: {
    fontSize: 12,
    fontWeight: '500',
  },
  removedHint: {
    fontSize: 12,
    fontWeight: '500',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
