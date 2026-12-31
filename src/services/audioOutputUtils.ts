import type { AppLanguage } from '../i18n/strings';

export type AudioOutputKind = 'bluetooth' | 'wired' | 'usb' | 'external' | 'speaker';

export interface AudioOutputInfo {
  kind: AudioOutputKind;
  /** Raw Bluetooth/USB device name when provided by Android OS (empty for built-in speaker). */
  name: string;
}

export const DEFAULT_AUDIO_OUTPUT: AudioOutputInfo = { kind: 'speaker', name: '' };

export function normalizeAudioOutput(raw: unknown): AudioOutputInfo {
  if (!raw || typeof raw !== 'object') return DEFAULT_AUDIO_OUTPUT;
  const obj = raw as { kind?: unknown; name?: unknown };
  const k = typeof obj.kind === 'string' ? obj.kind : 'speaker';
  const kind: AudioOutputKind =
    k === 'bluetooth' || k === 'wired' || k === 'usb' || k === 'external' || k === 'speaker'
      ? k
      : 'speaker';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  return { kind, name };
}

export function formatAudioOutputLabel(info: AudioOutputInfo, language: AppLanguage): string {
  if (info.name) return info.name;
  switch (info.kind) {
    case 'bluetooth':
      return language === 'ja' ? 'Bluetooth オーディオ' : 'Bluetooth audio';
    case 'wired':
      return language === 'ja' ? '有線イヤホン' : 'Wired headphones';
    case 'usb':
      return language === 'ja' ? 'USB オーディオ' : 'USB audio';
    case 'external':
      return language === 'ja' ? '外部出力' : 'External output';
    case 'speaker':
    default:
      return language === 'ja' ? 'このデバイス' : 'This device';
  }
}

export function getAudioOutputIconName(
  kind: AudioOutputKind
): 'bluetooth' | 'headset-outline' | 'hardware-chip-outline' | 'tv-outline' | 'phone-portrait-outline' {
  switch (kind) {
    case 'bluetooth':
      return 'bluetooth';
    case 'wired':
      return 'headset-outline';
    case 'usb':
      return 'hardware-chip-outline';
    case 'external':
      return 'tv-outline';
    case 'speaker':
    default:
      return 'phone-portrait-outline';
  }
}
