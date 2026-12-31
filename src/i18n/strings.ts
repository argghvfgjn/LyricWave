export type AppLanguage = 'ja' | 'en';

export interface AppStrings {
  // Common
  cancel: string;
  delete: string;
  close: string;
  done: string;
  play: string;
  backToHome: string;
  tracksCount: (n: number) => string;
  itemsCount: (n: number) => string;

  // Top category tabs
  tabHome: string;
  tabFavorites: string;
  tabDaily: string;
  tabPlaylists: string;
  tabTracks: string;
  tabArtists: string;
  tabFolders: string;

  // Playlists / Artists / Folders
  playlistsTitle: string;
  createPlaylistBtn: string;
  createPlaylistTitle: string;
  playlistNamePlaceholder: string;
  createBtn: string;
  playlistsEmptyTitle: string;
  playlistsEmptySub: string;
  playlistDeleteConfirmTitle: string;
  playlistDeleteConfirmBody: (name: string) => string;
  playlistAddTracks: string;
  playlistEmptyTracks: string;
  artistsTitle: string;
  artistsEmptyTitle: string;
  artistsEmptySub: string;
  unknownArtist: string;
  foldersTitle: string;
  foldersEmptyTitle: string;
  foldersEmptySub: string;
  rootFolderLabel: string;
  backLabel: string;

  // Equalizer
  sectionAudio: string;
  equalizerTitle: string;
  equalizerDesc: string;
  equalizerOpenBtn: string;
  equalizerUnsupported: string;
  equalizerFailed: string;

  // Home / LibraryScreen
  searchPlaceholder: string;
  scanDevice: string;
  addFiles: string;
  filterAll: string;
  filterFavorites: string;
  emptyLibraryTitle: string;
  emptyLibrarySub: string;
  openSettingsA11y: string;
  toggleFavoriteA11y: (title: string) => string;

  // FavoritesLibraryScreen
  favoritesTitle: string;
  favoritesEmptyTitle: string;
  favoritesEmptySub: string;
  recentlyPlayed: string;
  removeFavoriteA11y: string;

  // DailyPickScreen
  dailyTitle: string;
  historyTitle: string;
  dailyEmpty: string;
  dailyHistoryTitle: string;
  dailyHistoryMenuDesc: string;
  dailyHistoryEmpty: string;

  // SettingsScreen
  settingsTitle: string;
  sectionAppearance: string;
  themeLight: string;
  themeDark: string;
  themeSystem: string;
  sectionLanguage: string;
  languageJa: string;
  languageEn: string;
  sectionLyricsLayout: string;
  furiganaTitle: string;
  furiganaDesc: string;
  splitScreenTitle: string;
  splitScreenDesc: string;
  sectionPerformance: string;
  lightweightModeTitle: string;
  lightweightModeDesc: string;
  refreshRateTitle: string;
  refreshRateAuto: (detectedHz: number) => string;
  refreshRateDesc: string;
  sectionUpdate: string;
  versionLabel: string;
  channelLabel: string;
  checkEasUpdate: string;
  updateWebUnsupported: string;
  updateDevUnsupported: string;
  updateChecking: string;
  updateUpToDate: string;
  updateDownloading: string;
  updateFailedPrefix: string;
  sectionCache: string;
  cacheMetaLine: (lyricsCount: number, artCount: number) => string;
  clearCacheBtn: string;
  clearCacheSuccess: string;
  clearCacheModalTitle: string;
  clearCacheModalBody: (lyricsCount: number, artCount: number) => string;
  confirmDeleteBtn: string;

