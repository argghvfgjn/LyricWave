import React, { useCallback, useEffect, useImperativeHandle, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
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

export interface PredictiveDetailShellHandle {
  dismiss: () => void;
}

const PUSH_TIMING = {
  duration: 240,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};
const POP_TIMING = {
  duration: 220,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};
const LITE_TIMING = {
  duration: 130,
  easing: Easing.out(Easing.quad),
};

interface PredictiveDetailShellProps {
  visible: boolean;
  width: number;
  backgroundColor: string;
  lightweightMode?: boolean;
  onDismissComplete: () => void;
  /** Parent list view rendered beneath the sliding detail pane */
  children: React.ReactNode;
  /** Detail view content overlaid with 100% opaque predictive-back slide */
  detail: React.ReactNode;
}

/**
 * Reusable in-app Predictive Back container for category detail screens
 * (Artists, Folders, Playlists):
 * - Left-edge swipe (first 36dp) drags detail horizontally 1:1 at 100% opacity
 *   while scaling the underlying list subtly from 0.965 -> 1.0 for depth.
 * - Exposes `dismiss()` via ref so header Back & Android hardware Back run the
 *   exact same decelerating slide-out animation.
 */
export const PredictiveDetailShell = React.forwardRef<
  PredictiveDetailShellHandle,
  PredictiveDetailShellProps
>(function PredictiveDetailShell(
  {
    visible,
    width,
    backgroundColor,
    lightweightMode = false,
    onDismissComplete,
    children,
    detail,
  },
  ref
) {
  const safeW = Math.max(320, width);
  // 0 = closed (off-screen right), 1 = fully open (x = 0)
  const progress = useSharedValue(visible ? 1 : 0);
  const edgeStartX = useSharedValue(0);
  const edgeStartY = useSharedValue(0);
  const edgeDecided = useSharedValue(false);
  const edgeActive = useSharedValue(false);

  const finishDismiss = useCallback(() => {
    onDismissComplete();
  }, [onDismissComplete]);

  const dismiss = useCallback(() => {
    cancelAnimation(progress);
    progress.value = withTiming(
      0,
      lightweightMode ? LITE_TIMING : POP_TIMING,
      (finished) => {
        'worklet';
        if (finished) {
          runOnJS(finishDismiss)();
        }
      }
    );
  }, [progress, lightweightMode, finishDismiss]);

  useImperativeHandle(ref, () => ({ dismiss }), [dismiss]);

  useEffect(() => {
    if (!visible) return;
    cancelAnimation(progress);
    progress.value = 0;
    progress.value = withTiming(1, lightweightMode ? LITE_TIMING : PUSH_TIMING);
  }, [visible, lightweightMode, progress]);

  const edgeBackGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(visible)
        .manualActivation(true)
        .onTouchesDown((e) => {
          'worklet';
          edgeDecided.value = false;
          edgeActive.value = false;
          const touch = e.allTouches[0];
          if (!touch) return;
          edgeStartX.value = touch.x;
          edgeStartY.value = touch.y;
          // Predictive back zone: left 36dp edge
          if (touch.x > 36) {
            edgeDecided.value = true;
          }
        })
        .onTouchesMove((e, state) => {
          'worklet';
          if (edgeDecided.value) return;
          const touch = e.allTouches[0];
          if (!touch) return;
          const dx = touch.x - edgeStartX.value;
          const dy = Math.abs(touch.y - edgeStartY.value);
          if (Math.abs(dx) < 8 && dy < 8) return;
          edgeDecided.value = true;
          if (dx > 8 && dx > dy * 1.2) {
            edgeActive.value = true;
            cancelAnimation(progress);
            state.activate();
          } else {
            state.fail();
          }
        })
        .onUpdate((e) => {
          'worklet';
          if (!edgeActive.value) return;
          const nextP = 1 - Math.max(0, e.translationX) / safeW;
          progress.value = Math.max(0, Math.min(1, nextP));
        })
        .onEnd((e) => {
          'worklet';
          if (!edgeActive.value) return;
          edgeActive.value = false;
          const shouldDismiss =
            e.translationX > safeW * 0.28 || e.velocityX > 650;
          if (shouldDismiss) {
            progress.value = withTiming(
              0,
              lightweightMode ? LITE_TIMING : POP_TIMING,
              (finished) => {
                'worklet';
                if (finished) {
                  runOnJS(finishDismiss)();
                }
              }
            );
          } else {
            progress.value = withTiming(1, lightweightMode ? LITE_TIMING : PUSH_TIMING);
          }
        })
        .onFinalize(() => {
          'worklet';
          if (edgeActive.value) {
            edgeActive.value = false;
            progress.value = withTiming(1, lightweightMode ? LITE_TIMING : PUSH_TIMING);
          }
        }),
    [visible, safeW, lightweightMode, progress, edgeStartX, edgeStartY, edgeDecided, edgeActive, finishDismiss]
  );

  // Underlying list zooms slightly back in as detail slides off-screen (depth cue)
  const parentAnimStyle = useAnimatedStyle(() => {
    if (!visible || lightweightMode) {
      return { transform: [{ scale: 1 }], opacity: 1 };
    }
    const p = progress.value;
    return {
      transform: [
        { scale: interpolate(p, [0, 1], [1, 0.965], Extrapolation.CLAMP) },
        { translateX: interpolate(p, [0, 1], [0, -safeW * 0.08], Extrapolation.CLAMP) },
      ],
      opacity: interpolate(p, [0, 1], [1, 0.72], Extrapolation.CLAMP),
    };
  }, [visible, lightweightMode, safeW]);

  // Detail screen stays 100% opaque (opacity: 1) during predictive-back slide
  const detailAnimStyle = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      opacity: 1,
      transform: [
        { translateX: interpolate(p, [0, 1], [safeW, 0], Extrapolation.CLAMP) },
      ],
    };
  }, [safeW]);

  return (
    <View style={[styles.root, { backgroundColor }]}>
      <Animated.View style={[styles.fill, parentAnimStyle]} pointerEvents={visible ? 'none' : 'auto'}>
        {children}
      </Animated.View>

      {visible ? (
        <GestureDetector gesture={edgeBackGesture}>
          <Animated.View
            style={[
              styles.detailOverlay,
              { backgroundColor },
              detailAnimStyle,
            ]}
          >
            {detail}
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  detailOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    elevation: 6,
  },
});
