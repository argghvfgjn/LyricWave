const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const PLAYBACK_SERVICE_NAME = 'expo.modules.audio.service.AudioControlsService';
const MEDIA_BUTTON_RECEIVER_NAME = 'androidx.media3.session.MediaButtonReceiver';

const REQUIRED_PERMISSIONS = [
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.WAKE_LOCK',
  'android.permission.MODIFY_AUDIO_SETTINGS',
];

function ensureIntentFilterAction(component, actionName) {
  if (!Array.isArray(component['intent-filter'])) {
    component['intent-filter'] = [];
  }
  const hasAction = component['intent-filter'].some(
    (filter) =>
      Array.isArray(filter.action) &&
      filter.action.some((a) => a && a.$ && a.$['android:name'] === actionName)
  );
  if (!hasAction) {
    if (component['intent-filter'].length === 0) {
      component['intent-filter'].push({ action: [] });
    }
    if (!Array.isArray(component['intent-filter'][0].action)) {
      component['intent-filter'][0].action = [];
    }
    component['intent-filter'][0].action.push({
      $: { 'android:name': actionName },
    });
  }
}

/**
 * Configures Android Media3 MediaSessionService & MediaButtonReceiver so that
 * standard Android media notifications, lock screen controls, media output controls,
 * headset/Bluetooth media buttons, and background playback auto-advance work reliably.
 */
function withAndroidMediaSession(config) {
  config = AndroidConfig.Permissions.withPermissions(config, REQUIRED_PERMISSIONS);

  config = withAndroidManifest(config, (cfg) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);

    if (!Array.isArray(application.service)) {
      application.service = [];
    }

    let playbackService = application.service.find(
      (svc) => svc && svc.$ && svc.$['android:name'] === PLAYBACK_SERVICE_NAME
    );

    if (!playbackService) {
      playbackService = {
        $: {
          'android:name': PLAYBACK_SERVICE_NAME,
          'android:exported': 'true',
          'android:foregroundServiceType': 'mediaPlayback',
        },
        'intent-filter': [],
      };
      application.service.push(playbackService);
    } else {
      playbackService.$['android:exported'] = 'true';
      playbackService.$['android:foregroundServiceType'] = 'mediaPlayback';
    }

    ensureIntentFilterAction(playbackService, 'androidx.media3.session.MediaSessionService');
    ensureIntentFilterAction(playbackService, 'android.intent.action.MEDIA_BUTTON');

    if (!Array.isArray(application.receiver)) {
      application.receiver = [];
    }

    let mediaButtonReceiver = application.receiver.find(
      (rcv) => rcv && rcv.$ && rcv.$['android:name'] === MEDIA_BUTTON_RECEIVER_NAME
    );

    if (!mediaButtonReceiver) {
      mediaButtonReceiver = {
        $: {
          'android:name': MEDIA_BUTTON_RECEIVER_NAME,
          'android:exported': 'true',
        },
        'intent-filter': [],
      };
      application.receiver.push(mediaButtonReceiver);
    } else {
      mediaButtonReceiver.$['android:exported'] = 'true';
    }

    ensureIntentFilterAction(mediaButtonReceiver, 'android.intent.action.MEDIA_BUTTON');

    return cfg;
  });

  return config;
}

module.exports = withAndroidMediaSession;
