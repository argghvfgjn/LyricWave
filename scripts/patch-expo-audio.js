/**
 * Idempotent postinstall patch (v6) for expo-audio@58.0.12 Android native playback.
 * Handles fresh unpatched node_modules AND previously v1-v5-patched sources cleanly.
 *
 * Fixes:
 * 1. Mic / voice-input Bluetooth HFP/SCO low-quality playback bug (AudioModule.kt unchanged).
 * 2. Clean MediaSession event forwarding + artworkData ByteArray caching (MetadataInjectingPlayer.kt):
 *    - Removes PlaybackParameters(0f) crash and all virtual hold/event-swallowing logic.
 *    - Supplements only getMediaMetadata() and getDuration() when mediaId matches.
 *    - Loads local file:// artwork asynchronously (resized <= 512px JPEG) into ByteArray cache
 *      for MediaMetadata.setArtworkData(bytes, PICTURE_TYPE_FRONT_COVER) while preserving
 *      baseMeta embedded artwork when artworkUrl is absent or still loading.
 * 3. Clean MediaSession lifecycle (AudioControlsService.kt):
 *    - Uses removeSession(it) -> it.release() when replacing/clearing/destroying sessions.
 *    - Uses this@AudioControlsService Context for MediaSession.Builder.
 *    - Sets initial metadata via setInitialMetadata() safely before building MediaSession.
 *    - Clears artwork and updates metadata cleanly on onMediaItemTransition without duplicate seekTo.
 * 4. Headphone disconnect pause: explicit ACTION_AUDIO_BECOMING_NOISY receiver in AudioControlsService.
 */
const fs = require('fs');
const path = require('path');

const baseDir = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo-audio',
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'audio'
);

if (!fs.existsSync(baseDir)) {
  console.log('[patch-expo-audio] expo-audio android sources not found; skipping.');
  process.exit(0);
}

function patchFile(relPath, transforms) {
  const filePath = path.join(baseDir, relPath);
  if (!fs.existsSync(filePath)) {
    throw new Error(`[patch-expo-audio] Missing expected file: ${filePath}`);
  }
  let src = fs.readFileSync(filePath, 'utf8');
  let changed = false;

  for (const { name, marker, targets, replacement } of transforms) {
    const markers = Array.isArray(marker) ? marker : marker ? [marker] : [];
    if (markers.some((m) => src.includes(m))) {
      console.log(`[patch-expo-audio] already applied: ${relPath} :: ${name}`);
      continue;
    }
    const candidates = Array.isArray(targets) ? targets : [targets];
    const matched = candidates.find((t) => src.includes(t));
    if (!matched) {
      throw new Error(`[patch-expo-audio] Target not found in ${relPath} :: ${name}`);
    }
    src = src.replace(matched, replacement);
    changed = true;
    console.log(`[patch-expo-audio] applied: ${relPath} :: ${name}`);
  }

  if (changed) {
    fs.writeFileSync(filePath, src, 'utf8');
  }
}

function writePatchedFile(relPath, marker, content) {
  const filePath = path.join(baseDir, relPath);
  if (!fs.existsSync(filePath)) {
    throw new Error(`[patch-expo-audio] Missing expected file: ${filePath}`);
  }
  const existing = fs.readFileSync(filePath, 'utf8');
  if (marker && existing.includes(marker)) {
    console.log(`[patch-expo-audio] already applied: ${relPath} :: ${marker}`);
    return;
  }
  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`[patch-expo-audio] wrote clean patched file: ${relPath}`);
}

