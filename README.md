# LyricWave

Android 端末に入っている音楽ファイルを再生するための、シンプルなローカル音楽プレイヤーです。同期歌詞の表示と、英語歌詞のカタカナ発音ガイドを内蔵しています。

APK は [Releases](../../releases) からダウンロードできます。

## できること

### 再生とライブラリ
- 端末内の音楽ファイル（MP3 / M4A / AAC / FLAC / OGG / OPUS など）をスキャンして再生できます。
- 曲一覧・お気に入り・プレイリスト・アーティスト別・フォルダ別で整理できます。
- 「今日の3曲」タブでは、直近で選ばれた曲を避けて毎日3曲ピックアップします（履歴は設定から見られます）。
- 曲の長押しで一覧から削除できます。削除した曲は設定の「削除した曲」に残り、復元しない限り再スキャンしても出てきません。
- シークバーの下に、再生中のファイルの形式（Hi-Res Lossless / Lossless / AAC / MP3 など）を表示します。
- 音声の出力先（Bluetooth 機器名、有線イヤホン、USB オーディオ、このデバイス）をプレイヤー画面に表示します。
- 通知音が鳴っただけでは再生を止めずに続けます。Bluetooth マイクの使用中・通話中・イヤホン切断時だけ安全に一時停止します。

### 歌詞
- 単語ごと・行ごとの同期歌詞を表示できます。タイミングがずれる曲は ±0.1 秒 / ±0.5 秒 / ±1.0 秒で調整して曲ごとに保存できます。
- 別の歌詞候補の取り直しや、自分で用意した LRC / TTML / テキスト歌詞の読み込みにも対応しています。
- 英語の歌詞には、同梱の発音辞書（CMU Pronouncing Dictionary）を使って通信なしでカタカナのフリガナを出せます（設定でオン/オフ可能）。

### 画面レイアウト
- スマホの通常表示のほか、タブレット横向きでは左にジャケット・操作ボタン、右に歌詞を並べる2ペイン表示になります。
- 1:1 分割や縦幅の狭い画面では、歌詞や余計なボタンを省いたシンプルなカバー表示に切り替わります。
- 通常時の背景はジャケット画像のぼかしです（タブレットは強め、スマホは通常）。設定から「動的グラデーション（Beta）」をオンにすると、ジャケットから抽出した色を動かす背景に切り替えられます。

## 要求する権限

| 権限 | 使う理由 |
| --- | --- |
| `READ_MEDIA_AUDIO` | 端末内の音楽ファイルを見つけて再生するため（Android 13 以降） |
| `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` | 音楽ファイルを読み込むため（Android 12 以前） |
| `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_MEDIA_PLAYBACK` | アプリを閉じたり画面を消したりしても再生を続けるため |
| `POST_NOTIFICATIONS` | 通知欄に再生コントロールを出すため |
| `WAKE_LOCK` | 画面オフ中に音声が途切れないようにするため |
| `MODIFY_AUDIO_SETTINGS` | オーディオ設定や出力先の切り替えを正しく扱うため |
| `READ_MEDIA_VISUAL_USER_SELECTED` | 一部端末でのメディア選択ダイアログ互換のため |

以下の権限は**要求しません**（マニフェストで明示的にブロックしています）。
- マイク録音（`RECORD_AUDIO`）
- 写真・動画へのアクセス（`READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO`）

## 技術構成

- Expo SDK 58 / React Native 0.88 (New Architecture)
- TypeScript / React Native Reanimated 4 / Gesture Handler 3
- `expo-audio`（Android Media3 / `MediaSession`・`AudioFocus` 向けのパッチを `scripts/patch-expo-audio.js` に同梱）
- Android ネイティブコード（Kotlin）
  - `LyricWaveSweepTextView`: 単語スイープ描画
  - `LyricWaveDynamicBackdropView`: 動的グラデーション背景（Beta）
  - `AudioOutputModule`: 音声出力先デバイスの検知
  - `ThemePrefsModule`: 起動直後のライト/ダーク設定の反映

## 開発・テスト

```bash
npm install
npx tsc --noEmit
node --import ./tests/ts-loader.mjs --test tests/*.test.ts
```

## ライセンス

[Apache License 2.0](./LICENSE)

Copyright 2026 LyricWave

Apache License 2.0 のもとで、個人・商用を問わず利用・改変・再配布ができます。再配布や改変版を公開する場合は、同梱の `LICENSE` と著作権表示を残し、変更したファイルに変更があることを明記してください。