  // Player / NowPlayingModal
  openPlayerA11y: string;
  openLyricsA11y: string;
  showLyricsA11y: string;
  expandArtworkA11y: string;
  playA11y: string;
  pauseA11y: string;
  prevTrackA11y: string;
  nextTrackA11y: string;
  toggleFavoriteBtnA11y: string;
  toggleLyricsA11y: string;
  toggleFuriganaA11y: string;
  toggleQueueA11y: string;
  repeatOffA11y: string;
  repeatAllA11y: string;
  repeatOneA11y: string;
  kanaLabel: string;
  lyricsSourceLabel: (source: string) => string;
  lyricsToolsA11y: string;
  lyricsToolsTitle: string;
  lyricsOffsetTitle: string;
  lyricsOffsetReset: string;
  lyricsRefetchAltBtn: string;
  lyricsImportFileBtn: string;
  lyricsPasteBtn: string;
  lyricsPastePlaceholder: string;
  lyricsPasteSaveBtn: string;
  lyricsCancelBtn: string;
  lyricsRevertAutoBtn: string;
  lyricsSearchingAlternative: string;
  lyricsAlternativeLoaded: string;
  lyricsNoAlternativeFound: string;
  customLyricsImported: string;
  customLyricsParseFailed: string;
  lyricsSourceNames: {
    better_lyrics: string;
    ttml_catalog: string;
    lyrics_plus: string;
    lrclib: string;
    embedded: string;
    custom: string;
  };

  // SyncedLyricsView
  loadingLyrics: string;
  noLyrics: string;
  retrySearch: string;
  interludeA11y: string;

  // QueueView
  shuffleA11y: string;
  repeatCycleA11y: string;
  autoplayA11y: string;
  clearLink: string;
  noHistory: string;
  upNextTitle: string;
  upNextCount: (n: number) => string;
  upNextEmptyTitle: string;
  addTrackBtn: string;
  addTrackA11y: string;
  queueEmptyAutoplay: string;
  queueEmptyManual: string;
  moveUpA11y: string;
  moveDownA11y: string;
  removeFromQueueA11y: string;
  confirmRemoveTitle: string;
  confirmRemoveBody: (title: string) => string;
  pickerTitle: string;
  pickerSearchPlaceholder: string;
  pickerEmptyLibrary: string;
  pickerEmptyNoMatch: string;

  // Status / Scanner / Playback messages
  seekbarA11y: string;
  statusPlaying: string;
  statusPaused: string;
  playbackErrorPrefix: string;
  scanWebHint: string;
  scanPermissionDenied: string;
  scanFailedPrefix: string;
  scanLoadedCount: (n: number) => string;
  scanLoadedWithRemoved: (loaded: number, removed: number) => string;
  scanNoAudioFound: string;
  importAddedCount: (n: number) => string;
  importFailedPrefix: string;
}