// 0. Disable prebuilt local-maven-repo AAR so Gradle compiles our patched Kotlin sources directly!
const expoModuleConfigPath = path.join(__dirname, '..', 'node_modules', 'expo-audio', 'expo-module.config.json');
if (fs.existsSync(expoModuleConfigPath)) {
  const cfg = JSON.parse(fs.readFileSync(expoModuleConfigPath, 'utf8'));
  if (cfg.android && cfg.android.publication) {
    delete cfg.android.publication;
    delete cfg.android.shouldUsePublicationScriptPath;
    fs.writeFileSync(expoModuleConfigPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
    console.log('[patch-expo-audio] disabled prebuilt local-maven-repo publication in expo-module.config.json');
  } else {
    console.log('[patch-expo-audio] already disabled prebuilt publication in expo-module.config.json');
  }
}

// 1. AudioRecords.kt: extend AudioSource + Metadata with mediaId & full metadata fields
patchFile('AudioRecords.kt', [
  {
    name: 'AudioSource full metadata fields',
    marker: '@Field val artist: String? = null',
    targets: [
      `class AudioSource(
  @Field val uri: String?,
  @Field val headers: Map<String, String>?,
  @Field val name: String? = null
) : Record`,
    ],
    replacement: `class AudioSource(
  @Field val uri: String?,
  @Field val headers: Map<String, String>?,
  @Field val name: String? = null,
  @Field val id: String? = null,
  @Field val title: String? = null,
  @Field val artist: String? = null,
  @Field val albumTitle: String? = null,
  @Field val artworkUrl: String? = null,
  @Field val durationMs: Long? = null
) : Record`,
  },
  {
    name: 'Metadata.durationMs and Metadata.mediaId',
    marker: '@Field val mediaId: String? = null',
    targets: [
      `class Metadata(
  @Field val title: String?,
  @Field val artist: String?,
  @Field val albumTitle: String?,
  @Field val artworkUrl: URL?,
  @Field val durationMs: Long? = null
) : Record`,
      `class Metadata(
  @Field val title: String?,
  @Field val artist: String?,
  @Field val albumTitle: String?,
  @Field val artworkUrl: URL?
) : Record`,
    ],
    replacement: `class Metadata(
  @Field val title: String?,
  @Field val artist: String?,
  @Field val albumTitle: String?,
  @Field val artworkUrl: URL?,
  @Field val durationMs: Long? = null,
  @Field val mediaId: String? = null
) : Record`,
  },
]);

// 2. AudioPlaylist.kt: single AudioFocus owner (handleAudioFocus = false) + strict previousMediaItemIndex sync
patchFile('AudioPlaylist.kt', [
  {
    name: 'import C',
    marker: 'import androidx.media3.common.C',
    targets: ['import androidx.media3.common.AudioAttributes'],
    replacement: 'import androidx.media3.common.AudioAttributes\nimport androidx.media3.common.C',
  },
  {
    name: 'ExoPlayer USAGE_MEDIA / CONTENT_TYPE_MUSIC with single AudioFocus owner',
    marker: '/* lw-single-focus */',
    targets: [
      `.setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build(),
      true
    )`,
      '.setAudioAttributes(AudioAttributes.DEFAULT, false)',
    ],
    replacement: `.setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(C.USAGE_MEDIA)
        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
        .build(),
      false /* lw-single-focus */
    )`,
  },
  {
    name: 'force 0:00 on every non-repeat media item transition',
    marker: '/* lw-force-zero-transition */',
    targets: [
      `  override fun onMediaItemChanged(mediaItem: MediaItem?, reason: Int) {
    val currentIndex = ref.currentMediaItemIndex
    if (currentIndex != previousMediaItemIndex) {
      emitTrackChanged(previousMediaItemIndex, currentIndex)
      previousMediaItemIndex = currentIndex
    }
    sendStatusUpdate()
  }`,
    ],
    replacement: `  override fun onMediaItemChanged(mediaItem: MediaItem?, reason: Int) {
    val currentIndex = ref.currentMediaItemIndex
    if (currentIndex != previousMediaItemIndex) {
      val prevIdx = previousMediaItemIndex
      previousMediaItemIndex = currentIndex
      // Always force every new track to start strictly at 0:00 /* lw-force-zero-transition */
      if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT && ref.currentPosition > 0L) {
        ref.seekTo(currentIndex, 0L)
      }
      emitTrackChanged(prevIdx, currentIndex)
      sendStatusUpdate(mapOf("currentTime" to 0.0, "currentIndex" to currentIndex))
      return
    }
    sendStatusUpdate()
  }`,
  },
  {
    name: 'v2 clean skipTo transition',
    marker: ['/* lw-skip-clean-transition */', '/* lw-atomic-zero-skip */'],
    targets: [
      `  fun next() {
    if (ref.hasNextMediaItem()) {
      ref.seekToNextMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(0)
    }
  }

  fun previous() {
    if (ref.hasPreviousMediaItem()) {
      ref.seekToPreviousMediaItem()
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekToDefaultPosition(trackCount - 1)
    }
  }

  override fun nextTrack() {
    next()
  }

  override fun previousTrack() {
    previous()
  }

  fun skipTo(index: Int) {
    if (index !in 0..<trackCount) {
      return
    }
    previousMediaItemIndex = index
    ref.seekToDefaultPosition(index)
    previousMediaItemIndex = ref.currentMediaItemIndex /* lw-skip-sync */
  }`,
      `  fun skipTo(index: Int) {
    if (index !in 0..<trackCount) {
      return
    }
    ref.seekToDefaultPosition(index)
  }`,
    ],
    replacement: `  fun next() { /* lw-atomic-zero-skip */
    val nextIdx = ref.nextMediaItemIndex
    if (nextIdx != C.INDEX_UNSET) {
      ref.seekTo(nextIdx, 0L)
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekTo(0, 0L)
    }
  }

  fun previous() {
    val prevIdx = ref.previousMediaItemIndex
    if (prevIdx != C.INDEX_UNSET) {
      ref.seekTo(prevIdx, 0L)
    } else if (loopMode == LoopMode.ALL && trackCount > 0) {
      ref.seekTo(trackCount - 1, 0L)
    }
  }

  override fun nextTrack() {
    next()
  }

  override fun previousTrack() {
    previous()
  }

  fun skipTo(index: Int) {
    if (index !in 0..<trackCount) {
      return
    }
    previousMediaItemIndex = index
    ref.seekTo(index, 0L)
    previousMediaItemIndex = ref.currentMediaItemIndex /* lw-skip-sync */
  }`,
  },
  {
    name: 'reset previousMediaItemIndex on clear',
    marker: 'previousMediaItemIndex = 0 /* lw-clear-sync */',
    targets: [
      `  fun clear() {
    ref.pause()
    ref.clearMediaItems()
    sources.clear()`,
    ],
    replacement: `  fun clear() {
    ref.pause()
    ref.clearMediaItems()
    sources.clear()
    previousMediaItemIndex = 0 /* lw-clear-sync */`,
  },
  {
    name: 'include active mediaId in currentStatus for stale-event race guard',
    marker: '"mediaId" to ref.currentMediaItem?.mediaId',
    targets: [
      `      "id" to id,
      "currentIndex" to currentTrackIndex,`,
    ],
    replacement: `      "id" to id,
      "mediaId" to ref.currentMediaItem?.mediaId,
      "currentIndex" to currentTrackIndex,`,
  },
  {
    name: 'v4 clean replaceAll atomic playlist replacement',
    marker: '/* lw-replace-all-v1 */',
    targets: [
      `  fun clear() {
    ref.pause()
    ref.clearMediaItems()
    sources.clear()
    previousMediaItemIndex = 0 /* lw-clear-sync */`,
    ],
    replacement: `  fun replaceAll(newSources: List<AudioSource>, startIndex: Int) { /* lw-replace-all-v1 */
    val validSources = mutableListOf<AudioSource>()
    val mediaItems = mutableListOf<MediaItem>()
    newSources.forEach { source ->
      createMediaItemForSource?.invoke(source)?.let { mediaItem ->
        validSources.add(source)
        mediaItems.add(mediaItem)
      }
    }
    sources = validSources
    if (mediaItems.isEmpty()) {
      ref.pause()
      ref.clearMediaItems()
      previousMediaItemIndex = 0
      sendStatusUpdate(
        mapOf(
          "trackCount" to 0,
          "currentIndex" to 0,
          "currentTime" to 0.0,
          "playing" to false
        )
      )
      return
    }
    val clampedStart = startIndex.coerceIn(0, mediaItems.size - 1)
    previousMediaItemIndex = clampedStart
    ref.setMediaItems(mediaItems, clampedStart, 0L)
    ref.prepare()
    sendStatusUpdate(
      mapOf(
        "trackCount" to trackCount,
        "currentIndex" to clampedStart,
        "currentTime" to 0.0
      )
    )
  }

  fun clear() {
    ref.pause()
    ref.clearMediaItems()
    sources.clear()
    previousMediaItemIndex = 0 /* lw-clear-sync */`,
  },
  {
    name: 'v4 only seekTo(0) on transition if position > 250ms',
    marker: 'ref.currentPosition > 250L',
    targets: [
      `if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT && ref.currentPosition > 0L) {`,
    ],
    replacement: `if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT && ref.currentPosition > 250L) {`,
  },
  {
    name: 'clean skipTo transition without prematurely overwriting previousMediaItemIndex',
    marker: '/* lw-skip-clean-transition */',
    targets: [
      `  fun skipTo(index: Int) {
    if (index !in 0..<trackCount) {
      return
    }
    previousMediaItemIndex = index
    ref.seekTo(index, 0L)
    previousMediaItemIndex = ref.currentMediaItemIndex /* lw-skip-sync */
  }`,
    ],
    replacement: `  fun skipTo(index: Int) { /* lw-skip-clean-transition */
    if (index !in 0..<trackCount) {
      return
    }
    if (index == ref.currentMediaItemIndex) {
      ref.seekTo(index, 0L)
      sendStatusUpdate(mapOf("currentTime" to 0.0, "currentIndex" to index))
      return
    }
    ref.seekTo(index, 0L)
  }`,
  },
]);

// 3. AudioModule.kt: pause on CAN_DUCK/mic/comm mode, setWillPauseWhenDucked, safe speakerphone, full MediaItem creation
patchFile('AudioModule.kt', [
  {
    name: 'import MediaMetadata',
    marker: 'import androidx.media3.common.MediaMetadata',
    targets: ['import androidx.media3.common.MediaItem'],
    replacement: 'import androidx.media3.common.MediaItem\nimport androidx.media3.common.MediaMetadata',
  },
  {
    name: 'pause instead of ducking for DO_NOT_MIX_PERSISTENT (prevents muffled HFP playback)',
    marker: ['/* lw-pause-on-duck */', '/* lw-focus-no-hfp-resume */'],
    targets: [
      `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          focusAcquired = false
          allPlayables.forEach { playable ->
            if (playable.isPlaying) {
              playable.isPaused = true
              playable.pause()
            }
          }
        }

        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          if (interruptionMode == InterruptionMode.DUCK_OTHERS || interruptionMode == InterruptionMode.DO_NOT_MIX_PERSISTENT) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }`,
      `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          focusAcquired = false
          allPlayables.forEach { playable ->
            if (playable.isPlaying) {
              playable.isPaused = true
              playable.pause()
            }
          }
        }

        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          if (interruptionMode == InterruptionMode.DUCK_OTHERS) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.5f, rememberVolume = false)
            }
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }`,
    ],
    replacement: `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          focusAcquired = false
          allPlayables.forEach { playable ->
            if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
              playable.isPaused = true
              playable.pause()
            }
          }
        }

        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Only DUCK_OTHERS lowers volume; DO_NOT_MIX_PERSISTENT pauses cleanly /* lw-pause-on-duck */
          // so voice input / mic triggers never play muffled Bluetooth HFP mono audio.
          if (interruptionMode == InterruptionMode.DUCK_OTHERS && audioManager.mode == AudioManager.MODE_NORMAL) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }`,
  },
  {
    name: 'Explicit USAGE_MEDIA + setWillPauseWhenDucked(true)',
    marker: ['setWillPauseWhenDucked(true)', '/* lw-no-pause-on-duck-v8 */'],
    targets: [
      `        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        )
        setAcceptsDelayedFocusGain(true)`,
      `        setAudioAttributes(
          AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        )
        setAcceptsDelayedFocusGain(true)`,
    ],
    replacement: `        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        )
        setWillPauseWhenDucked(true)
        setAcceptsDelayedFocusGain(true)`,
  },
  {
    name: 'earpieceRoutingActive and API 31+ mode change listener fields',
    marker: 'earpieceRoutingActive',
    targets: [
      '  private var shouldRouteThroughEarpiece = false',
    ],
    replacement: `  private var shouldRouteThroughEarpiece = false
  private var earpieceRoutingActive = false
  private var modeChangedListenerRegistered = false
  private var modeChangedListener: Any? = null`,
  },
  {
    name: 'register OnModeChangedListener in OnCreate',
    marker: ['addOnModeChangedListener', 'registerAudioRecordingCallback'],
    targets: [
      `    OnCreate {
      audioManager = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      context.registerReceiver(ringerModeReceiver, IntentFilter(AudioManager.RINGER_MODE_CHANGED_ACTION))
    }`,
    ],
    replacement: `    OnCreate {
      audioManager = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      context.registerReceiver(ringerModeReceiver, IntentFilter(AudioManager.RINGER_MODE_CHANGED_ACTION))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !modeChangedListenerRegistered) {
        val listener = AudioManager.OnModeChangedListener { mode ->
          appContext.mainQueue.launch {
            if (mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_IN_CALL) {
              allPlayables.forEach { playable ->
                if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                  playable.isPaused = true
                  playable.pause()
                }
              }
            } else if (mode == AudioManager.MODE_NORMAL) {
              val toResume = allPlayables.filter { it.isPaused }.toList()
              if (toResume.isNotEmpty() && audioEnabled && shouldPlayInSilentMode() && focusRequestRegistered) {
                when (requestAudioFocus()) {
                  AudioFocusResult.GRANTED,
                  AudioFocusResult.NOT_REQUESTED -> resumeInterruptedPlayables(toResume)
                  else -> Unit
                }
              }
            }
          }
        }
        try {
          audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(context), listener)
          modeChangedListener = listener
          modeChangedListenerRegistered = true
        } catch (_: Exception) {
          // Ignore on restricted OEM builds
        }
      }
    }`,
  },
  {
    name: 'unregister OnModeChangedListener in OnDestroy',
    marker: 'removeOnModeChangedListener',
    targets: [
      `    OnDestroy {
      context.unregisterReceiver(ringerModeReceiver)`,
    ],
    replacement: `    OnDestroy {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && modeChangedListenerRegistered) {
        try {
          (modeChangedListener as? AudioManager.OnModeChangedListener)?.let {
            audioManager.removeOnModeChangedListener(it)
          }
        } catch (_: Exception) {
          // Ignore
        }
        modeChangedListenerRegistered = false
        modeChangedListener = null
      }
      context.unregisterReceiver(ringerModeReceiver)`,
  },
  {
    name: 'guard updatePlaySoundThroughEarpiece so Bluetooth/headset routing is untouched',
    marker: 'if (!playThroughEarpiece && !earpieceRoutingActive)',
    targets: [
      `  @Suppress("DEPRECATION")
  private fun updatePlaySoundThroughEarpiece(playThroughEarpiece: Boolean) {
    audioManager.mode = if (playThroughEarpiece) {
      AudioManager.MODE_IN_COMMUNICATION
    } else {
      AudioManager.MODE_NORMAL
    }
    audioManager.setSpeakerphoneOn(!playThroughEarpiece)
  }`,
    ],
    replacement: `  @Suppress("DEPRECATION")
  private fun updatePlaySoundThroughEarpiece(playThroughEarpiece: Boolean) {
    if (!playThroughEarpiece && !earpieceRoutingActive) {
      return
    }
    earpieceRoutingActive = playThroughEarpiece
    audioManager.mode = if (playThroughEarpiece) {
      AudioManager.MODE_IN_COMMUNICATION
    } else {
      AudioManager.MODE_NORMAL
    }
    audioManager.setSpeakerphoneOn(!playThroughEarpiece)
  }`,
  },
  {
    name: 'populate full MediaItem (mediaId + MediaMetadata) inside AudioPlaylist setMediaItemCreator',
    marker: '/* lw-rich-mediaitem */',
    targets: [
      `          playlist.setMediaItemCreator { source ->
            source.uri?.let { uriString ->
              val uri = uriString.toUri()
              when {
                isRawResource(uri) -> {
                  val file = getResourceName(uri, uriString)
                  MediaItem.fromUri(getRawResourceURI(file))
                }
                else -> MediaItem.fromUri(uri)
              }
            }
          }`,
    ],
    replacement: `          playlist.setMediaItemCreator { source ->
            source.uri?.let { uriString ->
              val uri = uriString.toUri()
              val resolvedUri = when {
                isRawResource(uri) -> {
                  val file = getResourceName(uri, uriString)
                  getRawResourceURI(file)
                }
                else -> uri
              }
              val metaBuilder = MediaMetadata.Builder() /* lw-rich-mediaitem */
                .setTitle(source.title ?: source.name)
                .setArtist(source.artist)
                .setAlbumTitle(source.albumTitle)
              source.artworkUrl?.takeIf { it.isNotBlank() }?.let { artStr ->
                metaBuilder.setArtworkUri(artStr.toUri())
              }
              source.durationMs?.takeIf { it > 0L }?.let { durMs ->
                metaBuilder.setDurationMs(durMs)
              }
              MediaItem.Builder()
                .setMediaId(source.id?.takeIf { it.isNotBlank() } ?: uriString)
                .setUri(resolvedUri)
                .setMediaMetadata(metaBuilder.build())
                .build()
            }
          }`,
  },
  {
    name: 'import AudioDeviceInfo, AudioRecordingConfiguration, MediaRecorder',
    marker: 'import android.media.AudioRecordingConfiguration',
    targets: ['import android.media.AudioManager'],
    replacement:
      'import android.media.AudioDeviceInfo\nimport android.media.AudioManager\nimport android.media.AudioRecordingConfiguration\nimport android.media.MediaRecorder',
  },
  {
    name: 'Bluetooth output + mic recording + comm device fields and helpers',
    marker: '/* lw-bt-mic-guard-v2 */',
    targets: [
      `  private var modeChangedListenerRegistered = false
  private var modeChangedListener: Any? = null`,
    ],
    replacement: `  private var modeChangedListenerRegistered = false
  private var modeChangedListener: Any? = null
  private var recordingCallbackRegistered = false
  private var recordingCallback: Any? = null
  private var commDeviceListenerRegistered = false
  private var commDeviceListener: Any? = null

  /* lw-bt-mic-guard-v2 */
  private fun isBluetoothOutputActive(): Boolean {
    return try {
      val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      outputs.any { device ->
        when (device.type) {
          AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
          AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> true
          else -> {
            val isBleHeadsetOrSpeaker =
              Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                (device.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                  device.type == AudioDeviceInfo.TYPE_BLE_SPEAKER)
            val isBleBroadcast =
              Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                device.type == AudioDeviceInfo.TYPE_BLE_BROADCAST
            isBleHeadsetOrSpeaker || isBleBroadcast
          }
        }
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun isMicAudioSource(source: Int): Boolean {
    return when (source) {
      MediaRecorder.AudioSource.MIC,
      MediaRecorder.AudioSource.VOICE_COMMUNICATION,
      MediaRecorder.AudioSource.VOICE_RECOGNITION,
      MediaRecorder.AudioSource.CAMCORDER,
      MediaRecorder.AudioSource.UNPROCESSED -> true
      else -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
        source == MediaRecorder.AudioSource.VOICE_PERFORMANCE
    }
  }

  private fun isMicRecordingActive(configs: List<AudioRecordingConfiguration>? = null): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
    return try {
      val activeConfigs = configs ?: audioManager.activeRecordingConfigurations
      activeConfigs.any { cfg ->
        val silenced = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) cfg.isClientSilenced else false
        !silenced && isMicAudioSource(cfg.clientAudioSource)
      }
    } catch (_: Exception) {
      false
    }
  }

  @Suppress("DEPRECATION")
  private fun isBluetoothCommDeviceActive(): Boolean {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val commType = audioManager.communicationDevice?.type
        commType == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
          commType == AudioDeviceInfo.TYPE_BLE_HEADSET
      } else {
        audioManager.isBluetoothScoOn
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun isRestrictedAudioMode(mode: Int): Boolean {
    return mode == AudioManager.MODE_IN_COMMUNICATION ||
      mode == AudioManager.MODE_IN_CALL ||
      mode == AudioManager.MODE_RINGTONE ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && mode == AudioManager.MODE_CALL_SCREENING)
  }

  private fun shouldBlockForBluetoothMicOrComm(): Boolean {
    return isBluetoothOutputActive() &&
      (isMicRecordingActive() || isBluetoothCommDeviceActive() || isRestrictedAudioMode(audioManager.mode))
  }

  private fun pauseAllWithoutAutoResume() {
    releaseAudioFocus()
    allPlayables.forEach { playable ->
      playable.isPaused = false
      if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
        playable.pause()
      }
    }
  }`,
  },
  {
    name: 'v2 AudioFocus TRANSIENT and CAN_DUCK never auto-resume into Bluetooth HFP/SCO',
    marker: '/* lw-focus-no-hfp-resume */',
    targets: [
      `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          focusAcquired = false
          allPlayables.forEach { playable ->
            if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
              playable.isPaused = true
              playable.pause()
            }
          }
        }

        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Only DUCK_OTHERS lowers volume; DO_NOT_MIX_PERSISTENT pauses cleanly /* lw-pause-on-duck */
          // so voice input / mic triggers never play muffled Bluetooth HFP mono audio.
          if (interruptionMode == InterruptionMode.DUCK_OTHERS && audioManager.mode == AudioManager.MODE_NORMAL) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }`,
    ],
    replacement: `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> { /* lw-focus-no-hfp-resume */
          if (shouldBlockForBluetoothMicOrComm() || isRestrictedAudioMode(audioManager.mode)) {
            pauseAllWithoutAutoResume()
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }

        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Only DUCK_OTHERS lowers volume when in MODE_NORMAL without Bluetooth mic/comm active.
          if (
            interruptionMode == InterruptionMode.DUCK_OTHERS &&
            audioManager.mode == AudioManager.MODE_NORMAL &&
            !shouldBlockForBluetoothMicOrComm()
          ) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            pauseAllWithoutAutoResume()
          }
        }`,
  },
  {
    name: 'v2 defer playWithAudioFocus while Bluetooth mic/comm route is active',
    marker: 'Deferred playback while Bluetooth microphone/communication route is active',
    targets: [
      `    if (!shouldPlayInSilentMode()) {
      return
    }
    val focusResult = requestAudioFocus()`,
    ],
    replacement: `    if (!shouldPlayInSilentMode()) {
      return
    }
    if (shouldBlockForBluetoothMicOrComm()) {
      Log.w(TAG, "Deferred playback while Bluetooth microphone/communication route is active")
      playable.isPaused = false
      return
    }
    val focusResult = requestAudioFocus()`,
  },
  {
    name: 'v2 OnModeChangedListener (no auto-resume) + AudioRecordingCallback + OnCommunicationDeviceChangedListener',
    marker: 'registerAudioRecordingCallback',
    targets: [
      `        val listener = AudioManager.OnModeChangedListener { mode ->
          appContext.mainQueue.launch {
            if (mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_IN_CALL) {
              allPlayables.forEach { playable ->
                if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                  playable.isPaused = true
                  playable.pause()
                }
              }
            } else if (mode == AudioManager.MODE_NORMAL) {
              val toResume = allPlayables.filter { it.isPaused }.toList()
              if (toResume.isNotEmpty() && audioEnabled && shouldPlayInSilentMode() && focusRequestRegistered) {
                when (requestAudioFocus()) {
                  AudioFocusResult.GRANTED,
                  AudioFocusResult.NOT_REQUESTED -> resumeInterruptedPlayables(toResume)
                  else -> Unit
                }
              }
            }
          }
        }
        try {
          audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(context), listener)
          modeChangedListener = listener
          modeChangedListenerRegistered = true
        } catch (_: Exception) {
          // Ignore on restricted OEM builds
        }
      }`,
    ],
    replacement: `        val listener = AudioManager.OnModeChangedListener { mode ->
          appContext.mainQueue.launch {
            if (isRestrictedAudioMode(mode)) {
              pauseAllWithoutAutoResume()
            }
          }
        }
        try {
          audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(context), listener)
          modeChangedListener = listener
          modeChangedListenerRegistered = true
        } catch (_: Exception) {
          // Ignore on restricted OEM builds
        }
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !recordingCallbackRegistered) {
        val recCb = object : AudioManager.AudioRecordingCallback() {
          override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
            appContext.mainQueue.launch {
              if (isBluetoothOutputActive() && isMicRecordingActive(configs)) {
                pauseAllWithoutAutoResume()
              }
            }
          }
        }
        try {
          audioManager.registerAudioRecordingCallback(recCb, null)
          recordingCallback = recCb
          recordingCallbackRegistered = true
        } catch (_: Exception) {
          // Ignore on restricted OEM builds
        }
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !commDeviceListenerRegistered) {
        val commListener = AudioManager.OnCommunicationDeviceChangedListener { device ->
          appContext.mainQueue.launch {
            val devType = device?.type
            if (
              devType == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
              devType == AudioDeviceInfo.TYPE_BLE_HEADSET
            ) {
              pauseAllWithoutAutoResume()
            }
          }
        }
        try {
          audioManager.addOnCommunicationDeviceChangedListener(
            ContextCompat.getMainExecutor(context),
            commListener
          )
          commDeviceListener = commListener
          commDeviceListenerRegistered = true
        } catch (_: Exception) {
          // Ignore on restricted OEM builds
        }
      }`,
  },
  {
    name: 'v2 unregister AudioRecordingCallback and OnCommunicationDeviceChangedListener in OnDestroy',
    marker: 'unregisterAudioRecordingCallback',
    targets: [
      `      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && modeChangedListenerRegistered) {
        try {
          (modeChangedListener as? AudioManager.OnModeChangedListener)?.let {
            audioManager.removeOnModeChangedListener(it)
          }
        } catch (_: Exception) {
          // Ignore
        }
        modeChangedListenerRegistered = false
        modeChangedListener = null
      }`,
    ],
    replacement: `      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && modeChangedListenerRegistered) {
        try {
          (modeChangedListener as? AudioManager.OnModeChangedListener)?.let {
            audioManager.removeOnModeChangedListener(it)
          }
        } catch (_: Exception) {
          // Ignore
        }
        modeChangedListenerRegistered = false
        modeChangedListener = null
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && recordingCallbackRegistered) {
        try {
          (recordingCallback as? AudioManager.AudioRecordingCallback)?.let {
            audioManager.unregisterAudioRecordingCallback(it)
          }
        } catch (_: Exception) {
          // Ignore
        }
        recordingCallbackRegistered = false
        recordingCallback = null
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && commDeviceListenerRegistered) {
        try {
          (commDeviceListener as? AudioManager.OnCommunicationDeviceChangedListener)?.let {
            audioManager.removeOnCommunicationDeviceChangedListener(it)
          }
        } catch (_: Exception) {
          // Ignore
        }
        commDeviceListenerRegistered = false
        commDeviceListener = null
      }`,
  },
  {
    name: 'v4 expose AudioPlaylist replaceAll function',
    marker: 'Function("replaceAll")',
    targets: [
      `      Function("clear") { playlist: AudioPlaylist ->`,
    ],
    replacement: `      Function("replaceAll") { playlist: AudioPlaylist, sources: List<AudioSource>, startIndex: Int ->
        runOnMain {
          playlist.replaceAll(sources, startIndex)
        }
      }

      Function("clear") { playlist: AudioPlaylist ->`,
  },
  {
    name: 'v8 disable setWillPauseWhenDucked so OS notifications never force pause',
    marker: '/* lw-no-pause-on-duck-v8 */',
    targets: [
      `        setWillPauseWhenDucked(true)`,
    ],
    replacement: `        setWillPauseWhenDucked(false) /* lw-no-pause-on-duck-v8 */`,
  },
  {
    name: 'v8 keep playing at full volume on notification CAN_DUCK (still pause on Bluetooth mic/call)',
    marker: '/* lw-keep-playing-on-duck-v8 */',
    targets: [
      `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Only DUCK_OTHERS lowers volume when in MODE_NORMAL without Bluetooth mic/comm active.
          if (
            interruptionMode == InterruptionMode.DUCK_OTHERS &&
            audioManager.mode == AudioManager.MODE_NORMAL &&
            !shouldBlockForBluetoothMicOrComm()
          ) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            pauseAllWithoutAutoResume()
          }
        }`,
      `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
          // Only DUCK_OTHERS lowers volume; DO_NOT_MIX_PERSISTENT pauses cleanly /* lw-pause-on-duck */
          // so voice input / mic triggers never play muffled Bluetooth HFP mono audio.
          if (interruptionMode == InterruptionMode.DUCK_OTHERS && audioManager.mode == AudioManager.MODE_NORMAL) {
            allPlayables.forEach { playable ->
              playable.setVolume(playable.previousVolume * 0.25f, rememberVolume = false)
            }
          } else {
            focusAcquired = false
            allPlayables.forEach { playable ->
              if (playable.isPlaying || playable.hasActivePlaybackIntent()) {
                playable.isPaused = true
                playable.pause()
              }
            }
          }
        }`,
    ],
    replacement: `        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> { /* lw-keep-playing-on-duck-v8 */
          // Normal notification chimes keep playing at full volume without pausing or ducking.
          // Bluetooth mic/SCO and active call modes still hard-pause to avoid muffled HFP playback.
          if (shouldBlockForBluetoothMicOrComm() || isRestrictedAudioMode(audioManager.mode)) {
            pauseAllWithoutAutoResume()
          }
        }`,
  },
]);

// 4. MetadataInjectingPlayer.kt: clean passthrough + async resized artworkData ByteArray cache
writePatchedFile('service/MetadataInjectingPlayer.kt', '/* lw-clean-metadata-player-v7 */', `package expo.modules.audio.service /* lw-clean-metadata-player-v7 */

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import androidx.core.net.toUri
import androidx.media3.common.FlagSet
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import expo.modules.audio.Metadata
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.util.IdentityHashMap

// MediaSession reads artwork and track info from Player.mediaMetadata, while expo-audio lock-screen
// metadata can update independently of the active MediaItem. This wrapper supplements only
// getMediaMetadata() and getDuration() when mediaId matches, and forwards all ExoPlayer events
// unmodified directly to MediaSession.
@UnstableApi
internal class MetadataInjectingPlayer(
  player: Player
) : ForwardingPlayer(player) {
  private val handler = Handler(applicationLooper)
  private val listeners = IdentityHashMap<Player.Listener, Player.Listener>()
  private val artworkScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val artworkCacheLock = Any()
  private val artworkCache = object : LinkedHashMap<String, ByteArray>(16, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ByteArray>?): Boolean {
      return size > MAX_CACHED_ARTWORKS
    }
  }
  private val loadingArtworkKeys = mutableSetOf<String>()
  private val failedArtworkKeys = mutableSetOf<String>()

  @Volatile
  private var injectedMetadata: Metadata? = null

  @Volatile
  private var released: Boolean = false

  override fun addListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.getOrPut(listener) { MetadataForwardingListener(listener) }
    }
    super.addListener(forwardingListener)
  }

  override fun removeListener(listener: Player.Listener) {
    val forwardingListener = synchronized(listeners) {
      listeners.remove(listener)
    }
    super.removeListener(forwardingListener ?: listener)
  }

  fun setInitialMetadata(metadata: Metadata?) {
    injectedMetadata = metadata
    metadata?.artworkUrl?.let { requestArtworkBytesLoad(it) }
  }

  fun releaseWrapper() {
    released = true
    artworkScope.cancel()
    synchronized(artworkCacheLock) {
      loadingArtworkKeys.clear()
      failedArtworkKeys.clear()
      artworkCache.clear()
    }
  }

  private fun matchingInjectedMetadata(): Metadata? {
    val meta = injectedMetadata ?: return null
    val metaId = meta.mediaId
    val curId = super.getCurrentMediaItem()?.mediaId
    if (metaId != null && curId != null && metaId != curId) {
      return null
    }
    return meta
  }

  private fun resolveEffectiveDurationMs(): Long? {
    val injectedDur = matchingInjectedMetadata()?.durationMs
    if (injectedDur != null && injectedDur > 0L) return injectedDur
    val itemDur = super.getCurrentMediaItem()?.mediaMetadata?.durationMs
    if (itemDur != null && itemDur > 0L) return itemDur
    val playerDur = super.getDuration()
    return if (playerDur > 0L) playerDur else null
  }

  private fun getCachedArtworkBytes(key: String): ByteArray? =
    synchronized(artworkCacheLock) { artworkCache[key] }

  private fun activeArtworkKey(): String? {
    val meta = matchingInjectedMetadata()
    meta?.artworkUrl?.toString()?.takeIf { it.isNotBlank() }?.let { return it }
    return super.getMediaMetadata().artworkUri?.toString()?.takeIf { it.isNotBlank() }
  }

  private fun emitMetadataChanged() {
    if (released) return
    val newMetadata = mediaMetadata
    val events = Player.Events(
      FlagSet.Builder()
        .add(Player.EVENT_MEDIA_METADATA_CHANGED)
        .build()
    )
    val currentListeners = synchronized(listeners) {
      listeners.keys.toList()
    }
    currentListeners.forEach {
      it.onMediaMetadataChanged(newMetadata)
    }
    currentListeners.forEach {
      it.onEvents(this, events)
    }
  }

  private fun requestArtworkBytesLoad(url: URL) {
    if (released) return
    if (!url.protocol.equals("file", ignoreCase = true)) return
    val key = url.toString()
    synchronized(artworkCacheLock) {
      if (artworkCache.containsKey(key) || loadingArtworkKeys.contains(key) || failedArtworkKeys.contains(key)) {
        return
      }
      loadingArtworkKeys.add(key)
    }

    artworkScope.launch {
      val bytes = try {
        decodeResizedArtworkJpeg(url, MAX_ARTWORK_DIM_PX)
      } catch (_: Exception) {
        null
      }
      synchronized(artworkCacheLock) {
        loadingArtworkKeys.remove(key)
        if (bytes != null && bytes.isNotEmpty()) {
          artworkCache[key] = bytes
        } else {
          failedArtworkKeys.add(key)
        }
      }
      if (bytes != null && bytes.isNotEmpty() && !released) {
        handler.post {
          if (!released && activeArtworkKey() == key) {
            emitMetadataChanged()
          }
        }
      }
    }
  }

  private fun decodeResizedArtworkJpeg(url: URL, maxDimPx: Int): ByteArray? {
    val file = try {
      File(url.toURI())
    } catch (_: Exception) {
      File(url.path)
    }
    if (!file.exists() || !file.canRead()) return null

    val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    file.inputStream().use { BitmapFactory.decodeStream(it, null, boundsOpts) }
    val srcW = boundsOpts.outWidth
    val srcH = boundsOpts.outHeight
    if (srcW <= 0 || srcH <= 0) return null

    var sampleSize = 1
    while (srcW / (sampleSize * 2) >= maxDimPx || srcH / (sampleSize * 2) >= maxDimPx) {
      sampleSize *= 2
    }

    val decodeOpts = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    var bitmap = file.inputStream().use { BitmapFactory.decodeStream(it, null, decodeOpts) }
      ?: return null

    val maxSide = maxOf(bitmap.width, bitmap.height)
    if (maxSide > maxDimPx) {
      val scale = maxDimPx.toFloat() / maxSide.toFloat()
      val dstW = (bitmap.width * scale).toInt().coerceAtLeast(1)
      val dstH = (bitmap.height * scale).toInt().coerceAtLeast(1)
      val scaled = Bitmap.createScaledBitmap(bitmap, dstW, dstH, true)
      if (scaled !== bitmap) {
        bitmap.recycle()
        bitmap = scaled
      }
    }

    val out = ByteArrayOutputStream()
    return try {
      bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
      out.toByteArray().takeIf { it.isNotEmpty() }
    } finally {
      bitmap.recycle()
    }
  }

  override fun getMediaMetadata(): MediaMetadata {
    val baseMeta = super.getMediaMetadata()
    val metadata = matchingInjectedMetadata()

    if (metadata == null) {
      val baseUri = baseMeta.artworkUri
      if (baseMeta.artworkData == null && baseUri != null && "file".equals(baseUri.scheme, ignoreCase = true)) {
        val key = baseUri.toString()
        val cachedBytes = getCachedArtworkBytes(key)
        if (cachedBytes != null) {
          return baseMeta.buildUpon()
            .setArtworkData(cachedBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
            .build()
        }
        try {
          requestArtworkBytesLoad(URL(key))
        } catch (_: Exception) {
          // Ignore malformed URI
        }
      }
      return baseMeta
    }

    val builder = baseMeta.buildUpon()
    metadata.title?.let { builder.setTitle(it) }
    metadata.artist?.let { builder.setArtist(it) }
    metadata.albumTitle?.let { builder.setAlbumTitle(it) }

    val artworkUrl = metadata.artworkUrl
    if (artworkUrl != null) {
      val key = artworkUrl.toString()
      builder.setArtworkUri(key.toUri())
      val cachedBytes = getCachedArtworkBytes(key)
      if (cachedBytes != null) {
        builder.setArtworkData(cachedBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
      } else {
        // Preserve baseMeta embedded artwork until resized ByteArray finishes loading off main thread.
        requestArtworkBytesLoad(artworkUrl)
      }
    }

    val resolvedDur = resolveEffectiveDurationMs()
    if (resolvedDur != null && resolvedDur > 0L) {
      builder.setDurationMs(resolvedDur)
    }
    return builder.build()
  }

  override fun getDuration(): Long {
    val realDur = super.getDuration()
    if (realDur > 0L) {
      return realDur
    }
    val injectedDur = matchingInjectedMetadata()?.durationMs
    if (injectedDur != null && injectedDur > 0L) {
      return injectedDur
    }
    val metaDur = super.getMediaMetadata().durationMs
    return if (metaDur != null && metaDur > 0L) metaDur else realDur
  }

  fun updateMetadata(metadata: Metadata?) {
    if (Looper.myLooper() != applicationLooper) {
      handler.post { updateMetadata(metadata) }
      return
    }
    if (released) return

    metadata?.artworkUrl?.let { requestArtworkBytesLoad(it) }

    val previousMetadata = mediaMetadata
    injectedMetadata = metadata
    val newMetadata = mediaMetadata

    if (previousMetadata == newMetadata) {
      return
    }

    emitMetadataChanged()
  }

  private inner class MetadataForwardingListener(
    private val listener: Player.Listener
  ) : Player.Listener by listener {
    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      val metaId = injectedMetadata?.mediaId
      if (metaId != null && metaId != mediaItem?.mediaId) {
        injectedMetadata = null
      }
      listener.onMediaItemTransition(mediaItem, reason)
      listener.onMediaMetadataChanged(this@MetadataInjectingPlayer.mediaMetadata)
    }

    override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) {
      listener.onMediaMetadataChanged(this@MetadataInjectingPlayer.mediaMetadata)
    }

    override fun onEvents(player: Player, events: Player.Events) {
      listener.onEvents(this@MetadataInjectingPlayer, events)
    }
  }

  companion object {
    private const val MAX_ARTWORK_DIM_PX = 512
    private const val JPEG_QUALITY = 85
    private const val MAX_CACHED_ARTWORKS = 24
  }
}
`);

// 5. AudioControlsService.kt: noisy receiver + instant notification update on onMediaItemTransition
patchFile('service/AudioControlsService.kt', [
  {
    name: 'import BroadcastReceiver & IntentFilter',
    marker: 'import android.content.BroadcastReceiver',
    targets: ['import android.content.Context'],
    replacement: 'import android.content.BroadcastReceiver\nimport android.content.Context\nimport android.content.IntentFilter',
  },
  {
    name: 'import MediaItem',
    marker: 'import androidx.media3.common.MediaItem',
    targets: ['import androidx.media3.common.Player'],
    replacement: 'import androidx.media3.common.MediaItem\nimport androidx.media3.common.Player',
  },
  {
    name: 'becomingNoisyReceiver field',
    marker: 'becomingNoisyReceiver',
    targets: ['  private lateinit var audioManager: AudioManager'],
    replacement: `  private lateinit var audioManager: AudioManager
  private var noisyReceiverRegistered = false
  private val becomingNoisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
        appContext?.mainQueue?.launch {
          currentPlayable?.let { playable ->
            playable.isPaused = false
            playable.player.pause()
            updateSessionCustomLayout(false)
            postOrStartForegroundNotification(startInForeground = false)
          }
        }
      }
    }
  }`,
  },
  {
    name: 'register noisyReceiver in onCreate',
    marker: 'if (!noisyReceiverRegistered)',
    targets: [
      `  override fun onCreate() {
    super.onCreate()
    audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
    createNotificationChannelIfNeeded()
  }`,
    ],
    replacement: `  override fun onCreate() {
    super.onCreate()
    audioManager = getSystemService(AUDIO_SERVICE) as AudioManager
    createNotificationChannelIfNeeded()
    if (!noisyReceiverRegistered) {
      val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(becomingNoisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        registerReceiver(becomingNoisyReceiver, filter)
      }
      noisyReceiverRegistered = true
    }
  }`,
  },
  {
    name: 'unregister noisyReceiver in onDestroy',
    marker: 'unregisterReceiver(becomingNoisyReceiver)',
    targets: [
      `  override fun onDestroy() {
    super.onDestroy()`,
    ],
    replacement: `  override fun onDestroy() {
    if (noisyReceiverRegistered) {
      try {
        unregisterReceiver(becomingNoisyReceiver)
      } catch (_: Exception) {
        // Ignore
      }
      noisyReceiverRegistered = false
    }
    super.onDestroy()`,
  },
  {
    name: 'sync notification metadata + MediaSession + forced 0:00 on onMediaItemTransition',
    marker: ['/* lw-transition-meta-v3 */', '/* lw-transition-meta-v6 */'],
    targets: [
      `    val listener = object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { /* lw-transition-meta */
        val itemMeta = mediaItem?.mediaMetadata ?: return
        val newId = mediaItem.mediaId.takeIf { it.isNotBlank() }
        if (newId == null || newId != currentMetadata?.mediaId) {
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = itemMeta.durationMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }
    }`,
      `    val listener = object : Player.Listener {
      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }
    }`,
    ],
    replacement: `    val listener = object : Player.Listener {
      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { /* lw-transition-meta-v3 */
        val itemMeta = mediaItem?.mediaMetadata ?: return
        val newId = mediaItem.mediaId.takeIf { it.isNotBlank() }
        // Treat every background/auto transition as a completely separate track starting at 0:00
        if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) {
          currentPlayable?.player?.let { p ->
            if (p.currentPosition > 20L) {
              p.seekTo(p.currentMediaItemIndex, 0L)
            }
          }
        }
        if (newId == null || newId != currentMetadata?.mediaId) {
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = itemMeta.durationMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          sessionMetadataPlayer?.updateMetadata(nextMeta)
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }
    }`,
  },
  {
    name: 'compare full Metadata fields in updateMetadataInternal',
    marker: 'metadata?.mediaId == currentMetadata?.mediaId',
    targets: [
      `  private fun updateMetadataInternal(playable: LockScreenPlayable, metadata: Metadata?) {
    if (playable != currentPlayable || metadata == currentMetadata) {
      return
    }`,
    ],
    replacement: `  private fun updateMetadataInternal(playable: LockScreenPlayable, metadata: Metadata?) {
    val sameMeta =
      metadata?.mediaId == currentMetadata?.mediaId &&
      metadata?.title == currentMetadata?.title &&
      metadata?.artist == currentMetadata?.artist &&
      metadata?.albumTitle == currentMetadata?.albumTitle &&
      metadata?.artworkUrl == currentMetadata?.artworkUrl &&
      metadata?.durationMs == currentMetadata?.durationMs
      if (playable != currentPlayable || sameMeta) {
      return
    }`,
  },
  {
    name: 'ensure COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM is explicitly enabled for non-live tracks',
    marker: '/* lw-ensure-seek-command */',
    targets: [
      `      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        }
        return commands.build()
      }`,
    ],
    replacement: `      override fun getAvailableCommands(): Player.Commands {
        val commands = super.getAvailableCommands().buildUpon()
        if (isLive) {
          commands.remove(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        } else {
          commands.add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM) /* lw-ensure-seek-command */
        }
        return commands.build()
      }`,
  },
  {
    name: 'v3 import PlaybackException',
    marker: 'import androidx.media3.common.PlaybackException',
    targets: ['import androidx.media3.common.MediaItem'],
    replacement:
      'import androidx.media3.common.MediaItem\nimport androidx.media3.common.PlaybackException',
  },
  {
    name: 'v3 release sessionMetadataPlayer in clearSessionInternal',
    marker: ['sessionMetadataPlayer?.release()\n    sessionMetadataPlayer = null', '/* lw-clear-session-v6 */'],
    targets: [
      `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer = null
    clearArtwork()`,
    ],
    replacement: `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer?.release()
    sessionMetadataPlayer = null
    clearArtwork()`,
  },
  {
    name: 'v3 release sessionMetadataPlayer in onDestroy',
    marker: ['sessionMetadataPlayer?.release()\n    sessionMetadataPlayer = null\n    currentPlayable = null', '/* lw-destroy-session-v6 */'],
    targets: [
      `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer = null
    currentPlayable = null`,
    ],
    replacement: `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer?.release()
    sessionMetadataPlayer = null
    currentPlayable = null`,
  },
  {
    name: 'v5 release sessionMetadataPlayer before nulling in setActivePlayableInternal and setPlayableOptions',
    marker: ['/* lw-transition-meta-v5 */', '/* lw-set-active-v6 */'],
    targets: [
      `      mediaSession?.release()
      sessionMetadataPlayer = null

      appContext?.mainQueue?.launch {`,
    ],
    replacement: `      mediaSession?.release() /* lw-transition-meta-v5 */
      sessionMetadataPlayer?.release()
      sessionMetadataPlayer = null

      appContext?.mainQueue?.launch {`,
  },
  {
    name: 'v5 release sessionMetadataPlayer before nulling in setPlayableOptions',
    marker: ['mediaSession?.release()\n      sessionMetadataPlayer?.release()\n      sessionMetadataPlayer = null\n      appContext?.mainQueue?.launch {', '/* lw-set-options-v6 */'],
    targets: [
      `      mediaSession?.release()
      sessionMetadataPlayer = null
      appContext?.mainQueue?.launch {`,
    ],
    replacement: `      mediaSession?.release()
      sessionMetadataPlayer?.release()
      sessionMetadataPlayer = null
      appContext?.mainQueue?.launch {`,
  },
  {
    name: 'v5 relax position seek guard inside AudioControlsService onMediaItemTransition to > 250ms',
    marker: ['if (p.currentPosition > 250L)', '/* lw-transition-meta-v6 */'],
    targets: [
      `if (p.currentPosition > 20L) {`,
    ],
    replacement: `if (p.currentPosition > 250L) {`,
  },
  {
    name: 'v3 clearArtwork + durationMs fallback on transition + onPlayerError hold release',
    marker: ['/* lw-transition-meta-v4 */', '/* lw-transition-meta-v6 */'],
    targets: [
      `        if (newId == null || newId != currentMetadata?.mediaId) {
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = itemMeta.durationMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          sessionMetadataPlayer?.updateMetadata(nextMeta)
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }`,
    ],
    replacement: `        if (newId == null || newId != currentMetadata?.mediaId) { /* lw-transition-meta-v4 */
          clearArtwork()
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val resolvedDurMs = itemMeta.durationMs?.takeIf { it > 0L }
            ?: currentPlayable?.player?.duration?.takeIf { it > 0L }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = resolvedDurMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          sessionMetadataPlayer?.updateMetadata(nextMeta)
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_IDLE || playbackState == Player.STATE_ENDED) {
          sessionMetadataPlayer?.clearHoldOnError()
        }
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlayerError(error: PlaybackException) {
        sessionMetadataPlayer?.clearHoldOnError()
        postOrStartForegroundNotification(startInForeground = false)
      }`,
  },
  {
    name: 'v6 clean MediaSession lifecycle, Service Context, initial metadata, and transition cleanup',
    marker: '/* lw-session-lifecycle-v6 */',
    targets: [
      `  private fun setActivePlayableInternal(`,
    ],
    replacement: `  private fun releaseCurrentMediaSession(): MediaSession? { /* lw-session-lifecycle-v6 */
    val oldSession = mediaSession
    oldSession?.let { session ->
      try {
        removeSession(session)
      } catch (_: Exception) {
        // Ignore if session was already detached
      }
      session.release()
    }
    mediaSession = null
    sessionMetadataPlayer?.releaseWrapper()
    sessionMetadataPlayer = null
    return oldSession
  }

  private fun setActivePlayableInternal(`,
  },
  {
    name: 'v6 use Service context + setInitialMetadata + removeSession->release in setActivePlayableInternal',
    marker: '/* lw-set-active-v6 */',
    targets: [
      `    if (playable != null) {
      mediaSession?.release() /* lw-transition-meta-v5 */
      sessionMetadataPlayer?.release()
      sessionMetadataPlayer = null

      appContext?.mainQueue?.launch {
        val context = appContext?.reactContext ?: return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          updateMetadata(metadata)
        }
        // Distinguish this lock-screen session from the basic session built in
        // \`buildBasicMediaSession\` (and from sessions for other players); two
        // MediaSession instances with the empty default ID throw on construction.
        val session = MediaSession.Builder(context, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        // Replace the basic media session with a session connected to our playback service.
        playable.mediaSession.release()
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)

        postOrStartForegroundNotification(startInForeground = true)

        addPlayerListener(playable)

        // Initial update now that session exists
        postOrStartForegroundNotification(startInForeground = false)
      }
    } else {`,
      `    if (playable != null) {
      mediaSession?.release()
      sessionMetadataPlayer = null

      appContext?.mainQueue?.launch {
        val context = appContext?.reactContext ?: return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          updateMetadata(metadata)
        }
        // Distinguish this lock-screen session from the basic session built in
        // \`buildBasicMediaSession\` (and from sessions for other players); two
        // MediaSession instances with the empty default ID throw on construction.
        val session = MediaSession.Builder(context, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        // Replace the basic media session with a session connected to our playback service.
        playable.mediaSession.release()
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)

        postOrStartForegroundNotification(startInForeground = true)

        addPlayerListener(playable)

        // Initial update now that session exists
        postOrStartForegroundNotification(startInForeground = false)
      }
    } else {`,
    ],
    replacement: `    if (playable != null) { /* lw-set-active-v6 */
      val oldSession = releaseCurrentMediaSession()

      appContext?.mainQueue?.launch {
        if (currentPlayable !== playable) return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          setInitialMetadata(metadata)
        }
        // Distinguish this lock-screen session from the basic session built in
        // \`buildBasicMediaSession\` (and from sessions for other players); two
        // MediaSession instances with the empty default ID throw on construction.
        val session = MediaSession.Builder(this@AudioControlsService, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        // Replace the basic media session with a session connected to our playback service.
        if (playable.mediaSession !== oldSession) {
          playable.mediaSession.release()
        }
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)

        postOrStartForegroundNotification(startInForeground = true)

        addPlayerListener(playable)

        // Initial update now that session exists
        postOrStartForegroundNotification(startInForeground = false)
      }
    } else {`,
  },
  {
    name: 'v6 use Service context + setInitialMetadata + removeSession->release in setPlayableOptions',
    marker: '/* lw-set-options-v6 */',
    targets: [
      `      mediaSession?.release()
      sessionMetadataPlayer?.release()
      sessionMetadataPlayer = null
      appContext?.mainQueue?.launch {
        val context = appContext?.reactContext ?: return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          updateMetadata(metadata)
        }
        val session = MediaSession.Builder(context, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        playable.mediaSession.release()
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }`,
      `      mediaSession?.release()
      sessionMetadataPlayer = null
      appContext?.mainQueue?.launch {
        val context = appContext?.reactContext ?: return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          updateMetadata(metadata)
        }
        val session = MediaSession.Builder(context, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        playable.mediaSession.release()
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }`,
    ],
    replacement: `      val oldSession = releaseCurrentMediaSession() /* lw-set-options-v6 */
      appContext?.mainQueue?.launch {
        if (currentPlayable !== playable) return@launch
        val sessionPlayer = MetadataInjectingPlayer(resolveSessionPlayer(playable, options)).apply {
          setInitialMetadata(metadata)
        }
        val session = MediaSession.Builder(this@AudioControlsService, sessionPlayer)
          .setId("ExpoAudioLockScreenSession_\${playable.player.hashCode()}")
          .setCallback(AudioMediaSessionCallback(this@AudioControlsService))
          .build()

        if (playable.mediaSession !== oldSession) {
          playable.mediaSession.release()
        }
        playable.mediaSession = session

        addSession(session)
        mediaSession = session
        sessionMetadataPlayer = sessionPlayer

        updateSessionCustomLayout(playable.player.isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }`,
  },
  {
    name: 'v6 releaseCurrentMediaSession in clearSessionInternal',
    marker: '/* lw-clear-session-v6 */',
    targets: [
      `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer?.release()
    sessionMetadataPlayer = null
    clearArtwork()`,
    ],
    replacement: `    releaseCurrentMediaSession() /* lw-clear-session-v6 */
    clearArtwork()`,
  },
  {
    name: 'v6 releaseCurrentMediaSession in onDestroy',
    marker: '/* lw-destroy-session-v6 */',
    targets: [
      `    mediaSession?.release()
    mediaSession = null
    sessionMetadataPlayer?.release()
    sessionMetadataPlayer = null
    currentPlayable = null`,
    ],
    replacement: `    releaseCurrentMediaSession() /* lw-destroy-session-v6 */
    currentPlayable = null`,
  },
  {
    name: 'v6 clean onMediaItemTransition without duplicate seekTo or clearHoldOnError',
    marker: '/* lw-transition-meta-v6 */',
    targets: [
      `      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { /* lw-transition-meta-v3 */
        val itemMeta = mediaItem?.mediaMetadata ?: return
        val newId = mediaItem.mediaId.takeIf { it.isNotBlank() }
        // Treat every background/auto transition as a completely separate track starting at 0:00
        if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT) {
          currentPlayable?.player?.let { p ->
            if (p.currentPosition > 250L) {
              p.seekTo(p.currentMediaItemIndex, 0L)
            }
          }
        }
        if (newId == null || newId != currentMetadata?.mediaId) { /* lw-transition-meta-v4 */
          clearArtwork()
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val resolvedDurMs = itemMeta.durationMs?.takeIf { it > 0L }
            ?: currentPlayable?.player?.duration?.takeIf { it > 0L }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = resolvedDurMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          sessionMetadataPlayer?.updateMetadata(nextMeta)
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (playbackState == Player.STATE_IDLE || playbackState == Player.STATE_ENDED) {
          sessionMetadataPlayer?.clearHoldOnError()
        }
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlayerError(error: PlaybackException) {
        sessionMetadataPlayer?.clearHoldOnError()
        postOrStartForegroundNotification(startInForeground = false)
      }`,
    ],
    replacement: `      override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { /* lw-transition-meta-v6 */
        val itemMeta = mediaItem?.mediaMetadata ?: return
        val newId = mediaItem.mediaId.takeIf { it.isNotBlank() }
        if (newId == null || newId != currentMetadata?.mediaId) {
          clearArtwork()
          val artUrl = try {
            itemMeta.artworkUri?.toString()?.takeIf { it.isNotBlank() }?.let { URL(it) }
          } catch (_: Exception) {
            null
          }
          val resolvedDurMs = itemMeta.durationMs?.takeIf { it > 0L }
            ?: currentPlayable?.player?.duration?.takeIf { it > 0L }
          val nextMeta = Metadata(
            title = itemMeta.title?.toString(),
            artist = itemMeta.artist?.toString(),
            albumTitle = itemMeta.albumTitle?.toString(),
            artworkUrl = artUrl,
            durationMs = resolvedDurMs,
            mediaId = newId
          )
          currentMetadata = nextMeta
          sessionMetadataPlayer?.updateMetadata(nextMeta)
          updateArtwork(nextMeta, postUpdate = true)
          postOrStartForegroundNotification(startInForeground = false)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        updateSessionCustomLayout(isPlaying)
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        postOrStartForegroundNotification(startInForeground = false)
      }

      override fun onPlayerError(error: PlaybackException) {
        postOrStartForegroundNotification(startInForeground = false)
      }`,
  },
  {
    name: 'v6 fix missing indentation typo on updateMetadataInternal sameMeta check',
    marker: '    if (playable != currentPlayable || sameMeta) {',
    targets: [
      '      if (playable != currentPlayable || sameMeta) {',
    ],
    replacement: '    if (playable != currentPlayable || sameMeta) {',
  },
  {
    name: 'v7 call releaseWrapper instead of ForwardingPlayer.release()',
    marker: '/* lw-release-wrapper-v7 */',
    targets: [
      `    mediaSession = null
    sessionMetadataPlayer?.release()
    sessionMetadataPlayer = null
    return oldSession`,
    ],
    replacement: `    mediaSession = null /* lw-release-wrapper-v7 */
    sessionMetadataPlayer?.releaseWrapper()
    sessionMetadataPlayer = null
    return oldSession`,
  },
]);

console.log('[patch-expo-audio] All Android native v6 patches verified cleanly.');
