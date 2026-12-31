import { useEffect, useState } from 'react';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import {
  DEFAULT_AUDIO_OUTPUT,
  normalizeAudioOutput,
  type AudioOutputInfo,
} from './audioOutputUtils';

export type { AudioOutputInfo, AudioOutputKind } from './audioOutputUtils';
export {
  formatAudioOutputLabel,
  getAudioOutputIconName,
  normalizeAudioOutput,
} from './audioOutputUtils';

export function useAudioOutputDevice(): AudioOutputInfo {
  const [output, setOutput] = useState<AudioOutputInfo>(DEFAULT_AUDIO_OUTPUT);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const mod = (NativeModules as Record<string, any>).AudioOutputModule;
    if (!mod || typeof mod.getCurrentOutput !== 'function') return;

    let mounted = true;
    mod
      .getCurrentOutput()
      .then((res: unknown) => {
        if (mounted) setOutput(normalizeAudioOutput(res));
      })
      .catch(() => {});

    const emitter = new NativeEventEmitter(mod);
    const sub = emitter.addListener('onAudioOutputChanged', (payload: unknown) => {
      if (mounted) setOutput(normalizeAudioOutput(payload));
    });

    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return output;
}