const JA_STRINGS: AppStrings = {
  cancel: 'キャンセル',
  delete: '削除',
  close: '閉じる',
  done: '完了',
  play: '再生',
  backToHome: 'ホームに戻る',
  tracksCount: (n) => `${n} 曲`,
  itemsCount: (n) => `${n} 件`,

  tabHome: 'ホーム',
  tabFavorites: 'お気に入り',
  tabDaily: '今日の3曲',
  tabPlaylists: 'プレイリスト',
  tabTracks: '曲',
  tabArtists: 'アーティスト',
  tabFolders: 'フォルダ',

  playlistsTitle: 'プレイリスト',
  createPlaylistBtn: '新規作成',
  createPlaylistTitle: 'プレイリストを作成',
  playlistNamePlaceholder: 'プレイリスト名を入力...',
  createBtn: '作成',
  playlistsEmptyTitle: 'プレイリストはまだありません',
  playlistsEmptySub: '「新規作成」から曲リストを作成できます',
  playlistDeleteConfirmTitle: 'プレイリストを削除しますか？',
  playlistDeleteConfirmBody: (name) => `「${name}」を削除します。端末内の音楽ファイルは削除されません。`,
  playlistAddTracks: '曲を追加',
  playlistEmptyTracks: '「曲を追加」からプレイリストに曲を入れられます',
  artistsTitle: 'アーティスト',
  artistsEmptyTitle: 'アーティストがありません',
  artistsEmptySub: '曲を取り込むとアーティスト別に整理されます',
  unknownArtist: '不明なアーティスト',
  foldersTitle: 'フォルダ',
  foldersEmptyTitle: 'フォルダがありません',
  foldersEmptySub: '曲を取り込むとフォルダ別に整理されます',
  rootFolderLabel: 'ローカルファイル',
  backLabel: '戻る',

  sectionAudio: 'オーディオ',
  equalizerTitle: 'イコライザー',
  equalizerDesc: 'Android 標準の音響・イコライザー設定を開きます',
  equalizerOpenBtn: '開く',
  equalizerUnsupported: 'Android 端末で利用できます。',
  equalizerFailed: 'イコライザー設定を開けませんでした。',

  searchPlaceholder: '曲名・アーティスト・アルバムを検索...',
  scanDevice: '端末スキャン',
  addFiles: 'ファイル追加',
  filterAll: 'すべて',
  filterFavorites: 'お気に入り',
  emptyLibraryTitle: '該当する曲がありません',
  emptyLibrarySub: '「端末スキャン」または「ファイル追加」で手元の音楽ファイルを取り込めます',
  openSettingsA11y: '設定を開く',
  toggleFavoriteA11y: (title) => `${title}をお気に入り切替`,

  favoritesTitle: 'お気に入り',
  favoritesEmptyTitle: 'お気に入りはまだありません',
  favoritesEmptySub: '曲の星マークを押すとここに表示されます',
  recentlyPlayed: '最近再生した曲',
  removeFavoriteA11y: 'お気に入り解除',

  dailyTitle: '今日の3曲',
  historyTitle: '履歴',
  dailyEmpty: '曲を取り込むと今日の3曲が選ばれます',
  dailyHistoryTitle: '今日の 3 曲の履歴',
  dailyHistoryMenuDesc: '過去に選ばれた「今日の 3 曲」の一覧を表示します',
  dailyHistoryEmpty: 'まだ履歴はありません',

  settingsTitle: '設定',
  sectionAppearance: '外観',
  themeLight: 'ライト',
  themeDark: 'ダーク',
  themeSystem: 'システム',
  sectionLanguage: '言語',
  languageJa: '日本語',
  languageEn: 'English',
  sectionLyricsLayout: '歌詞・レイアウト',
  furiganaTitle: '英語歌詞のカタカナふりがな',
  furiganaDesc: '端末内辞書で英語の歌詞の下に発音ガイドを表示します',
  splitScreenTitle: 'タブレット左右分割レイアウト',
  splitScreenDesc: '横向きタブレットで左にジャケットと操作、右に歌詞を50%ずつ表示します',
  sectionPerformance: 'パフォーマンス',
  lightweightModeTitle: '軽量モード',
  lightweightModeDesc: '背景の揺らぎや大きな切替演出を抑え、動作を軽快にします（歌詞のスイープは簡易表示で維持）',
  refreshRateTitle: 'リフレッシュレート',
  refreshRateAuto: (hz) => `自動 (${hz}Hz)`,
  refreshRateDesc: '端末の最大リフレッシュレートで自動動作します（プリセットで手動固定も可能）',
  sectionUpdate: 'アップデート',
  versionLabel: 'バージョン',
  channelLabel: 'チャンネル',
  checkEasUpdate: 'EAS アップデートを確認',
  updateWebUnsupported: 'Android / iOS アプリ上で動作します。',
  updateDevUnsupported: '開発モードでは利用できません。',
  updateChecking: '確認中...',
  updateUpToDate: '最新です。',
  updateDownloading: 'アップデートを適用中...',
  updateFailedPrefix: '更新に失敗しました: ',
  sectionCache: 'キャッシュ',
  cacheMetaLine: (l, a) => `歌詞 ${l} 曲・画像 ${a} 件`,
  clearCacheBtn: 'キャッシュを削除',
  clearCacheSuccess: 'すべてのキャッシュを削除しました',
  clearCacheModalTitle: 'キャッシュを削除しますか？',
  clearCacheModalBody: (l, a) =>
    `保存済みの歌詞キャッシュ（${l} 曲）、ふりがなメモリキャッシュ、ロック画面用アートワーク一時キャッシュ（${a} 件）をすべて削除します。`,
  confirmDeleteBtn: '削除する',

  openPlayerA11y: '再生中の曲を開く',
  openLyricsA11y: '歌詞画面を開く',
  showLyricsA11y: '歌詞を表示',
  expandArtworkA11y: 'ジャケットを大きく表示',
  playA11y: '再生',
  pauseA11y: '一時停止',
  prevTrackA11y: '前の曲',
  nextTrackA11y: '次の曲',
  toggleFavoriteBtnA11y: 'お気に入り切替',
  toggleLyricsA11y: '歌詞表示切替',
  toggleFuriganaA11y: 'カタカナふりがな切替',
  toggleQueueA11y: '再生キュー切替',
  repeatOffA11y: 'リピートオフ',
  repeatAllA11y: '全曲リピート',
  repeatOneA11y: '1曲リピート',
  kanaLabel: 'カナ',
  lyricsSourceLabel: (source) => `歌詞提供：${source}`,
  lyricsToolsA11y: '歌詞調整メニューを開く',
  lyricsToolsTitle: '歌詞調整・プリセット',
  lyricsOffsetTitle: 'タイミング調整（曲ごとに保存）',
  lyricsOffsetReset: 'リセット',
  lyricsRefetchAltBtn: '再取得（別候補を探す）',
  lyricsImportFileBtn: 'ファイルから読み込む (.lrc / .ttml / .txt)',
  lyricsPasteBtn: 'テキストで貼り付け',
  lyricsPastePlaceholder: '[00:12.00] ここに LRC / TTML / テキスト歌詞を貼り付け…',
  lyricsPasteSaveBtn: '保存して適用',
  lyricsCancelBtn: 'キャンセル',
  lyricsRevertAutoBtn: 'カスタム歌詞を解除して自動取得',
  lyricsSearchingAlternative: '別の候補を検索中…',
  lyricsAlternativeLoaded: '別の歌詞候補に切り替えました',
  lyricsNoAlternativeFound: '他の候補が見つかりませんでした（現在の歌詞を維持）',
  customLyricsImported: 'カスタム歌詞を読み込みました',
  customLyricsParseFailed: '歌詞データを読み取れませんでした',
  lyricsSourceNames: {
    better_lyrics: 'Better Lyrics',
    ttml_catalog: 'TTML Catalog',
    lyrics_plus: 'LyricsPlus',
    lrclib: 'LRCLIB',
    embedded: 'ファイル埋め込み',
    custom: 'カスタム',
  },

  loadingLyrics: '歌詞を読み込み中...',
  noLyrics: '歌詞がありません',
  retrySearch: '再検索',
  interludeA11y: '間奏中',

  shuffleA11y: 'シャッフル切替',
  repeatCycleA11y: 'リピート切替',
  autoplayA11y: '自動再生切替',
  clearLink: '消去',
  noHistory: '再生履歴はまだありません',
  upNextTitle: '再生を続ける',
  upNextCount: (n) => `次に再生する ${n} 曲`,
  upNextEmptyTitle: '次に再生する曲はありません',
  addTrackBtn: '曲を追加',
  addTrackA11y: '曲を追加',
  queueEmptyAutoplay:
    '自動再生（∞）がオンのため、終了後にライブラリから続けて再生します。「＋曲を追加」から手動で追加もできます。',
  queueEmptyManual: '右上の「＋曲を追加」ボタンからライブラリ内の曲をキューに追加できます',
  moveUpA11y: '上へ移動',
  moveDownA11y: '下へ移動',
  removeFromQueueA11y: 'キューから削除',
  confirmRemoveTitle: '本当に削除しますか？',
  confirmRemoveBody: (title) => `「${title}」をキューから削除します。`,
  pickerTitle: 'キューに曲を追加',
  pickerSearchPlaceholder: '曲名・アーティストを検索...',
  pickerEmptyLibrary: 'ライブラリに曲がありません',
  pickerEmptyNoMatch: '一致する曲が見つかりません',

  seekbarA11y: '再生位置シークバー',
  statusPlaying: '再生中',
  statusPaused: '一時停止中',
  playbackErrorPrefix: '再生エラー: ',
  scanWebHint: 'Web版では「ファイル追加」からローカル音源を取り込めます。',
  scanPermissionDenied: '音楽ファイルへのアクセス権限が許可されませんでした。',
  scanFailedPrefix: 'スキャンに失敗しました: ',
  scanLoadedCount: (n) => `${n} 曲を読み込みました`,
  scanLoadedWithRemoved: (loaded, removed) =>
    `${loaded} 曲を読み込みました（削除・除外 ${removed} 件を整理）`,
  scanNoAudioFound: '音楽ファイルが見つかりませんでした。',
  importAddedCount: (n) => `${n} 曲をライブラリに追加しました`,
  importFailedPrefix: 'ファイル追加に失敗しました: ',
};

