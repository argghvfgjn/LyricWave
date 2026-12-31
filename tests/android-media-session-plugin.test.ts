import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const withAndroidMediaSession = require('../plugins/withAndroidMediaSession.js');
const { compileModsAsync } = require('expo/config-plugins');

test('withAndroidMediaSession configures MediaSessionService, MediaButtonReceiver & required Android permissions idempotently', async () => {
  const baseConfig: any = {
    name: 'LyricWave',
    slug: 'lyricwave',
    android: {
      package: 'com.LyricWave.app',
      permissions: ['android.permission.READ_MEDIA_AUDIO'],
    },
  };

  // Run plugin twice to verify idempotency (zero duplicate services/receivers/actions)
  const modConfig1 = withAndroidMediaSession(baseConfig);
  const modConfig2 = withAndroidMediaSession(modConfig1);

  const perms: string[] = modConfig2.android.permissions;
  for (const required of [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    'android.permission.WAKE_LOCK',
    'android.permission.MODIFY_AUDIO_SETTINGS',
  ]) {
    assert.ok(perms.includes(required), `Missing required permission ${required}`);
  }

  // Simulate manifest mod execution directly on a representative AndroidManifest object
  const mockManifest: any = {
    manifest: {
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          service: [
            {
              $: {
                'android:name': 'expo.modules.audio.service.AudioControlsService',
                'android:exported': 'false',
                'android:foregroundServiceType': 'mediaPlayback',
              },
              'intent-filter': [
                {
                  action: [{ $: { 'android:name': 'androidx.media3.session.MediaSessionService' } }],
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const manifestMod = modConfig2.mods?.android?.manifest;
  assert.equal(typeof manifestMod, 'function', 'Expected AndroidManifest mod to be registered');

  const res = await manifestMod({
    ...modConfig2,
    modRequest: { projectRoot: process.cwd(), platform: 'android', modName: 'manifest' },
    modResults: mockManifest,
  });

  const app = res.modResults.manifest.application[0];
  const services = app.service.filter(
    (s: any) => s.$['android:name'] === 'expo.modules.audio.service.AudioControlsService'
  );
  assert.equal(services.length, 1, 'Expected exactly 1 AudioControlsService entry');
  assert.equal(services[0].$['android:exported'], 'true');
  assert.equal(services[0].$['android:foregroundServiceType'], 'mediaPlayback');

  const svcActions = services[0]['intent-filter'].flatMap((f: any) =>
    f.action.map((a: any) => a.$['android:name'])
  );
  assert.ok(svcActions.includes('androidx.media3.session.MediaSessionService'));
  assert.ok(svcActions.includes('android.intent.action.MEDIA_BUTTON'));

  const receivers = app.receiver.filter(
    (r: any) => r.$['android:name'] === 'androidx.media3.session.MediaButtonReceiver'
  );
  assert.equal(receivers.length, 1, 'Expected exactly 1 MediaButtonReceiver entry');
  assert.equal(receivers[0].$['android:exported'], 'true');
  const rcvActions = receivers[0]['intent-filter'].flatMap((f: any) =>
    f.action.map((a: any) => a.$['android:name'])
  );
  assert.ok(rcvActions.includes('android.intent.action.MEDIA_BUTTON'));

  void compileModsAsync;
});
