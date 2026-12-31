import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NowPlayingModal } from './src/components/NowPlayingModal';
import { CATEGORY_TAB_ORDER, TopCategoryBar } from './src/components/TopCategoryBar';
import { MainCategoryTab, PlayerProvider, useMainTab, usePlayer } from './src/context/PlayerContext';
import { getStrings } from './src/i18n/strings';
import { ArtistsScreen } from './src/screens/ArtistsScreen';
import { DailyPickHistoryScreen } from './src/screens/DailyPickHistoryScreen';
import { DailyPickScreen } from './src/screens/DailyPickScreen';
import { DeletedTracksScreen } from './src/screens/DeletedTracksScreen';
import { FavoritesLibraryScreen } from './src/screens/FavoritesLibraryScreen';
import { FoldersScreen } from './src/screens/FoldersScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { PlaylistsScreen } from './src/screens/PlaylistsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ThemeProvider, useAppTheme } from './src/theme/theme';
import { computeSheetTimingDuration } from './src/utils/sheetMotion';

// Single unified calm-decelerating curve for BOTH tap & manual drag release (zero asymptotic snap!)
const SHEET_EASING = Easing.bezier(0.25, 0.88, 0.25, 1);

// Over-damped, heavily decelerated landing for continuous category pager (ZERO bounce!)
const PAGER_SLIDE_TIMING = {
  duration: 290,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

const PAGER_SLIDE_TIMING_LITE = {
  duration: 210,
  easing: Easing.out(Easing.quad),
};

// Opaque decelerating slide timings for Settings ⇄ Library
const SETTINGS_OPEN_TIMING = {
  duration: 270,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

const SETTINGS_CLOSE_TIMING = {
  duration: 290,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

const SHEET_LITE_TIMING = {
  duration: 260,
  easing: Easing.out(Easing.cubic),
};

function AppShell() {
  const { theme } = useAppTheme();
  const insets = useSafeAreaInsets();
  const {
    isPlayerOpen,
    playerOpenNonce,
    openPlayer,
    closePlayer,
    language,
    lightweightMode,
  } = usePlayer();
  const { mainTab, setMainTab } = useMainTab();
  const s = getStrings(language);
  const { width, height } = useWindowDimensions();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [isDailyHistoryOpen, setIsDailyHistoryOpen] = useState(false);
  const [dailyHistoryMounted, setDailyHistoryMounted] = useState(false);
  const [isDeletedTracksOpen, setIsDeletedTracksOpen] = useState(false);
  const [deletedTracksMounted, setDeletedTracksMounted] = useState(false);
  const [isSheetSettled, setIsSheetSettled] = useState(false);
  const detailBackRefs = useRef<Partial<Record<MainCategoryTab, (() => boolean) | null>>>({});

  const registerPlaylistsBack = useCallback((fn: (() => boolean) | null) => {
    detailBackRefs.current.playlists = fn;
  }, []);
  const registerArtistsBack = useCallback((fn: (() => boolean) | null) => {
    detailBackRefs.current.artists = fn;
  }, []);
  const registerFoldersBack = useCallback((fn: (() => boolean) | null) => {
    detailBackRefs.current.folders = fn;
  }, []);

  const isTabletPreviewWeb =
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location.search.includes('viewport=tablet');
  const isWideWeb = Platform.OS === 'web' && width > 560 && !isTabletPreviewWeb;
  const isTablet =
    isTabletPreviewWeb ||
    (Platform.OS !== 'web' && (width >= 600 || Math.min(width, height) >= 580));
  const canvasWidth = isWideWeb ? Math.min(width, 440) : width;
  const sheetHeight = isWideWeb ? Math.min(height, 900) : height;

  // Shared 0..1 UI-thread morph progress driven by Reanimated
  const sheetProgress = useSharedValue(0);
  const targetOpenRef = useRef(false);

  // Settings ⇄ Home opaque slide progress (0 = off-screen right, 1 = full-screen, opacity ALWAYS 1)
  const settingsSlideP = useSharedValue(0);
  const settingsTargetRef = useRef(false);
  const settingsUnmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dailyHistorySlideP = useSharedValue(0);
  const dailyHistoryTargetRef = useRef(false);
  const dailyHistoryUnmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deletedTracksSlideP = useSharedValue(0);
  const deletedTracksTargetRef = useRef(false);
  const deletedTracksUnmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Continuous horizontal sliding category pager (all 6 screens sit side-by-side in one track!)
  const pageCount = CATEGORY_TAB_ORDER.length;
  const activeTabIdx = Math.max(0, CATEGORY_TAB_ORDER.indexOf(mainTab));
  const pagerX = useSharedValue(-activeTabIdx * canvasWidth);
  const pagerStartX = useSharedValue(-activeTabIdx * canvasWidth);
  const pagerDragActive = useSharedValue(false);
  const prevCanvasWidthRef = useRef(canvasWidth);
  const userSwipedTabRef = useRef(false);
  const hasSyncedInitialTabRef = useRef(false);

  // Snap immediately on resize/rotation and initial persisted tab hydration; glide smoothly on tab changes
  useEffect(() => {
    const targetX = -activeTabIdx * canvasWidth;
    if (prevCanvasWidthRef.current !== canvasWidth) {
      prevCanvasWidthRef.current = canvasWidth;
      cancelAnimation(pagerX);
      pagerX.value = targetX;
      return;
    }
    if (!hasSyncedInitialTabRef.current) {
      hasSyncedInitialTabRef.current = true;
      pagerX.value = targetX;
      return;
    }
    if (userSwipedTabRef.current) {
      userSwipedTabRef.current = false;
      return;
    }
    cancelAnimation(pagerX);
    pagerX.value = withTiming(
      targetX,
      lightweightMode ? PAGER_SLIDE_TIMING_LITE : PAGER_SLIDE_TIMING
    );
  }, [activeTabIdx, canvasWidth, lightweightMode, pagerX]);

  const finishCloseSettings = useCallback(() => {
    if (!settingsTargetRef.current) {
      setSettingsMounted(false);
    }
  }, []);

  const openSettings = useCallback(() => {
    settingsTargetRef.current = true;
    if (settingsUnmountTimerRef.current) {
      clearTimeout(settingsUnmountTimerRef.current);
      settingsUnmountTimerRef.current = null;
    }
    setSettingsMounted(true);
    setIsSettingsOpen(true);
    cancelAnimation(settingsSlideP);
    settingsSlideP.value = withTiming(
      1,
      lightweightMode ? { duration: 220, easing: Easing.out(Easing.cubic) } : SETTINGS_OPEN_TIMING
    );
  }, [settingsSlideP, lightweightMode]);

  const finishCloseDailyHistory = useCallback(() => {
    if (!dailyHistoryTargetRef.current) {
      setDailyHistoryMounted(false);
    }
  }, []);

  const openDailyHistory = useCallback(() => {
    dailyHistoryTargetRef.current = true;
    if (dailyHistoryUnmountTimerRef.current) {
      clearTimeout(dailyHistoryUnmountTimerRef.current);
      dailyHistoryUnmountTimerRef.current = null;
    }
    setDailyHistoryMounted(true);
    setIsDailyHistoryOpen(true);
    cancelAnimation(dailyHistorySlideP);
    dailyHistorySlideP.value = withTiming(
      1,
      lightweightMode ? { duration: 220, easing: Easing.out(Easing.cubic) } : SETTINGS_OPEN_TIMING
    );
  }, [dailyHistorySlideP, lightweightMode]);

  const closeDailyHistory = useCallback(() => {
    dailyHistoryTargetRef.current = false;
    setIsDailyHistoryOpen(false);
    cancelAnimation(dailyHistorySlideP);
    dailyHistorySlideP.value = withTiming(
      0,
      lightweightMode ? { duration: 230, easing: Easing.out(Easing.cubic) } : SETTINGS_CLOSE_TIMING,
      (finished) => {
        'worklet';
        if (finished) {
          runOnJS(finishCloseDailyHistory)();
        }
      }
    );
    if (dailyHistoryUnmountTimerRef.current) {
      clearTimeout(dailyHistoryUnmountTimerRef.current);
    }
    dailyHistoryUnmountTimerRef.current = setTimeout(() => {
      if (!dailyHistoryTargetRef.current) {
        dailyHistorySlideP.value = 0;
        setDailyHistoryMounted(false);
      }
    }, 360);
  }, [dailyHistorySlideP, lightweightMode, finishCloseDailyHistory]);

  const finishCloseDeletedTracks = useCallback(() => {
    if (!deletedTracksTargetRef.current) {
      setDeletedTracksMounted(false);
    }
  }, []);

  const openDeletedTracks = useCallback(() => {
    deletedTracksTargetRef.current = true;
    if (deletedTracksUnmountTimerRef.current) {
      clearTimeout(deletedTracksUnmountTimerRef.current);
      deletedTracksUnmountTimerRef.current = null;
    }
    setDeletedTracksMounted(true);
    setIsDeletedTracksOpen(true);
    cancelAnimation(deletedTracksSlideP);
    deletedTracksSlideP.value = withTiming(
      1,
      lightweightMode ? { duration: 220, easing: Easing.out(Easing.cubic) } : SETTINGS_OPEN_TIMING
    );
  }, [deletedTracksSlideP, lightweightMode]);

  const closeDeletedTracks = useCallback(() => {
    deletedTracksTargetRef.current = false;
    setIsDeletedTracksOpen(false);
    cancelAnimation(deletedTracksSlideP);
    deletedTracksSlideP.value = withTiming(
      0,
      lightweightMode ? { duration: 230, easing: Easing.out(Easing.cubic) } : SETTINGS_CLOSE_TIMING,
      (finished) => {
        'worklet';
        if (finished) {
          runOnJS(finishCloseDeletedTracks)();
        }
      }
    );
    if (deletedTracksUnmountTimerRef.current) {
      clearTimeout(deletedTracksUnmountTimerRef.current);
    }
    deletedTracksUnmountTimerRef.current = setTimeout(() => {
      if (!deletedTracksTargetRef.current) {
        deletedTracksSlideP.value = 0;
        setDeletedTracksMounted(false);
      }
    }, 360);
  }, [deletedTracksSlideP, lightweightMode, finishCloseDeletedTracks]);

  const closeSettings = useCallback(() => {
    if (dailyHistoryTargetRef.current) {
      closeDailyHistory();
    }
    if (deletedTracksTargetRef.current) {
      closeDeletedTracks();
    }
    settingsTargetRef.current = false;
    setIsSettingsOpen(false);
    cancelAnimation(settingsSlideP);
    settingsSlideP.value = withTiming(
      0,
      lightweightMode ? { duration: 230, easing: Easing.out(Easing.cubic) } : SETTINGS_CLOSE_TIMING,
      (finished) => {
        'worklet';
        if (finished) {
          runOnJS(finishCloseSettings)();
        }
      }
    );
    if (settingsUnmountTimerRef.current) {
      clearTimeout(settingsUnmountTimerRef.current);
    }
    settingsUnmountTimerRef.current = setTimeout(() => {
      if (!settingsTargetRef.current) {
        settingsSlideP.value = 0;
        setSettingsMounted(false);
      }
    }, 360);
  }, [settingsSlideP, lightweightMode, finishCloseSettings]);

  const switchMainTab = useCallback(
    (nextTab: MainCategoryTab) => {
      if (settingsTargetRef.current) {
        closeSettings();
      }
      if (nextTab !== mainTab) {
        setMainTab(nextTab);
      }
    },
    [mainTab, setMainTab, closeSettings]
  );

  const commitSwipedTabIndex = useCallback(
    (nextIdx: number) => {
      const targetTab = CATEGORY_TAB_ORDER[nextIdx];
      if (!targetTab) return;
      if (targetTab !== mainTab) {
        userSwipedTabRef.current = true;
        setMainTab(targetTab);
      }
    },
    [mainTab, setMainTab]
  );

  // Real-time 1:1 finger-tracking horizontal carousel with heavily decelerated zero-bounce landing
  const categorySwipeGesture = useMemo(() => {
    const minX = -(pageCount - 1) * canvasWidth;
    const maxX = 0;
    return Gesture.Pan()
      .enabled(!isPlayerOpen && !isSettingsOpen)
      .activeOffsetX([-24, 24])
      .failOffsetY([-14, 14])
      .onStart(() => {
        'worklet';
        pagerDragActive.value = true;
        cancelAnimation(pagerX);
        pagerStartX.value = pagerX.value;
      })
      .onUpdate((e) => {
        'worklet';
        const raw = pagerStartX.value + e.translationX;
        if (raw > maxX) {
          pagerX.value = maxX + (raw - maxX) * 0.22;
        } else if (raw < minX) {
          pagerX.value = minX + (raw - minX) * 0.22;
        } else {
          pagerX.value = raw;
        }
      })
      .onEnd((e) => {
        'worklet';
        pagerDragActive.value = false;
        const startIdx = Math.max(
          0,
          Math.min(pageCount - 1, Math.round(-pagerStartX.value / Math.max(1, canvasWidth)))
        );
        let nextIdx = startIdx;
        if (e.translationX < -canvasWidth * 0.2 || e.velocityX < -420) {
          nextIdx = Math.min(pageCount - 1, startIdx + 1);
        } else if (e.translationX > canvasWidth * 0.2 || e.velocityX > 420) {
          nextIdx = Math.max(0, startIdx - 1);
        }
        // Defer React tab state commit until AFTER the 290ms landing glide finishes
        // so ZERO React re-renders contend with the horizontal swipe animation!
        pagerX.value = withTiming(
          -nextIdx * canvasWidth,
          lightweightMode ? PAGER_SLIDE_TIMING_LITE : PAGER_SLIDE_TIMING,
          (finished) => {
            'worklet';
            if (finished && nextIdx !== startIdx) {
              runOnJS(commitSwipedTabIndex)(nextIdx);
            }
          }
        );
      })
      .onFinalize((_e, success) => {
        'worklet';
        const wasActive = pagerDragActive.value;
        pagerDragActive.value = false;
        // Only snap back when an actual horizontal drag was cancelled — never hijack an
        // in-flight TopCategoryBar tap glide when the user taps or scrolls vertically!
        if (wasActive && !success) {
          const snappedIdx = Math.max(
            0,
            Math.min(pageCount - 1, Math.round(-pagerX.value / Math.max(1, canvasWidth)))
          );
          pagerX.value = withTiming(
            -snappedIdx * canvasWidth,
            lightweightMode ? PAGER_SLIDE_TIMING_LITE : PAGER_SLIDE_TIMING
          );
          runOnJS(commitSwipedTabIndex)(snappedIdx);
        }
      });
  }, [isPlayerOpen, isSettingsOpen, pageCount, canvasWidth, lightweightMode, pagerX, pagerStartX, pagerDragActive, commitSwipedTabIndex]);

  useEffect(() => {
    return () => {
      if (settingsUnmountTimerRef.current) {
        clearTimeout(settingsUnmountTimerRef.current);
      }
      if (dailyHistoryUnmountTimerRef.current) {
        clearTimeout(dailyHistoryUnmountTimerRef.current);
      }
    };
  }, []);

  const handleOpenSettled = useCallback(() => {
    if (targetOpenRef.current) {
      setIsSheetSettled(true);
    }
  }, []);

  const handleCloseSettled = useCallback(() => {
    if (!targetOpenRef.current) {
      closePlayer();
    }
  }, [closePlayer]);

  const closeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const animateOpen = useCallback(
    (tab?: 'artwork' | 'lyrics' | 'queue', velocity?: number) => {
      targetOpenRef.current = true;
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
        closeFallbackTimerRef.current = null;
      }
      openPlayer(tab);
      const remaining = 1 - sheetProgress.value;
      if (remaining <= 0.005) {
        sheetProgress.value = 1;
        setIsSheetSettled(true);
        return;
      }
      setIsSheetSettled(false);
      cancelAnimation(sheetProgress);
      const duration = lightweightMode
        ? SHEET_LITE_TIMING.duration
        : computeSheetTimingDuration(remaining, velocity ?? 0, true);
      if (lightweightMode) {
        sheetProgress.value = withTiming(1, SHEET_LITE_TIMING, (finished) => {
          'worklet';
          if (finished) {
            runOnJS(handleOpenSettled)();
          }
        });
        return;
      }
      sheetProgress.value = withTiming(
        1,
        { duration, easing: SHEET_EASING },
        (finished) => {
          'worklet';
          if (finished) {
            runOnJS(handleOpenSettled)();
          }
        }
      );
    },
    [openPlayer, sheetProgress, lightweightMode, handleOpenSettled]
  );

  const animateClose = useCallback(
    (velocity?: number) => {
      targetOpenRef.current = false;
      setIsSheetSettled(false);
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
      }
      cancelAnimation(sheetProgress);
      const remaining = Math.max(0, sheetProgress.value);
      const duration = lightweightMode
        ? SHEET_LITE_TIMING.duration
        : computeSheetTimingDuration(remaining, velocity ?? 0, false);
      if (duration <= 0) {
        sheetProgress.value = 0;
        handleCloseSettled();
        return;
      }
      sheetProgress.value = withTiming(
        0,
        lightweightMode ? SHEET_LITE_TIMING : { duration, easing: SHEET_EASING },
        (finished) => {
          'worklet';
          if (finished) {
            runOnJS(handleCloseSettled)();
          }
        }
      );
      closeFallbackTimerRef.current = setTimeout(() => {
        if (!targetOpenRef.current) {
          sheetProgress.value = 0;
          handleCloseSettled();
        }
      }, Math.max(240, duration + 120));
    },
    [sheetProgress, lightweightMode, handleCloseSettled]
  );

  useEffect(() => {
    return () => {
      if (closeFallbackTimerRef.current) {
        clearTimeout(closeFallbackTimerRef.current);
      }
    };
  }, []);

  const lastHandledOpenNonceRef = useRef(playerOpenNonce);
  useEffect(() => {
    const reopenRequested = playerOpenNonce !== lastHandledOpenNonceRef.current;
    lastHandledOpenNonceRef.current = playerOpenNonce;
    if (isPlayerOpen === targetOpenRef.current && !reopenRequested) return;
    targetOpenRef.current = isPlayerOpen;
    if (isPlayerOpen && sheetProgress.value >= 0.995) {
      sheetProgress.value = 1;
      setIsSheetSettled(true);
      return;
    }
    setIsSheetSettled(false);
    cancelAnimation(sheetProgress);
    const target = isPlayerOpen ? 1 : 0;
    const distance = Math.abs(target - sheetProgress.value);
    const duration = lightweightMode
      ? SHEET_LITE_TIMING.duration
      : computeSheetTimingDuration(distance, 0, isPlayerOpen);
    if (lightweightMode) {
      sheetProgress.value = withTiming(target, SHEET_LITE_TIMING, (finished) => {
        'worklet';
        if (finished && isPlayerOpen) {
          runOnJS(handleOpenSettled)();
        }
      });
      return;
    }
    sheetProgress.value = withTiming(
      target,
      { duration, easing: SHEET_EASING },
      (finished) => {
        'worklet';
        if (finished && isPlayerOpen) {
          runOnJS(handleOpenSettled)();
        }
      }
    );
  }, [isPlayerOpen, playerOpenNonce, lightweightMode, sheetProgress, handleOpenSettled]);

  // Safety guard: guarantee `isSheetSettled` can never stay stuck false if a transition is
  // interrupted mid-flight (e.g., tablet rotation or rapid re-tap), which would otherwise freeze lyrics rAF.
  useEffect(() => {
    if (!isPlayerOpen || isSheetSettled) return;
    const timer = setTimeout(() => {
      if (targetOpenRef.current) {
        sheetProgress.value = 1;
        setIsSheetSettled(true);
      }
    }, 550);
    return () => clearTimeout(timer);
  }, [isPlayerOpen, isSheetSettled, sheetProgress]);

  // Android hardware / gesture Back button: close Now Playing / Settings instead of exiting app
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isPlayerOpen) {
        animateClose();
        return true;
      }
      if (isDailyHistoryOpen) {
        closeDailyHistory();
        return true;
      }
      if (isDeletedTracksOpen) {
        closeDeletedTracks();
        return true;
      }
      if (isSettingsOpen) {
        closeSettings();
        return true;
      }
      if (detailBackRefs.current[mainTab]?.()) {
        return true;
      }
      if (mainTab !== 'tracks') {
        switchMainTab('tracks');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [isPlayerOpen, isDailyHistoryOpen, isDeletedTracksOpen, isSettingsOpen, mainTab, animateClose, closeDailyHistory, closeDeletedTracks, closeSettings, switchMainTab]);

  const pagerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pagerX.value }],
  }));

  // Strictly opaque (opacity: 1, 0% transparency) decelerating horizontal slide for Settings ⇄ Home
  const settingsSlideStyle = useAnimatedStyle(() => ({
    opacity: 1,
    transform: [
      {
        translateX: interpolate(
          settingsSlideP.value,
          [0, 1],
          [canvasWidth, 0],
          Extrapolation.CLAMP
        ),
      },
    ],
  }), [canvasWidth]);

  const dailyHistorySlideStyle = useAnimatedStyle(() => ({
    opacity: 1,
    transform: [
      {
        translateX: interpolate(
          dailyHistorySlideP.value,
          [0, 1],
          [canvasWidth, 0],
          Extrapolation.CLAMP
        ),
      },
    ],
  }), [canvasWidth]);

  const deletedTracksSlideStyle = useAnimatedStyle(() => ({
    opacity: 1,
    transform: [
      {
        translateX: interpolate(
          deletedTracksSlideP.value,
          [0, 1],
          [canvasWidth, 0],
          Extrapolation.CLAMP
        ),
      },
    ],
  }), [canvasWidth]);

  return (
    <View
      style={[
        styles.outerRoot,
        {
          backgroundColor: isWideWeb
            ? theme.isDark
              ? '#050506'
              : '#E5E5EA'
            : theme.colors.background,
        },
      ]}
    >
      <StatusBar style={theme.isDark || isPlayerOpen ? 'light' : 'dark'} animated={!lightweightMode} />

      <View
        style={[
          styles.phoneCanvas,
          { backgroundColor: theme.colors.background },
          isWideWeb && styles.webPhoneFrame,
        ]}
      >
        <View
          style={[
            styles.bgStageWrap,
            { backgroundColor: theme.colors.background },
          ]}
        >
          <SafeAreaView style={styles.safeFlex} edges={['top']}>
            <TopCategoryBar
              activeTab={mainTab}
              isSettingsOpen={isSettingsOpen}
              language={language}
              isWideTablet={isTablet && width >= 640}
              lightweightMode={lightweightMode}
              pagerX={pagerX}
              canvasWidth={canvasWidth}
              onSelectTab={switchMainTab}
              onOpenSettings={openSettings}
            />

            <View style={styles.screenBody}>
              {/* Continuous Horizontal Sliding Category Pager (all 6 screens side-by-side) */}
              <GestureDetector gesture={categorySwipeGesture}>
                <View style={styles.pagerViewport}>
                  <Animated.View
                    style={[
                      styles.pagerTrack,
                      { width: canvasWidth * pageCount },
                      pagerAnimatedStyle,
                    ]}
                  >
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <DailyPickScreen isTablet={isTablet} isActiveTab={mainTab === 'daily'} />
                    </View>
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <FavoritesLibraryScreen isTablet={isTablet} isActiveTab={mainTab === 'favorites'} />
                    </View>
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <PlaylistsScreen
                        isTablet={isTablet}
                        isActiveTab={mainTab === 'playlists'}
                        onRegisterBackHandler={registerPlaylistsBack}
                      />
                    </View>
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <LibraryScreen isTablet={isTablet} isActiveTab={mainTab === 'tracks'} />
                    </View>
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <ArtistsScreen
                        isTablet={isTablet}
                        isActiveTab={mainTab === 'artists'}
                        onRegisterBackHandler={registerArtistsBack}
                      />
                    </View>
                    <View style={[styles.pagerPage, { width: canvasWidth }]}>
                      <FoldersScreen
                        isTablet={isTablet}
                        isActiveTab={mainTab === 'folders'}
                        onRegisterBackHandler={registerFoldersBack}
                      />
                    </View>
                  </Animated.View>
                </View>
              </GestureDetector>

              {/* Settings Overlay: strictly opaque (100%), decelerating left-to-right slide on Back */}
              {settingsMounted ? (
                <Animated.View
                  pointerEvents={isSettingsOpen ? 'auto' : 'none'}
                  style={[
                    styles.settingsSlideOverlay,
                    { backgroundColor: theme.colors.background },
                    settingsSlideStyle,
                  ]}
                >
                  <View style={styles.settingsBackBar}>
                    <Pressable
                      onPress={closeSettings}
                      style={styles.settingsBackBtn}
                      accessibilityLabel={s.backToHome}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={22}
                        color={theme.colors.textPrimary}
                      />
                      <Text
                        style={[
                          styles.settingsBackText,
                          { color: theme.colors.textPrimary },
                        ]}
                      >
                        {s.backLabel}
                      </Text>
                    </Pressable>
                  </View>
                  <SettingsScreen
                    isTablet={isTablet}
                    onOpenDailyHistory={openDailyHistory}
                    onOpenDeletedTracks={openDeletedTracks}
                  />
                </Animated.View>
              ) : null}

              {/* Daily 3 History Sub-screen Overlay (slides above Settings) */}
              {dailyHistoryMounted ? (
                <Animated.View
                  pointerEvents={isDailyHistoryOpen ? 'auto' : 'none'}
                  style={[
                    styles.settingsSlideOverlay,
                    { backgroundColor: theme.colors.background },
                    dailyHistorySlideStyle,
                  ]}
                >
                  <View style={styles.settingsBackBar}>
                    <Pressable
                      onPress={closeDailyHistory}
                      style={styles.settingsBackBtn}
                      accessibilityLabel={s.backLabel}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={22}
                        color={theme.colors.textPrimary}
                      />
                      <Text
                        style={[
                          styles.settingsBackText,
                          { color: theme.colors.textPrimary },
                        ]}
                      >
                        {s.settingsTitle}
                      </Text>
                    </Pressable>
                  </View>
                  <DailyPickHistoryScreen isTablet={isTablet} />
                </Animated.View>
              ) : null}

              {/* Deleted Tracks Sub-screen Overlay (slides above Settings) */}
              {deletedTracksMounted ? (
                <Animated.View
                  pointerEvents={isDeletedTracksOpen ? 'auto' : 'none'}
                  style={[
                    styles.settingsSlideOverlay,
                    { backgroundColor: theme.colors.background },
                    deletedTracksSlideStyle,
                  ]}
                >
                  <View style={styles.settingsBackBar}>
                    <Pressable
                      onPress={closeDeletedTracks}
                      style={styles.settingsBackBtn}
                      accessibilityLabel={s.backLabel}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={22}
                        color={theme.colors.textPrimary}
                      />
                      <Text
                        style={[
                          styles.settingsBackText,
                          { color: theme.colors.textPrimary },
                        ]}
                      >
                        {s.settingsTitle}
                      </Text>
                    </Pressable>
                  </View>
                  <DeletedTracksScreen isTablet={isTablet} />
                </Animated.View>
              ) : null}
            </View>
          </SafeAreaView>
        </View>

        {/* Single Unified Morphing MiniPlayer → Full-Screen Now Playing Card */}
        <NowPlayingModal
          sheetProgress={sheetProgress}
          canvasWidth={canvasWidth}
          sheetHeight={sheetHeight}
          miniBottomOffset={0}
          isSheetSettled={isSheetSettled}
          isTablet={isTablet}
          onExpandSheet={(velocity, tab) => animateOpen(tab, velocity)}
          onCollapseSheet={(velocity) => animateClose(velocity)}
        />
      </View>
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <SafeAreaProvider>
        <ThemeProvider>
          <PlayerProvider>
            <AppShell />
          </PlayerProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  gestureRoot: {
    flex: 1,
  },
  outerRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneCanvas: {
    flex: 1,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  webPhoneFrame: {
    maxWidth: 440,
    maxHeight: 900,
    borderRadius: 32,
  },
  safeFlex: {
    flex: 1,
  },
  bgStageWrap: {
    flex: 1,
    overflow: 'hidden',
  },
  screenBody: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  pagerViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    flexDirection: 'row',
  },
  pagerPage: {
    height: '100%',
    overflow: 'hidden',
  },
  settingsSlideOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 8,
    opacity: 1,
  },
  settingsBackBar: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 2,
  },
  settingsBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  settingsBackText: {
    fontSize: 16,
    fontWeight: '700',
  },
});
