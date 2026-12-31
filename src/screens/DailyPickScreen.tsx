import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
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
import { EqualizerBars } from '../components/EqualizerBars';
import { formatTimeMs } from '../components/ProgressBar';
import { usePlayer } from '../context/PlayerContext';
import { formatDailyDate, getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';

/**
 * Clean "今日の3曲" tab.
 * Streak suppression (never 3 days in a row, drastically lowered on day 2)
 * runs silently in `dailyPick.ts` with no noisy debug/telemetry UI.
 */
export const DailyPickScreen = React.memo(function DailyPickScreen({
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
    dailyPick,
    language,
    playTrackList,
    openPlayer,
  } = usePlayer();
  const s = getStrings(language);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const todayTracks = (dailyPick?.tracks ?? []).map((t) => trackById.get(t.id) ?? t);
  const heroPalette = todayTracks[0]?.palette ?? ['#18181B', '#09090B', '#000000'];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={[styles.content, isWideTablet && styles.contentTablet]}
      showsVerticalScrollIndicator={false}
    >
      {dailyPick ? (
        <View style={styles.headerBlock}>
          <Text style={[styles.dateText, { color: theme.colors.textMuted }]}>
            {formatDailyDate(dailyPick.date, language)}
          </Text>
        </View>
      ) : null}

      {/* Clean Hero Card */}
      <LinearGradient
        colors={[heroPalette[0], heroPalette[1], '#0A0A0C']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroCard}
      >
        {todayTracks.length > 0 ? (
          <View style={styles.artStackRow}>
            {todayTracks.map((t, idx) => (
              <View
                key={t.id}
                style={[
                  styles.stackItem,
                  idx > 0 && { marginLeft: -16 },
                  { zIndex: 3 - idx },
                ]}
              >
                <ArtworkTile
                  uri={t.artworkUri}
                  palette={t.palette}
                  size={68}
                  borderRadius={14}
                />
              </View>
            ))}
          </View>
        ) : null}

        <Pressable
          onPress={() => {
            if (todayTracks.length > 0) {
              playTrackList(todayTracks, 0);
              openPlayer();
            }
          }}
          disabled={todayTracks.length === 0}
          style={({ pressed }) => [
            styles.playAllBtn,
            pressed && { transform: [{ scale: 0.98 }], opacity: 0.92 },
          ]}
        >
          <Ionicons name="play" size={18} color="#0A0A0C" />
          <Text style={styles.playAllText}>{s.play}</Text>
        </Pressable>
        {todayTracks.length === 0 ? (
          <Text style={{ color: 'rgba(255,255,255,0.68)', fontSize: 13, fontWeight: '600' }}>
            {s.dailyEmpty}
          </Text>
        ) : null}
      </LinearGradient>

      {/* 3 Tracks */}
      <View style={styles.listWrap}>
        {todayTracks.map((track, idx) => {
          const isCurrent = currentTrack?.id === track.id;
          return (
            <Pressable
              key={track.id}
              onPress={() => {
                playTrackList(todayTracks, idx);
                openPlayer();
              }}
              style={({ pressed }) => [
                styles.pickCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: isCurrent ? theme.colors.accent : theme.colors.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={[styles.trackNumber, { color: theme.colors.textMuted }]}>
                {idx + 1}
              </Text>
              <View style={styles.artWrap}>
                <ArtworkTile
                  uri={track.artworkUri}
                  palette={track.palette}
                  size={56}
                  borderRadius={10}
                />
                {isCurrent ? (
                  <View
                    style={[
                      styles.playingBadge,
                      {
                        backgroundColor: theme.colors.accent,
                        borderColor: theme.colors.surface,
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
              <View style={styles.pickMeta}>
                <Text
                  style={[styles.pickTitle, { color: theme.colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {track.title}
                </Text>
                <Text
                  style={[styles.pickArtist, { color: theme.colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {track.artist}
                </Text>
                <Text
                  style={[styles.pickAlbum, { color: theme.colors.textMuted }]}
                  numberOfLines={1}
                >
                  {track.album} · {formatTimeMs(track.durationSec * 1000)}
                </Text>
              </View>
              <Ionicons name="play" size={18} color={theme.colors.textPrimary} />
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 120,
    gap: 16,
  },
  contentTablet: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 28,
  },
  headerBlock: {
    gap: 2,
  },
  dateText: {
    fontSize: 13,
    fontWeight: '700',
  },
  heroCard: {
    borderRadius: 22,
    padding: 20,
    gap: 18,
    alignItems: 'center',
  },
  artStackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  stackItem: {
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  playAllBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    height: 46,
    borderRadius: 13,
  },
  playAllText: {
    color: '#0A0A0C',
    fontSize: 15,
    fontWeight: '800',
  },
  listWrap: {
    gap: 10,
  },
  pickCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    paddingRight: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  trackNumber: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: 18,
    textAlign: 'center',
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
  pickMeta: {
    flex: 1,
    minWidth: 0,
  },
  pickTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  pickArtist: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  pickAlbum: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  historyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    marginTop: 4,
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  historyRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 3,
  },
  historyDate: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  historyTitles: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
});
