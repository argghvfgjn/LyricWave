import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppLanguage, getStrings } from '../i18n/strings';
import { RepeatMode, Track } from '../types/music';
import { ArtworkTile } from './ArtworkTile';

interface QueueViewProps {
  queue: Track[];
  history: Track[];
  allTracks: Track[];
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  language?: AppLanguage;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutoplay: () => void;
  onPlayTrack: (track: Track) => void;
  onMoveItem: (fromIdx: number, toIdx: number) => void;
  onRemoveItem: (index: number) => void;
  onAddTrack: (track: Track) => void;
  onClearHistory: () => void;
}

const QueueRow = React.memo(function QueueRow({
  item,
  index,
  isFirst,
  isLast,
  moveUpA11y,
  moveDownA11y,
  removeA11y,
  onPlayTrack,
  onMoveItem,
  onRequestDelete,
}: {
  item: Track;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  moveUpA11y: string;
  moveDownA11y: string;
  removeA11y: string;
  onPlayTrack: (track: Track) => void;
  onMoveItem: (fromIdx: number, toIdx: number) => void;
  onRequestDelete: (index: number, track: Track) => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => onPlayTrack(item)}
    >
      <ArtworkTile uri={item.artworkUri} palette={item.palette} size={48} borderRadius={8} />
      <View style={styles.rowMeta}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={styles.rowArtist} numberOfLines={1}>
          {item.artist}
        </Text>
      </View>
      <View style={styles.reorderGroup}>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            onMoveItem(index, Math.max(0, index - 1));
          }}
          disabled={isFirst}
          style={[styles.reorderBtn, isFirst && { opacity: 0.25 }]}
          hitSlop={6}
          accessibilityLabel={moveUpA11y}
        >
          <Ionicons name="chevron-up" size={16} color="rgba(255,255,255,0.85)" />
        </Pressable>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            onMoveItem(index, index + 1);
          }}
          disabled={isLast}
          style={[styles.reorderBtn, isLast && { opacity: 0.25 }]}
          hitSlop={6}
          accessibilityLabel={moveDownA11y}
        >
          <Ionicons name="chevron-down" size={16} color="rgba(255,255,255,0.85)" />
        </Pressable>
        <Pressable
          onPress={(e) => {
            e.stopPropagation?.();
            onRequestDelete(index, item);
          }}
          style={styles.reorderBtn}
          hitSlop={6}
          accessibilityLabel={removeA11y}
        >
          <Ionicons name="close" size={16} color="rgba(255,255,255,0.65)" />
        </Pressable>
      </View>
    </Pressable>
  );
});

/**
 * Queue & History view:
 * - Three pill toggles (Shuffle, Repeat, Autoplay)
 * - "履歴" (History) with "消去" (Clear)
 * - Virtualized FlatList for Up Next so 500-track queues never mount hundreds of hidden ArtworkTiles
 */
