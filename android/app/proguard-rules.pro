# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# LyricWave custom native modules & Fabric-safe view managers
-keep class com.LyricWave.app.ThemePrefsModule { *; }
-keep class com.LyricWave.app.AudioOutputModule { *; }
-keep class com.LyricWave.app.LyricWaveKanaRevealView { *; }
-keep class com.LyricWave.app.LyricWaveKanaRevealManager { *; }
-keep class com.LyricWave.app.LyricWaveSweepTextView { *; }
-keep class com.LyricWave.app.LyricWaveSweepTextManager { *; }
-keep class com.LyricWave.app.LyricWaveDynamicBackdropView { *; }
-keep class com.LyricWave.app.LyricWaveDynamicBackdropManager { *; }
-keep class com.LyricWave.app.LyricWaveNativePackage { *; }
