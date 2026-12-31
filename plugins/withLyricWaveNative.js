const { AndroidConfig, withAndroidManifest, withAndroidColors } = require('expo/config-plugins');

const REQUEST_HEADERS_KEY = 'expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY';
const DEFAULT_CHANNEL_NAME = 'local-production';

/**
 * Ensures local Gradle release builds bake the dedicated EAS Update channel header
 * (`expo-channel-name: local-production`) and pure black adaptive icon background.
 * Also preserves the native theme/splash styles configuration intent.
 */
function withLyricWaveNative(config) {
  config = withAndroidColors(config, (cfg) => {
    cfg.modResults = AndroidConfig.Colors.assignColorValue(cfg.modResults, {
      name: 'iconBackground',
      value: '#000000',
    });
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    if (!Array.isArray(application['meta-data'])) {
      application['meta-data'] = [];
    }
    const headersObj =
      config.updates && config.updates.requestHeaders
        ? config.updates.requestHeaders
        : { 'expo-channel-name': DEFAULT_CHANNEL_NAME };
    const headersJson = JSON.stringify(headersObj);

    const existing = application['meta-data'].find(
      (item) => item && item.$ && item.$['android:name'] === REQUEST_HEADERS_KEY
    );
    if (existing) {
      existing.$['android:value'] = headersJson;
    } else {
      application['meta-data'].push({
        $: {
          'android:name': REQUEST_HEADERS_KEY,
          'android:value': headersJson,
        },
      });
    }
    return cfg;
  });

  return config;
}

module.exports = withLyricWaveNative;
