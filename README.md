# LyricWave

ローカル音源向けの同期歌詞プレイヤー（Android / Expo / React Native）。

端末内の音楽ファイルをスキャンして再生し、単語単位の同期歌詞・英語のオフラインカタカナ発音ガイド・タブレット2ペイン表示・1:1分割カバー画面などに対応しています。

## 主な機能

- **単語単位・行単位の同期歌詞**: 滑らかなスイープ描画（AndroidネイティブKotlinビュー）と重なり行・間奏3点インジケーターに対応
- **完全オフライン・カタカナ発音ガイド**: CMU Pronouncing Dictionary を同梱し、通信なしで英語歌詞の下に発音ガイドを表示（設定でON/OFF）
- **音質ラベル表示**: FLAC / Hi-Res Lossless / Lossless / AAC / MP3 / OGG / OPUS を自動判定してシークバー下に表示
- **音声出力先のリアルタイム表示**: Bluetooth機器名・有線イヤホン・USBオーディオ・本体スピーカーをネイティブで検知して表示
- **マルチレイアウト**: スマートフォン、タブレット横向き2ペイン、1:1分割・小型カバー画面に対応
- **バックグラウンド再生 & AudioFocus制御**: 通知音では再生を止めず、Bluetoothマイク使用時や通話時・イヤホン切断時のみ安全に停止
- **ローカルライブラリ管理**: 今日の3曲（重複回避・履歴表示）、お気に入り、プレイリスト、長押し削除＆ブラックリスト復元
- **動的グラデーション背景（Beta）**: ジャケット画像から抽出した複数の色を分離したまま動かす試験機能（標準オフ、通常は静止ぼかし）
- **歌詞ツール**: ±0.1秒 / ±0.5秒 / ±1.0秒のタイミング調整（曲別保存）、別候補の再取得、カスタム歌詞読み込み

## 技術構成

- Expo SDK 58 / React Native 0.88 (Fabric / New Architecture)
- TypeScript / React Native Reanimated 4 / Gesture Handler 3
- `expo-audio`（Android Media3 / `MediaSession`・`AudioFocus` カスタムパッチ: `scripts/patch-expo-audio.js`）
- Android Kotlin ネイティブモジュール・ビュー
  - `LyricWaveSweepTextView`: 単語スイープ描画（単一 `Choreographer` クロック）
  - `LyricWaveDynamicBackdropView`: 動的グラデーション背景（Beta）
  - `AudioOutputModule`: 音声出力先デバイス検知
  - `ThemePrefsModule`: 起動時のライト/ダークテーマ同期

## 開発・テスト

```bash
npm install
npx tsc --noEmit
node --import ./tests/ts-loader.mjs --test tests/*.test.ts
```

## ダウンロード

Android APK は [GitHub Releases](../../releases) からダウンロードできます。

## ライセンス

[MIT](./LICENSE)