const EN_STRINGS: AppStrings = {
  cancel: 'Cancel',
  delete: 'Delete',
  close: 'Close',
  done: 'Done',
  play: 'Play',
  backToHome: 'Back to Home',
  tracksCount: (n) => `${n} ${n === 1 ? 'track' : 'tracks'}`,
  itemsCount: (n) => `${n} ${n === 1 ? 'item' : 'items'}`,

  tabHome: 'Home',
  tabFavorites: 'Favorites',
  tabDaily: 'Daily 3',
  tabPlaylists: 'Playlists',
  tabTracks: 'Tracks',
  tabArtists: 'Artists',
  tabFolders: 'Folders',

  playlistsTitle: 'Playlists',
  createPlaylistBtn: 'New',
  createPlaylistTitle: 'Create Playlist',
  playlistNamePlaceholder: 'Playlist name...',
  createBtn: 'Create',
  playlistsEmptyTitle: 'No playlists yet',
  playlistsEmptySub: 'Tap "New" to create a playlist',
  playlistDeleteConfirmTitle: 'Delete playlist?',
  playlistDeleteConfirmBody: (name) => `Delete "${name}"? Audio files on your device will not be deleted.`,
  playlistAddTracks: 'Add Tracks',
  playlistEmptyTracks: 'Tap "Add Tracks" to add songs to this playlist',
  artistsTitle: 'Artists',
  artistsEmptyTitle: 'No artists yet',
  artistsEmptySub: 'Import tracks to group them by artist',
  unknownArtist: 'Unknown Artist',
  foldersTitle: 'Folders',
  foldersEmptyTitle: 'No folders yet',
  foldersEmptySub: 'Import tracks to group them by folder',
  rootFolderLabel: 'Local Files',
  backLabel: 'Back',

  sectionAudio: 'Audio',
  equalizerTitle: 'Equalizer',
  equalizerDesc: 'Open Android system equalizer & sound effects settings',
  equalizerOpenBtn: 'Open',
  equalizerUnsupported: 'Available on Android devices.',
  equalizerFailed: 'Could not open equalizer settings.',

  searchPlaceholder: 'Search title, artist, or album...',
  scanDevice: 'Scan Device',
  addFiles: 'Add Files',
  filterAll: 'All',
  filterFavorites: 'Favorites',
  emptyLibraryTitle: 'No matching tracks',
  emptyLibrarySub: 'Use "Scan Device" or "Add Files"\nto import local audio files',
  openSettingsA11y: 'Open settings',
  toggleFavoriteA11y: (title) => `Toggle favorite for ${title}`,

  favoritesTitle: 'Favorites',
  favoritesEmptyTitle: 'No favorites yet',
  favoritesEmptySub: 'Tap the star icon on any track to see it here',
  recentlyPlayed: 'Recently Played',
  removeFavoriteA11y: 'Remove from favorites',

  dailyTitle: 'Daily 3',
  historyTitle: 'History',
  dailyEmpty: 'Import tracks to generate today’s 3 picks',
  dailyHistoryTitle: 'Daily 3 History',
  dailyHistoryMenuDesc: 'View past Daily 3 selections',
  dailyHistoryEmpty: 'No history yet',

  settingsTitle: 'Settings',
  sectionAppearance: 'Appearance',
  themeLight: 'Light',
  themeDark: 'Dark',
  themeSystem: 'System',
  sectionLanguage: 'Language',
  languageJa: '日本語',
  languageEn: 'English',
  sectionLyricsLayout: 'Lyrics & Layout',
  furiganaTitle: 'Katakana pronunciation guide',
  furiganaDesc: 'Show offline pronunciation guide beneath English lyrics',
  splitScreenTitle: 'Tablet 2-pane split layout',
  splitScreenDesc: 'Split landscape tablets 50/50 with controls on the left and lyrics on the right',
  sectionPerformance: 'Performance',
  lightweightModeTitle: 'Lightweight mode',
  lightweightModeDesc: 'Disable heavy background drift and large morph effects for smoother performance (keeps simplified lyric sweep)',
  refreshRateTitle: 'Refresh rate',
  refreshRateAuto: (hz) => `Auto (${hz}Hz)`,
  refreshRateDesc: 'Automatically follows your display maximum refresh rate (or choose a manual preset)',
  sectionUpdate: 'Updates',
  versionLabel: 'Version',
  channelLabel: 'Channel',
  checkEasUpdate: 'Check for EAS Update',
  updateWebUnsupported: 'Available on Android / iOS app builds.',
  updateDevUnsupported: 'Unavailable in development mode.',
  updateChecking: 'Checking...',
  updateUpToDate: 'Up to date.',
  updateDownloading: 'Applying update...',
  updateFailedPrefix: 'Update failed: ',
  sectionCache: 'Cache',
  cacheMetaLine: (l, a) => `Lyrics ${l} · Art ${a}`,
  clearCacheBtn: 'Clear Cache',
  clearCacheSuccess: 'All caches cleared',
  clearCacheModalTitle: 'Clear all caches?',
  clearCacheModalBody: (l, a) =>
    `This will remove cached lyrics (${l} tracks), pronunciation memory cache, and temporary lock-screen artwork files (${a}).`,
  confirmDeleteBtn: 'Clear',

  openPlayerA11y: 'Open now playing',
  openLyricsA11y: 'Open lyrics',
  showLyricsA11y: 'Show lyrics',
  expandArtworkA11y: 'Expand artwork',
  playA11y: 'Play',
  pauseA11y: 'Pause',
  prevTrackA11y: 'Previous track',
  nextTrackA11y: 'Next track',
  toggleFavoriteBtnA11y: 'Toggle favorite',
  toggleLyricsA11y: 'Toggle lyrics',
  toggleFuriganaA11y: 'Toggle katakana guide',
  toggleQueueA11y: 'Toggle queue',
  repeatOffA11y: 'Repeat off',
  repeatAllA11y: 'Repeat all',
  repeatOneA11y: 'Repeat one',
  kanaLabel: 'Kana',
  lyricsSourceLabel: (source) => `Lyrics provided by: ${source}`,
  lyricsToolsA11y: 'Open lyrics tools',
  lyricsToolsTitle: 'Lyrics tools & presets',
  lyricsOffsetTitle: 'Timing offset (saved per track)',
  lyricsOffsetReset: 'Reset',
  lyricsRefetchAltBtn: 'Refetch (try another candidate)',
  lyricsImportFileBtn: 'Import file (.lrc / .ttml / .txt)',
  lyricsPasteBtn: 'Paste lyrics text',
  lyricsPastePlaceholder: '[00:12.00] Paste LRC / TTML / plain lyrics here…',
  lyricsPasteSaveBtn: 'Save & apply',
  lyricsCancelBtn: 'Cancel',
  lyricsRevertAutoBtn: 'Remove custom lyrics & auto-fetch',
  lyricsSearchingAlternative: 'Searching for another candidate…',
  lyricsAlternativeLoaded: 'Switched to an alternative lyric candidate',
  lyricsNoAlternativeFound: 'No other candidates found (keeping current lyrics)',
  customLyricsImported: 'Custom lyrics loaded',
  customLyricsParseFailed: 'Could not parse lyrics text',
  lyricsSourceNames: {
    better_lyrics: 'Better Lyrics',
    ttml_catalog: 'TTML Catalog',
    lyrics_plus: 'LyricsPlus',
    lrclib: 'LRCLIB',
    embedded: 'Embedded',
    custom: 'Custom',
  },

  loadingLyrics: 'Loading lyrics...',
  noLyrics: 'No lyrics found',
  retrySearch: 'Retry',
  interludeA11y: 'Instrumental interlude',

  shuffleA11y: 'Toggle shuffle',
  repeatCycleA11y: 'Cycle repeat mode',
  autoplayA11y: 'Toggle autoplay',
  clearLink: 'Clear',
  noHistory: 'No playback history yet',
  upNextTitle: 'Playing Next',
  upNextCount: (n) => `${n} upcoming ${n === 1 ? 'track' : 'tracks'}`,
  upNextEmptyTitle: 'No upcoming tracks',
  addTrackBtn: 'Add Track',
  addTrackA11y: 'Add track to queue',
  queueEmptyAutoplay:
    'Autoplay (∞) is enabled, so playback will continue from your library. You can also tap "Add Track" to queue songs manually.',
  queueEmptyManual: 'Tap "Add Track" above to add songs from your library to the queue',
  moveUpA11y: 'Move up',
  moveDownA11y: 'Move down',
  removeFromQueueA11y: 'Remove from queue',
  confirmRemoveTitle: 'Remove from queue?',
  confirmRemoveBody: (title) => `Remove "${title}" from the queue?`,
  pickerTitle: 'Add Track to Queue',
  pickerSearchPlaceholder: 'Search title or artist...',
  pickerEmptyLibrary: 'No tracks in library',
  pickerEmptyNoMatch: 'No matching tracks found',

  seekbarA11y: 'Seek bar',
  statusPlaying: 'Playing',
  statusPaused: 'Paused',
  playbackErrorPrefix: 'Playback error: ',
  scanWebHint: 'On web, use "Add Files" to import local audio files.',
  scanPermissionDenied: 'Audio library permission was denied.',
  scanFailedPrefix: 'Scan failed: ',
  scanLoadedCount: (n) => `Loaded ${n} ${n === 1 ? 'track' : 'tracks'}`,
  scanLoadedWithRemoved: (loaded, removed) =>
    `Loaded ${loaded} ${loaded === 1 ? 'track' : 'tracks'} (cleaned up ${removed})`,
  scanNoAudioFound: 'No audio files found.',
  importAddedCount: (n) => `Added ${n} ${n === 1 ? 'track' : 'tracks'} to library`,
  importFailedPrefix: 'Failed to add files: ',
};

export function getStrings(language: AppLanguage): AppStrings {
  return language === 'en' ? EN_STRINGS : JA_STRINGS;
}

export function formatDailyDate(dateKey: string, language: AppLanguage): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  if (language === 'en') {
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${weekdays[dt.getDay()]}, ${months[m - 1]} ${d}`;
  }
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  return `${m}月${d}日 (${weekdays[dt.getDay()]})`;
}
