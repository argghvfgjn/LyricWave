/**
 * Pure playback-state reconciliation helpers so ExoPlayer status updates
 * never revert a user-initiated Play/Pause toggle with stale events.
 */

export interface PlayingStatusDecisionInput {
  statusPlaying: boolean;
  /** Live getter value from `playlist.playing` when exposed by native module */
  liveNativePlaying?: boolean;
  currentIsPlaying: boolean;
  nowMs: number;
  ignoreUntilMs: number;
  expectedPlaying: boolean;
  isProgrammaticOp: boolean;
  autoPlayWanted: boolean;
  isLoaded: boolean;
  isBuffering: boolean;
  hasError: boolean;
  autoPlayRetryCount: number;
}

export interface PlayingStatusDecision {
  accept: boolean;
  nextIsPlaying: boolean;
  clearIgnoreWindow: boolean;
  shouldRetryAutoPlay: boolean;
  nextAutoPlayWanted: boolean;
  nextRetryCount: number;
}

export function reconcileNativePlayingStatus(
  input: PlayingStatusDecisionInput
): PlayingStatusDecision {
  const {
    statusPlaying,
    liveNativePlaying,
    currentIsPlaying,
    nowMs,
    ignoreUntilMs,
    expectedPlaying,
    isProgrammaticOp,
    autoPlayWanted,
    isLoaded,
    isBuffering,
    hasError,
    autoPlayRetryCount,
  } = input;

  if (isProgrammaticOp) {
    return {
      accept: false,
      nextIsPlaying: currentIsPlaying,
      clearIgnoreWindow: false,
      shouldRetryAutoPlay: false,
      nextAutoPlayWanted: autoPlayWanted,
      nextRetryCount: autoPlayRetryCount,
    };
  }

  const effectivePlaying =
    typeof liveNativePlaying === 'boolean' &&
    (nowMs < ignoreUntilMs || isBuffering || statusPlaying !== currentIsPlaying)
      ? liveNativePlaying
      : statusPlaying;

  if (nowMs < ignoreUntilMs) {
    if (effectivePlaying === expectedPlaying) {
      return {
        accept: true,
        nextIsPlaying: effectivePlaying,
        clearIgnoreWindow: true,
        shouldRetryAutoPlay: false,
        nextAutoPlayWanted: effectivePlaying ? false : autoPlayWanted,
        nextRetryCount: effectivePlaying ? 0 : autoPlayRetryCount,
      };
    }
    return {
      accept: false,
      nextIsPlaying: currentIsPlaying,
      clearIgnoreWindow: false,
      shouldRetryAutoPlay: false,
      nextAutoPlayWanted: autoPlayWanted,
      nextRetryCount: autoPlayRetryCount,
    };
  }

  if (effectivePlaying) {
    return {
      accept: true,
      nextIsPlaying: true,
      clearIgnoreWindow: false,
      shouldRetryAutoPlay: false,
      nextAutoPlayWanted: false,
      nextRetryCount: 0,
    };
  }

  if (autoPlayWanted && isLoaded && !isBuffering && !hasError && autoPlayRetryCount < 4) {
    return {
      accept: false,
      nextIsPlaying: currentIsPlaying,
      clearIgnoreWindow: false,
      shouldRetryAutoPlay: true,
      nextAutoPlayWanted: true,
      nextRetryCount: autoPlayRetryCount + 1,
    };
  }

  return {
    accept: true,
    nextIsPlaying: false,
    clearIgnoreWindow: false,
    shouldRetryAutoPlay: false,
    nextAutoPlayWanted: autoPlayWanted,
    nextRetryCount: autoPlayRetryCount,
  };
}

/**
 * Pure helper determining whether a paginated MediaStore listing is complete
 * enough to safely prune deleted tracks without ever wiping tracks past a page cap.
 */
export function isCompleteMediaStoreListing(params: {
  gotListing: boolean;
  hitPageCap: boolean;
  hasNextPage: boolean;
  fallbackLimitHit?: boolean;
}): boolean {
  if (!params.gotListing) return false;
  if (params.hitPageCap && params.hasNextPage) return false;
  if (params.fallbackLimitHit) return false;
  return true;
}
