import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

interface ArtworkTileProps {
  uri?: string;
  palette: [string, string, string];
  size: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export const ArtworkTile = React.memo(function ArtworkTile({
  uri,
  palette,
  size,
  borderRadius = 10,
  style,
}: ArtworkTileProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [uri]);

  const showImage = Boolean(uri && !failed);
  const showFallbackGradient = !showImage || !loaded;

  return (
    <View
      style={[
        styles.container,
        { width: size, height: size, borderRadius },
        style,
      ]}
    >
      {showFallbackGradient ? (
        <LinearGradient
          colors={[palette[0], palette[1], palette[2]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, { borderRadius }]}
        />
      ) : null}
      {showImage ? (
        <Image
          source={{ uri }}
          fadeDuration={0}
          style={{ width: size, height: size, borderRadius }}
          resizeMode="cover"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setFailed(true);
            setLoaded(false);
          }}
        />
      ) : (
        <View style={styles.fallbackIcon}>
          <Ionicons
            name="disc-outline"
            size={Math.max(18, Math.round(size * 0.36))}
            color="rgba(255,255,255,0.72)"
          />
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#161c2c',
  },
  fallbackIcon: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