export function QueueView({
  queue,
  history,
  allTracks,
  shuffle,
  repeatMode,
  autoplay,
  language = 'ja',
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutoplay,
  onPlayTrack,
  onMoveItem,
  onRemoveItem,
  onAddTrack,
  onClearHistory,
}: QueueViewProps) {
  const s = getStrings(language);
  const insets = useSafeAreaInsets();
  const [showHistory, setShowHistory] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    index: number;
    track: Track;
  } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [addedCounts, setAddedCounts] = useState<Record<string, number>>({});

  const filteredLibrary = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
    );
  }, [allTracks, pickerQuery]);

  const openAddModal = () => {
    setPickerQuery('');
    setAddedCounts({});
    setShowAddModal(true);
  };

  const handlePickTrack = (track: Track) => {
    onAddTrack(track);
    setAddedCounts((prev) => ({
      ...prev,
      [track.id]: (prev[track.id] || 0) + 1,
    }));
  };

  const handleRequestDelete = useCallback((index: number, track: Track) => {
    setPendingDelete({ index, track });
  }, []);

  const renderQueueItem = useCallback(
    ({ item, index }: { item: Track; index: number }) => (
      <QueueRow
        item={item}
        index={index}
        isFirst={index === 0}
        isLast={index === queue.length - 1}
        moveUpA11y={s.moveUpA11y}
        moveDownA11y={s.moveDownA11y}
        removeA11y={s.removeFromQueueA11y}
        onPlayTrack={onPlayTrack}
        onMoveItem={onMoveItem}
        onRequestDelete={handleRequestDelete}
      />
    ),
    [queue.length, s.moveUpA11y, s.moveDownA11y, s.removeFromQueueA11y, onPlayTrack, onMoveItem, handleRequestDelete]
  );

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    // Guard against queue shifting (e.g. track auto-advance) while dialog was open
    if (queue[pendingDelete.index]?.id === pendingDelete.track.id) {
      onRemoveItem(pendingDelete.index);
    } else {
      const relocatedIdx = queue.findIndex((t) => t.id === pendingDelete.track.id);
      if (relocatedIdx >= 0) {
        onRemoveItem(relocatedIdx);
      }
    }
    setPendingDelete(null);
  };

  return (
    <View style={styles.root}>
      {/* Top 3 pill toggles */}
      <View style={styles.pillRow}>
        <Pressable
          onPress={onToggleShuffle}
          style={[styles.togglePill, shuffle && styles.togglePillActive]}
          accessibilityLabel={s.shuffleA11y}
        >
          <Ionicons
            name="shuffle"
            size={20}
            color={shuffle ? '#0B1A33' : 'rgba(255,255,255,0.9)'}
          />
        </Pressable>

        <Pressable
          onPress={onCycleRepeat}
          style={[styles.togglePill, repeatMode !== 'off' && styles.togglePillActive]}
          accessibilityLabel={s.repeatCycleA11y}
        >
          <View style={styles.repeatWrap}>
            <Ionicons
              name="repeat"
              size={20}
              color={repeatMode !== 'off' ? '#0B1A33' : 'rgba(255,255,255,0.9)'}
            />
            {repeatMode === 'one' ? (
              <Text style={styles.repeatOneBadge}>1</Text>
            ) : null}
          </View>
        </Pressable>

        <Pressable
          onPress={onToggleAutoplay}
          style={[styles.togglePill, autoplay && styles.togglePillActive]}
          accessibilityLabel={s.autoplayA11y}
        >
          <Ionicons
            name="infinite"
            size={22}
            color={autoplay ? '#0B1A33' : 'rgba(255,255,255,0.9)'}
          />
        </Pressable>
      </View>

      {/* History header row */}
      <View style={styles.historyHeader}>
        <Pressable
          style={styles.historyToggle}
          onPress={() => setShowHistory((st) => !st)}
        >
          <Text style={styles.sectionTitle}>{s.historyTitle}</Text>
          <Text style={styles.historyCount}>({history.length})</Text>
          <Ionicons
            name={showHistory ? 'chevron-up' : 'chevron-down'}
            size={16}
            color="rgba(255,255,255,0.75)"
          />
        </Pressable>
        {history.length > 0 ? (
          <Pressable onPress={onClearHistory} hitSlop={8}>
            <Text style={styles.clearLink}>{s.clearLink}</Text>
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={queue}
        keyExtractor={(item, idx) => `q-${item.id}-${idx}`}
        renderItem={renderQueueItem}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        windowSize={7}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        removeClippedSubviews={Platform.OS !== 'web'}
        ListHeaderComponent={
          <>
            {showHistory ? (
              <View style={styles.historyList}>
                {history.length === 0 ? (
                  <Text style={styles.emptySubText}>{s.noHistory}</Text>
                ) : (
                  history.map((item) => (
                    <Pressable
                      key={`hist-${item.id}`}
                      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                      onPress={() => onPlayTrack(item)}
                    >
                      <ArtworkTile uri={item.artworkUri} palette={item.palette} size={46} borderRadius={8} />
                      <View style={styles.rowMeta}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={styles.rowArtist} numberOfLines={1}>
                          {item.artist}
                        </Text>
                      </View>
                      <Ionicons name="play-circle-outline" size={22} color="rgba(255,255,255,0.65)" />
                    </Pressable>
                  ))
                )}
              </View>
            ) : null}

            {/* Up Next Section header */}
            <View style={styles.upNextHeaderRow}>
              <View style={styles.upNextTitleGroup}>
                <Text style={styles.sectionTitle}>{s.upNextTitle}</Text>
                <Text style={styles.upNextSubtitle}>
                  {queue.length > 0 ? s.upNextCount(queue.length) : s.upNextEmptyTitle}
                </Text>
              </View>
              <Pressable
                onPress={openAddModal}
                style={({ pressed }) => [
                  styles.addTrackBtn,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.97 }] },
                ]}
                accessibilityLabel={s.addTrackA11y}
              >
                <Ionicons name="add" size={16} color="#0B1A33" />
                <Text style={styles.addTrackBtnText}>{s.addTrackBtn}</Text>
              </Pressable>
            </View>
          </>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptySubText}>
              {autoplay ? s.queueEmptyAutoplay : s.queueEmptyManual}
            </Text>
          </View>
        }
      />

      {/* Delete Confirmation Dialog */}
      <Modal
        visible={pendingDelete !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setPendingDelete(null)}
      >
        <Pressable
          style={styles.dialogBackdrop}
          onPress={() => setPendingDelete(null)}
        >
          <Pressable style={styles.dialogCard} onPress={() => {}}>
            <Text style={styles.dialogTitle}>{s.confirmRemoveTitle}</Text>
            {pendingDelete ? (
              <Text style={styles.dialogBody} numberOfLines={2}>
                {s.confirmRemoveBody(pendingDelete.track.title)}
              </Text>
            ) : null}
            <View style={styles.dialogBtnRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.dialogCancelBtn,
                  pressed && { opacity: 0.78 },
                ]}
                onPress={() => setPendingDelete(null)}
              >
                <Text style={styles.dialogCancelText}>{s.cancel}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.dialogDeleteBtn,
                  pressed && { opacity: 0.82 },
                ]}
                onPress={handleConfirmDelete}
              >
                <Text style={styles.dialogDeleteText}>{s.delete}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Add Track to Queue Picker Modal */}
      <Modal
        visible={showAddModal}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setShowAddModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.pickerOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.pickerDismissZone}
            onPress={() => setShowAddModal(false)}
          />
          <View
            style={[
              styles.pickerSheet,
              { paddingBottom: Math.max(24, insets.bottom + 14) },
            ]}
          >
            <View style={styles.pickerHandle} />
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{s.pickerTitle}</Text>
              <Pressable
                onPress={() => setShowAddModal(false)}
                style={({ pressed }) => [
                  styles.pickerDoneBtn,
                  pressed && { opacity: 0.75 },
                ]}
                accessibilityLabel={s.close}
              >
                <Text style={styles.pickerDoneText}>{s.done}</Text>
              </Pressable>
            </View>

            <View style={styles.pickerSearchBox}>
              <Ionicons name="search" size={16} color="rgba(255,255,255,0.52)" />
              <TextInput
                value={pickerQuery}
                onChangeText={setPickerQuery}
                placeholder={s.pickerSearchPlaceholder}
                placeholderTextColor="rgba(255,255,255,0.45)"
                style={styles.pickerSearchInput}
              />
              {pickerQuery.length > 0 ? (
                <Pressable onPress={() => setPickerQuery('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.52)" />
                </Pressable>
              ) : null}
            </View>

            <FlatList
              data={filteredLibrary}
              keyExtractor={(item) => item.id}
              style={styles.pickerList}
              contentContainerStyle={styles.pickerListContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              windowSize={7}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              removeClippedSubviews={Platform.OS !== 'web'}
              renderItem={({ item }) => {
                const count = addedCounts[item.id] || 0;
                return (
                  <Pressable
                    style={({ pressed }) => [
                      styles.pickerRow,
                      pressed && styles.rowPressed,
                    ]}
                    onPress={() => handlePickTrack(item)}
                  >
                    <ArtworkTile
                      uri={item.artworkUri}
                      palette={item.palette}
                      size={44}
                      borderRadius={8}
                    />
                    <View style={styles.rowMeta}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.rowArtist} numberOfLines={1}>
                        {item.artist}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.pickerAddBadge,
                        count > 0 && styles.pickerAddBadgeAdded,
                      ]}
                    >
                      <Ionicons
                        name={count > 0 ? 'checkmark' : 'add'}
                        size={17}
                        color={count > 0 ? '#0B1A33' : '#FFFFFF'}
                      />
                      {count > 1 ? (
                        <Text style={styles.pickerAddedCountText}>+{count}</Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              }}
              ListEmptyComponent={
                <View style={styles.pickerEmpty}>
                  <Text style={styles.emptySubText}>
                    {allTracks.length === 0
                      ? s.pickerEmptyLibrary
                      : s.pickerEmptyNoMatch}
                  </Text>
                </View>
              }
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
  },
  pillRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  togglePill: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  togglePillActive: {
    backgroundColor: 'rgba(208, 228, 255, 0.94)',
  },
  repeatWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  repeatOneBadge: {
    color: '#0B1A33',
    fontSize: 11,
    fontWeight: '900',
    marginLeft: 2,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  historyToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  historyCount: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 13,
    fontWeight: '600',
  },
  clearLink: {
    color: 'rgba(195, 224, 255, 0.94)',
    fontSize: 14,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  historyList: {
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.16)',
  },
  upNextHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  upNextTitleGroup: {
    flex: 1,
    minWidth: 0,
  },
  upNextSubtitle: {
    color: 'rgba(255,255,255,0.62)',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  addTrackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(208, 228, 255, 0.94)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addTrackBtnText: {
    color: '#0B1A33',
    fontSize: 12.5,
    fontWeight: '800',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 12,
    gap: 12,
  },
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  rowMeta: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  rowArtist: {
    color: 'rgba(255,255,255,0.66)',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  reorderGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  reorderBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 18,
  },
  emptySubText: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 13,
    lineHeight: 19,
  },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#18181B',
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    gap: 10,
  },
  dialogTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  dialogBody: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
  },
  dialogBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  dialogCancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogCancelText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  dialogDeleteBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogDeleteText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  pickerDismissZone: {
    flex: 1,
  },
  pickerSheet: {
    backgroundColor: '#141417',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    maxHeight: '78%',
    minHeight: 360,
  },
  pickerHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  pickerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  pickerDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  pickerDoneText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  pickerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 10,
  },
  pickerSearchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '500',
  },
  pickerList: {
    flex: 1,
  },
  pickerListContent: {
    paddingBottom: 16,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  pickerAddBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minWidth: 32,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  pickerAddBadgeAdded: {
    backgroundColor: 'rgba(208, 228, 255, 0.94)',
  },
  pickerAddedCountText: {
    color: '#0B1A33',
    fontSize: 11,
    fontWeight: '800',
  },
  pickerEmpty: {
    paddingVertical: 32,
    alignItems: 'center',
  },
});
