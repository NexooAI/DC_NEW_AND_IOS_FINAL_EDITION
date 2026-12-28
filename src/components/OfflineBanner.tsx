import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const OfflineBanner: React.FC = () => {
  const [isOffline, setIsOffline] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const slideAnim = useRef(new Animated.Value(-50)).current;
  let topInset = 0;
  try {
    topInset = useSafeAreaInsets()?.top || 0;
  } catch {
    topInset = 0;
  }

  useEffect(() => {
    const handleState = (state: any) => {
      const offline = state?.isConnected === false || state?.isInternetReachable === false;
      setIsOffline(offline);

      if (offline) {
        setIsDismissed(false);
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }).start();
      } else {
        Animated.timing(slideAnim, {
          toValue: -50,
          duration: 250,
          useNativeDriver: true,
        }).start();
      }
    };

    NetInfo.fetch().then(handleState).catch(() => {});
    const unsubscribe = NetInfo.addEventListener(handleState);

    return () => unsubscribe();
  }, [slideAnim]);

  if (!isOffline || isDismissed) {
    return null;
  }

  return (
    <Animated.View
      style={[
        styles.container,
        {
          paddingTop: Math.max(6, topInset > 0 ? topInset : 6),
          transform: [{ translateY: slideAnim }],
        },
      ]}
    >
      <View style={styles.content}>
        <Ionicons name="cloud-offline-outline" size={16} color="#78350F" style={styles.icon} />
        <Text style={styles.text} numberOfLines={1}>
          Offline Mode • Showing cached data
        </Text>
      </View>
      <TouchableOpacity
        testID="offline-banner-close"
        accessibilityLabel="Dismiss offline banner"
        onPress={() => setIsDismissed(true)}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={styles.closeBtn}
      >
        <Ionicons name="close" size={16} color="#78350F" />
      </TouchableOpacity>
    </Animated.View>
  );
};

export default OfflineBanner;

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingVertical: 6,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 9999,
    width: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  icon: {
    marginRight: 8,
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
    letterSpacing: 0.2,
  },
  closeBtn: {
    padding: 2,
    marginLeft: 8,
  },
});
