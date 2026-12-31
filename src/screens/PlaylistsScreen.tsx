import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import {
  PredictiveDetailShell,
  PredictiveDetailShellHandle,
} from '../components/PredictiveDetailShell';
import { formatTimeMs } from '../components/ProgressBar';
import { usePlayer } from '../context/PlayerContext';
import { getStrings } from '../i18n/strings';
import { useAppTheme } from '../theme/theme';
import { Playlist, Track } from '../types/music';

export const PlaylistsScreen = React.memo(function PlaylistsScreen({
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
    playlists,
    currentTrack,
    isPlaying,
    isPlayerOpen,
    lightweightMode,
    language,
    createPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    playTrackList,
    openPlayer,
  } = usePlayer();
  const s = getStrings(language);

  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const detailShellRef = useRef<PredictiveDetailShellHandle>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Playlist | null>(null);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    if (selectedPlaylistId !== null) {
      onRegisterBackHandler(() => {
        if (detailShellRef.current) {
          detailShellRef.current.dismiss();
        } else {
          setSelectedPlaylistId(null);
        }
        return true;
      });
    } else {
      onRegisterBackHandler(null);
    }
    return () => onRegisterBackHandler(null);
  }, [selectedPlaylistId, onRegisterBackHandler]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId]
  );
  const selectedTrackIdSet = useMemo(
    () => new Set(selectedPlaylist?.trackIds ?? []),
    [selectedPlaylist]
  );

  const selectedTracks = useMemo<Track[]>(() => {
    if (!selectedPlaylist) return [];
    return selectedPlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [selectedPlaylist, trackById]);

  const handleCreate = () => {
    const created = createPlaylist(newName);
    if (created) {
      setNewName('');
      setCreateOpen(false);
      setSelectedPlaylistId(created.id);
    }
  };

  const detailNode = selectedPlaylist ? (
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <FlatList
          data={selectedTracks}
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
                <Ionicons
                  name="chevron-back"
                  size={20}
                  color={theme.colors.textPrimary}
                />
                <Text style={[styles.backText, { color: theme.colors.textPrimary }]}>
                  {s.playlistsTitle}
                </Text>
              </Pressable>

              <View style={styles.titleRow}>
                <View style={styles.titleMeta}>
                  <Text
                    style={[styles.pageTitle, { color: theme.colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {selectedPlaylist.name}
                  </Text>
                  <Text style={[styles.subCount, { color: theme.colors.textMuted }]}>
                    {s.tracksCount(selectedTracks.length)}
                  </Text>
                </View>

                <Pressable
                  onPress={() => setPendingDelete(selectedPlaylist)}
                  style={[styles.iconCircle, { borderColor: theme.colors.border }]}
                  accessibilityLabel={s.delete}
                >
                  <Ionicons name="trash-outline" size={18} color={theme.colors.danger} />
                </Pressable>
              </View>

              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => {
                    if (selectedTracks.length > 0) {
                      playTrackList(selectedTracks, 0);
                      openPlayer();
                    }
                  }}
                  disabled={selectedTracks.length === 0}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: theme.colors.accent,
                      opacity: selectedTracks.length === 0 ? 0.45 : 1,
                    },
                  ]}
                >
                  <Ionicons name="play" size={16} color={theme.colors.accentText} />
                  <Text style={[styles.actionBtnText, { color: theme.colors.accentText }]}>
                    {s.play}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setAddModalOpen(true)}
                  style={[
                    styles.actionBtn,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <Ionicons name="add" size={18} color={theme.colors.textPrimary} />
                  <Text style={[styles.actionBtnText, { color: theme.colors.textPrimary }]}>
                    {s.playlistAddTracks}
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
                  playTrackList(selectedTracks, index);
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
                    {item.artist}
                  </Text>
                </View>
                <Text style={[styles.durText, { color: theme.colors.textMuted }]}>
                  {item.durationSec > 0 ? formatTimeMs(item.durationSec * 1000) : '--:--'}
                </Text>
                <Pressable
                  onPress={() => removeTrackFromPlaylist(selectedPlaylist.id, item.id)}
                  hitSlop={10}
                  style={styles.removeBtn}
                  accessibilityLabel={s.delete}
                >
                  <Ionicons name="close" size={17} color={theme.colors.textMuted} />
                </Pressable>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="list-outline" size={44} color={theme.colors.textMuted} />
              <Text style={[styles.emptySub, { color: theme.colors.textSecondary }]}>
                {s.playlistEmptyTracks}
              </Text>
            </View>
          }
        />

        {/* Add tracks modal */}
        <Modal
          visible={addModalOpen}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setAddModalOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View
              style={[
                styles.pickerCard,
                {
                  backgroundColor: theme.isDark ? '#18181B' : '#FFFFFF',
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <View style={styles.pickerHeader}>
                <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
                  {s.playlistAddTracks}
                </Text>
                <Pressable onPress={() => setAddModalOpen(false)} hitSlop={8}>
                  <Text style={[styles.doneLink, { color: theme.colors.accent }]}>
                    {s.done}
                  </Text>
                </Pressable>
              </View>
              <FlatList
                data={tracks}
                keyExtractor={(item) => item.id}
                style={styles.pickerList}
                windowSize={7}
                initialNumToRender={12}
                maxToRenderPerBatch={10}
                removeClippedSubviews={Platform.OS !== 'web'}
                renderItem={({ item }) => {
                  const alreadyIn = selectedTrackIdSet.has(item.id);
                  return (
                    <Pressable
                      onPress={() => {
                        if (alreadyIn) {
                          removeTrackFromPlaylist(selectedPlaylist.id, item.id);
                        } else {
                          addTrackToPlaylist(selectedPlaylist.id, item.id);
                        }
                      }}
                      style={styles.pickerRow}
                    >
                      <ArtworkTile
                        uri={item.artworkUri}
                        palette={item.palette}
                        size={42}
                        borderRadius={8}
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
                        name={alreadyIn ? 'checkmark-circle' : 'add-circle-outline'}
                        size={22}
                        color={alreadyIn ? theme.colors.accent : theme.colors.textMuted}
                      />
                    </Pressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>

        {/* Delete confirmation modal */}
        <Modal
          visible={pendingDelete !== null}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setPendingDelete(null)}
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
                {s.playlistDeleteConfirmTitle}
              </Text>
              {pendingDelete ? (
                <Text style={[styles.modalBody, { color: theme.colors.textSecondary }]}>
                  {s.playlistDeleteConfirmBody(pendingDelete.name)}
                </Text>
              ) : null}
              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setPendingDelete(null)}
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
                  onPress={() => {
                    if (pendingDelete) {
                      deletePlaylist(pendingDelete.id);
                      if (selectedPlaylistId === pendingDelete.id) {
                        setSelectedPlaylistId(null);
                      }
                    }
                    setPendingDelete(null);
                  }}
                  style={[styles.modalBtn, { backgroundColor: theme.colors.danger }]}
                >
                  <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                    {s.delete}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
      </Modal>
      </View>
  ) : null;

  return (
    <PredictiveDetailShell
      ref={detailShellRef}
      visible={selectedPlaylist !== null}
      width={width}
      backgroundColor={theme.colors.background}
      lightweightMode={lightweightMode}
      onDismissComplete={() => setSelectedPlaylistId(null)}
      detail={detailNode}
    >
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <FlatList
        data={playlists}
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
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => {
                setNewName('');
                setCreateOpen(true);
              }}
              style={[styles.newBtn, { backgroundColor: theme.colors.accent }]}
            >
              <Ionicons name="add" size={16} color={theme.colors.accentText} />
              <Text style={[styles.newBtnText, { color: theme.colors.accentText }]}>
                {s.createPlaylistBtn}
              </Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => {
          const firstTrack = item.trackIds
            .map((id) => trackById.get(id))
            .find((t): t is Track => Boolean(t));
          const validCount = item.trackIds.filter((id) => trackById.has(id)).length;
          return (
            <Pressable
              onPress={() => setSelectedPlaylistId(item.id)}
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
                uri={firstTrack?.artworkUri}
                palette={firstTrack?.palette ?? ['#27272A', '#18181B', '#09090B']}
                size={52}
                borderRadius={12}
              />
              <View style={styles.trackMeta}>
                <Text
                  style={[styles.groupTitle, { color: theme.colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <Text style={[styles.trackArtist, { color: theme.colors.textSecondary }]}>
                  {s.tracksCount(validCount)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Ionicons
              name="albums-outline"
              size={44}
              color={theme.colors.textMuted}
            />
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              {s.playlistsEmptyTitle}
            </Text>
            <Text style={[styles.emptySub, { color: theme.colors.textSecondary }]}>
              {s.playlistsEmptySub}
            </Text>
          </View>
        }
      />

      <Modal
        visible={createOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setCreateOpen(false)}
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
              {s.createPlaylistTitle}
            </Text>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder={s.playlistNamePlaceholder}
              placeholderTextColor={theme.colors.textMuted}
              autoFocus
              style={[
                styles.nameInput,
                {
                  color: theme.colors.textPrimary,
                  backgroundColor: theme.colors.background,
                  borderColor: theme.colors.border,
                },
              ]}
              onSubmitEditing={handleCreate}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setCreateOpen(false)}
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
                onPress={handleCreate}
                disabled={!newName.trim()}
                style={[
                  styles.modalBtn,
                  {
                    backgroundColor: theme.colors.accent,
                    opacity: newName.trim() ? 1 : 0.45,
                  },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: theme.colors.accentText }]}>
                  {s.createBtn}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: 4,
  },
  detailHeader: { gap: 12, marginBottom: 8 },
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
  titleMeta: { flex: 1, minWidth: 0 },
  pageTitle: { fontSize: 28, fontWeight: '900', letterSpacing: -0.5 },
  subCount: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionBtnText: { fontSize: 14, fontWeight: '800' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  newBtnText: { fontSize: 13, fontWeight: '800' },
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
  removeBtn: { padding: 4 },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  emptySub: { fontSize: 13, textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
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
  pickerCard: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '78%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  doneLink: { fontSize: 14, fontWeight: '800' },
  pickerList: { maxHeight: 420 },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalBody: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  nameInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '600',
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: { fontSize: 14, fontWeight: '800' },
});
