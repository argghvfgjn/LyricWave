import { Ionicons } from '@expo/vector-icons';
import React from 'react';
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
import { formatTimeMs } from '../components/ProgressBar';
import { usePlayer } from '../context/PlayerContext';
import { useAppTheme } from '../theme/theme';

export function DeletedTracksScreen({ isTablet }: { isTablet?: boolean }) {
  const { theme } = useAppTheme();
  const { width } = useWindowDimensions();
  const isWideTablet = isTablet ?? (Platform.OS !== 'web' && width >= 600);
  const {
    deletedTracks,
    language,
    restoreDeletedTrack,
    restoreAllDeletedTracks,
  } = usePlayer();
  const isEn = language === 'en';

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, isWideTablet && styles.contentTablet]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerBlock}>
        <View style={styles.headerRow}>
          <Text style={[styles.pageTitle, { color: theme.colors.textPrimary }]}>
            {isEn ? 'Deleted Tracks' : '削除した曲'}
          </Text>
          {deletedTracks.length > 1 ? (
            <Pressable
              onPress={restoreAllDeletedTracks}
              style={({ pressed }) => [
                styles.restoreAllBtn,
                {
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <Ionicons name="refresh" size={14} color={theme.colors.accent} />
              <Text style={[styles.restoreAllText, { color: theme.colors.accent }]}>
                {isEn ? 'Restore All' : 'すべて復元'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.pageSub, { color: theme.colors.textMuted }]}>
          {isEn
            ? 'Hidden tracks are skipped during rescans until you restore them.'
            : '削除した曲はブラックリストに保存され、復元するまで再スキャンでも検出されません。'}
        </Text>
      </View>

      {deletedTracks.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Ionicons name="trash-outline" size={28} color={theme.colors.textMuted} />
          <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
            {isEn ? 'No deleted tracks' : '削除した曲はありません'}
          </Text>
        </View>
      ) : (
        <View
          style={[
            styles.listCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          {deletedTracks.map((track, idx) => (
            <View
              key={track.id}
              style={[
                styles.trackRow,
                idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
              ]}
            >
              <ArtworkTile
                uri={track.artworkUri}
                palette={track.palette}
                size={46}
                borderRadius={9}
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
                  {track.durationSec > 0 ? ` · ${formatTimeMs(track.durationSec * 1000)}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => restoreDeletedTrack(track.id)}
                style={({ pressed }) => [
                  styles.restoreBtn,
                  {
                    backgroundColor: theme.colors.accent,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={isEn ? `Restore ${track.title}` : `${track.title}を復元`}
              >
                <Text style={[styles.restoreBtnText, { color: theme.colors.accentText }]}>
                  {isEn ? 'Restore' : '復元'}
                </Text>
              </Pressable>
            </View>
          ))}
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
    paddingTop: 8,
    paddingBottom: 120,
    gap: 14,
  },
  contentTablet: {
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  headerBlock: {
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  pageSub: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  restoreAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  restoreAllText: {
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 38,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
    fontWeight: '600',
  },
  listCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  trackMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  trackTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  trackArtist: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  restoreBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  restoreBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
