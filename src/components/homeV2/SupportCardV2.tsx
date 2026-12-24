import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  Alert,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { moderateScale } from "react-native-size-matters";
import useGlobalStore, { useAppTheme } from "@/store/global.store";
import { useTranslation } from "@/hooks/useTranslation";
import APP_CONFIG from "@/constants/appConfig";
import { fetchRemoteConfig } from "@/services/configService";

interface SupportCardV2Props {
  onPress?: () => void;
}

export const SupportCardV2: React.FC<SupportCardV2Props> = ({ onPress }) => {
  const router = useRouter();
  const theme = useAppTheme();
  const { t } = useTranslation();
  const [, setConfigTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    fetchRemoteConfig()
      .then(() => {
        if (mounted) setConfigTick((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleSupportPress = () => {
    if (onPress) {
      onPress();
    } else {
      const remoteBrand = (APP_CONFIG as any)?.brand || {};
      const mobile = remoteBrand.mobile || (theme.constants as any)?.mobile || "919876543210";
      Linking.openURL(`tel:${mobile}`).catch(() => {
        router.push("/(app)/(tabs)/home/faq" as any);
      });
    }
  };

  const primaryColor = theme?.colors?.primary || "#850111";

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.card}
        onPress={handleSupportPress}
        activeOpacity={0.88}
      >
        {/* Left Headset Icon */}
        <View style={styles.iconCircle}>
          <Ionicons name="headset" size={24} color={primaryColor} />
        </View>

        {/* Center Text */}
        <View style={styles.textContainer}>
          <Text style={[styles.title, { color: primaryColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t("needHelp", { defaultValue: "Need Help?" })}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t("wereHereForYou", { defaultValue: "We're here for you" })}
          </Text>
        </View>

        {/* Right Action Button */}
        <View style={[styles.actionButton, { borderColor: primaryColor, backgroundColor: primaryColor }]}>
          <Text style={styles.actionText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
            {t("contactSupport", { defaultValue: "Contact Support" })}
          </Text>
          <Ionicons name="arrow-forward" size={12} color="#FFFFFF" />
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: moderateScale(16),
    paddingVertical: moderateScale(6),
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFDF9",
    borderRadius: moderateScale(16),
    paddingVertical: moderateScale(12),
    paddingHorizontal: moderateScale(14),
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.35)",
    shadowColor: "#850111",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  iconCircle: {
    width: moderateScale(40),
    height: moderateScale(40),
    borderRadius: moderateScale(20),
    backgroundColor: "rgba(133, 1, 17, 0.08)",
    justifyContent: "center",
    alignItems: "center",
    marginRight: moderateScale(10),
  },
  textContainer: {
    flex: 1,
  },
  title: {
    fontSize: moderateScale(14),
    fontWeight: "800",
    color: "#850111",
  },
  subtitle: {
    fontSize: moderateScale(11),
    fontWeight: "500",
    color: "#64748B",
    marginTop: 1,
  },
  actionButton: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#850111",
    paddingHorizontal: moderateScale(12),
    paddingVertical: moderateScale(6),
    borderRadius: moderateScale(20),
    backgroundColor: "#850111",
    gap: moderateScale(4),
  },
  actionText: {
    fontSize: moderateScale(11.5),
    fontWeight: "700",
    color: "#FFFFFF",
  },
});

export default SupportCardV2;
