import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Easing,
  BackHandler,
  Alert,
  ToastAndroid,
  Platform,
  Linking,
  ScrollView
} from "react-native";
import { runAfterInteractions } from "@/utils/interactionUtils";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { theme } from "@/constants/theme";
import { useTranslation } from "@/hooks/useTranslation";
import useGlobalStore, { useAppTheme, getAppConfig } from "@/store/global.store";
import { logger } from "@/utils/logger";
import { responsiveUtils } from "@/utils/responsiveUtils";

// Responsive constants
const { wp, hp, rf, rp, rm, rb, getShadows } = responsiveUtils;
const shadows = getShadows();

export default function PaymentFailure() {
  const theme = useAppTheme();
  styles = getStyles(theme);
  const { t } = useTranslation();
  const params = useLocalSearchParams();
  const router = useRouter();
  const { user, setTabVisibility } = useGlobalStore();

  const type = (Array.isArray(params.type) ? params.type[0] : params.type) || "";
  const isBillPayment = type === "bill";
  const userId = Array.isArray(params.userId) ? params.userId[0] : (params.userId || user?.id?.toString() || "");
  const investmentId = Array.isArray(params.investmentId) ? params.investmentId[0] : (params.investmentId || "");

  useEffect(() => {
    if (isBillPayment && userId) {
      const fetchBills = async () => {
        try {
          const { billsAPI } = await import("@/services/api");
          await billsAPI.getUserBills(userId);
        } catch (err) {
          logger.error("Failed to fetch user bills on payment failure:", err);
        }
      };
      fetchBills();
    }
  }, [isBillPayment, userId]);

  // Hide tab bar on focus & Handle Back Button
  useFocusEffect(
    useCallback(() => {
      setTabVisibility(false);
      
      const onBackPress = () => {
        if (isBillPayment) {
          router.replace("/(app)/bill_payment");
        } else if (type === "booking" || type === "advance_booking") {
          router.replace("/(tabs)/home/BookingHistory");
        } else if (type === "scheme" && investmentId && investmentId !== "0" && investmentId !== "undefined") {
          router.replace({
            pathname: "/(tabs)/savings/SavingsDetail",
            params: { investmentId }
          });
        } else {
          router.replace("/(tabs)/home");
        }
        return true;
      };

      const backHandler = BackHandler.addEventListener('hardwareBackPress', onBackPress);

      return () => {
        setTabVisibility(true);
        backHandler.remove();
      };
    }, [setTabVisibility, router, isBillPayment, type, investmentId])
  );

  // Log payment failure data when component mounts
  useEffect(() => {
    const logData = {
      timestamp: new Date().toISOString(),
      message: params.message,
      txnId: params.txnId,
      orderId: params.orderId,
      amount: params.amount,
      status: params.status,
      allParams: params,
    };

    logger.log("📋 PAYMENT FAILURE PAGE - Received Params:", logData);

    // Also save to persistent storage (survives crashes)
    logger.payment("PAYMENT FAILURE PAGE - Params Received", logData);
  }, []);

  const [fadeAnim] = useState(new Animated.Value(0));
  const [scaleAnim] = useState(new Animated.Value(0.8));
  const [pulseAnim] = useState(new Animated.Value(1));
  const [iconAnim] = useState(new Animated.Value(0));


  useEffect(() => {
    // Initial animation sequence
    Animated.sequence([
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 600,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 7,
          useNativeDriver: true,
        }),
      ]),
      Animated.timing(iconAnim, {
        toValue: 1,
        duration: 400,
        easing: Easing.out(Easing.back(1.5)),
        useNativeDriver: true,
      }),
    ]).start();

    // Infinite pulse animation
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.1,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    ).start();
  }, []);

  const handleHomePress = () => {
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      router.replace("/(tabs)/home");
    });
  };

  const handleRetryPress = () => {
    handleRetry();
  };

  const handleCopy = async (text: string, label: string) => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    if (Platform.OS === 'android') {
      ToastAndroid.show(`${label} Copied`, ToastAndroid.SHORT);
    } else {
      Alert.alert("Copied", `${label} copied to clipboard`);
    }
  };

  const handleSupportPress = async () => {
    const whatsappUrl = `whatsapp://send?phone=${theme.constants.whatsapp}&text=Hi, I faced a payment issue with Order ID: ${params.orderId || "N/A"}`;
    const fallbackUrl = `https://wa.me/${theme.constants.whatsapp}`;
    try {
      const supported = await Linking.canOpenURL(whatsappUrl);
      if (supported) {
        await Linking.openURL(whatsappUrl);
      } else {
        await Linking.openURL(fallbackUrl);
      }
    } catch (error) {
      logger.error("Error opening WhatsApp support:", error);
      Alert.alert("Support", "Please call us at " + theme.constants.mobile);
    }
  };

  const handleRetry = () => {
    const handleRetryPressFallback = () => {
      if (isBillPayment) {
        router.replace("/(app)/bill_payment");
      } else if (type === "booking" || type === "advance_booking") {
        router.replace("/(tabs)/home/BookingHistory");
      } else if (type === "scheme" && investmentId && investmentId !== "0" && investmentId !== "undefined") {
        router.replace({
          pathname: "/(tabs)/savings/SavingsDetail",
          params: { investmentId }
        });
      } else {
        router.replace("/(tabs)/home");
      }
    };

    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      try {
        // 1. Get payment session from global store
        const paymentSession = useGlobalStore.getState().getCurrentPaymentSession();

        // 2. Extract userDetails from session or route params
        let userDetails = paymentSession?.userDetails as any;
        if (!userDetails && params.userDetails) {
          try {
            userDetails = typeof params.userDetails === "string" ? JSON.parse(params.userDetails) : params.userDetails;
          } catch (e) {
            logger.error("Error parsing params.userDetails in handleRetry:", e);
          }
        }

        const retryAmount = String(paymentSession?.amount || params.amount || userDetails?.amount || 0);

        if (userDetails || params.schemeId || params.chitId || (investmentId && investmentId !== "0")) {
          logger.log("Retrying payment - preparing navigation to paymentNewOverView", {
            hasSession: !!paymentSession,
            hasUserDetails: !!userDetails,
            amount: retryAmount,
          });

          const userDetailsForNav = {
            ...(userDetails || {}),
            amount: retryAmount,
            orderId: undefined,
          };

          if (!userDetailsForNav.userId && userId) {
            userDetailsForNav.userId = userId;
          }
          if (!userDetailsForNav.investmentId && investmentId && investmentId !== "0" && investmentId !== "undefined") {
            userDetailsForNav.investmentId = investmentId;
          }

          const navigationParams: any = {
            pathname: "/(tabs)/home/paymentNewOverView",
            params: {
              amount: retryAmount,
              userDetails: JSON.stringify(userDetailsForNav),
              source: "payment_retry",
            },
          };

          const schemeId = userDetailsForNav.schemeId || params.schemeId;
          if (schemeId) navigationParams.params.schemeId = String(schemeId);

          const chitId = userDetailsForNav.chitId || params.chitId;
          if (chitId) navigationParams.params.chitId = String(chitId);

          const paymentFrequency = userDetailsForNav.paymentFrequency || params.paymentFrequency;
          if (paymentFrequency) navigationParams.params.paymentFrequency = String(paymentFrequency);

          const schemeType = userDetailsForNav.schemeType || params.schemeType;
          if (schemeType) navigationParams.params.schemeType = String(schemeType);

          const savinsTypes = userDetailsForNav.savinsTypes || params.savinsTypes;
          if (savinsTypes) navigationParams.params.savinsTypes = String(savinsTypes);

          const schemeName = userDetailsForNav.schemeName || params.schemeName;
          if (schemeName) navigationParams.params.schemeName = String(schemeName);

          const noOfIns = userDetailsForNav.noOfIns || params.noOfIns;
          if (noOfIns) navigationParams.params.noOfIns = String(noOfIns);

          const totalPaid = userDetailsForNav.totalPaid || params.totalPaid;
          if (totalPaid) navigationParams.params.totalPaid = String(totalPaid);

          const paidPaymentCount = userDetailsForNav.paidPaymentCount ?? params.paidPaymentCount;
          if (paidPaymentCount !== undefined && paidPaymentCount !== null) {
            navigationParams.params.paidPaymentCount = String(paidPaymentCount);
          }

          const maturityDate = userDetailsForNav.maturityDate || params.maturityDate;
          if (maturityDate) navigationParams.params.maturityDate = String(maturityDate);

          const joiningDate = userDetailsForNav.joiningDate || params.joiningDate;
          if (joiningDate) navigationParams.params.joiningDate = String(joiningDate);

          const goldWeight = userDetailsForNav.goldWeight || params.goldWeight;
          if (goldWeight) navigationParams.params.goldWeight = String(goldWeight);

          const accNo = userDetailsForNav.accNo || params.accNo;
          if (accNo) navigationParams.params.accNo = String(accNo);

          runAfterInteractions(() => {
            try {
              router.replace(navigationParams);
              logger.log("Navigated to paymentNewOverView for retry", {
                amount: navigationParams.params.amount,
                schemeId: navigationParams.params.schemeId,
                chitId: navigationParams.params.chitId,
              });
            } catch (navError) {
              logger.error("Error navigating to paymentNewOverView:", navError);
              handleRetryPressFallback();
            }
          });
        } else {
          logger.warn("Insufficient data for retry, using fallback navigation");
          handleRetryPressFallback();
        }
      } catch (error) {
        logger.error("Error in handleRetry:", error);
        handleRetryPressFallback();
      }
    });
  };
  const iconScale = iconAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <SafeAreaView style={styles.container} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Animated.View
          style={[
            styles.content,
            { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
          ]}
        >
        <View style={styles.iconContainer}>
          <Animated.View
            style={[styles.iconWrapper, { transform: [{ scale: pulseAnim }] }]}
          >
            <Animated.View
              style={[styles.iconInner, { transform: [{ scale: iconScale }] }]}
            >
              <Ionicons
                name="close-circle"
                size={rp(56)}
                color={theme.colors.error}
              />
            </Animated.View>
          </Animated.View>
        </View>

        <Text style={styles.title}>{t("paymentFailed")}</Text>
        <Text style={styles.message}>
          {Array.isArray(params.message) ? params.message[0] : (params.message || t("paymentFailedMessage"))}
        </Text>

        {/* UPI Notice Box */}
        <View style={styles.upiNoticeBox}>
          <Ionicons name="warning" size={18} color="#c53030" style={{ marginRight: 8 }} />
          <Text style={styles.upiNoticeText}>
            {t("npciUpiNotice")}
          </Text>
        </View>

        <View style={styles.detailsCard}>
          <Text style={styles.detailsTitle}>{t("paymentDetails")}</Text>

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="receipt-outline"
                size={rp(20)}
                color={theme.colors.error}
              />
            </View>
            <View style={styles.detailTextContainer}>
              <Text style={styles.detailLabel}>{t("transactionId")}</Text>
              <TouchableOpacity 
                style={styles.copyRow} 
                onPress={() => handleCopy(Array.isArray(params.txnId) ? params.txnId[0] : (params.txnId || ""), t("transactionId"))}
              >
                <Text style={styles.detailValue}>
                  {Array.isArray(params.txnId) ? params.txnId[0] : (params.txnId || "N/A")}
                </Text>
                <Ionicons name="copy-outline" size={16} color={theme.colors.error} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="document-text-outline"
                size={rp(20)}
                color={theme.colors.error}
              />
            </View>
            <View style={styles.detailTextContainer}>
              <Text style={styles.detailLabel}>{t("orderId")}</Text>
              <TouchableOpacity 
                style={styles.copyRow} 
                onPress={() => handleCopy(Array.isArray(params.orderId) ? params.orderId[0] : (params.orderId || ""), t("orderId"))}
              >
                <Text style={styles.detailValue}>
                  {Array.isArray(params.orderId) ? params.orderId[0] : (params.orderId || "N/A")}
                </Text>
                <Ionicons name="copy-outline" size={16} color={theme.colors.error} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="wallet-outline"
                size={rp(20)}
                color={theme.colors.error}
              />
            </View>
            <View style={styles.detailTextContainer}>
              <Text style={styles.detailLabel}>{t("amount")}</Text>
              <Text style={[styles.detailValue, styles.amountValue]}>
                {new Intl.NumberFormat("en-IN", {
                  style: "currency",
                  currency: "INR",
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                }).format(Number(Array.isArray(params.amount) ? params.amount[0] : params.amount) || 0)}
              </Text>
            </View>
          </View>
        </View>

        {/* Button Row: Try Again & Go to Home */}
        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={[styles.button, styles.buttonHalf, { backgroundColor: theme.colors.error }]}
            onPress={handleRetry}
            activeOpacity={0.9}
          >
            <Ionicons name="refresh" size={18} color="#fff" />
            <Text style={[styles.buttonText, { color: '#fff', marginLeft: 6 }]}>{(t("tryAgain") || "TRY AGAIN").toUpperCase()}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.buttonHalf, styles.buttonHome]}
            onPress={handleHomePress}
            activeOpacity={0.9}
          >
            <Ionicons name="home" size={18} color={theme.colors.textDark || "#000"} />
            <Text style={[styles.buttonText, styles.buttonTextHome, { marginLeft: 6 }]}>{(t("home") || "GO TO HOME").toUpperCase()}</Text>
          </TouchableOpacity>
        </View>

        {/* WhatsApp/Call Support Button */}
        <TouchableOpacity
          style={styles.supportButton}
          onPress={handleSupportPress}
          activeOpacity={0.8}
        >
          <Ionicons name="logo-whatsapp" size={20} color="#fff" />
          <Text style={styles.supportButtonText}>{t("contactSupport")}</Text>
        </TouchableOpacity>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function getStyles(theme: any) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8f9ff",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "flex-start",
    alignItems: "stretch",
  },
  content: {
    paddingHorizontal: rp(16),
    paddingTop: rp(12),
    paddingBottom: rp(20),
    alignItems: "stretch",
    width: "100%",
  },
  iconContainer: {
    marginBottom: rp(4),
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
    alignSelf: "center",
  },
  iconWrapper: {
    width: rp(60),
    height: rp(60),
    borderRadius: rp(30),
    backgroundColor: "#ffebee",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: rp(8),
  },
  iconInner: {
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: rf(18, { minSize: 16, maxSize: 22 }),
    fontWeight: "800",
    color: theme.colors.error,
    marginBottom: rp(4),
    textAlign: "center",
    fontFamily: "Inter_700Bold",
    alignSelf: "center",
  },
  message: {
    fontSize: rf(13, { minSize: 11, maxSize: 15 }),
    color: "#616161",
    textAlign: "center",
    marginBottom: rp(12),
    lineHeight: rp(18),
    maxWidth: "90%",
    fontFamily: "Inter_400Regular",
    alignSelf: "center",
  },
  detailsCard: {
    width: "100%",
    backgroundColor: theme.colors.white,
    borderRadius: rb(16),
    padding: rp(12),
    marginBottom: rp(12),
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 10,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.04)",
  },
  detailsTitle: {
    fontSize: rf(15, { minSize: 13, maxSize: 18 }),
    fontWeight: "700",
    color: "#2d3748",
    marginBottom: rp(10),
    fontFamily: "Inter_600SemiBold",
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: rp(6),
  },
  copyRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  detailIcon: {
    width: rp(28),
    height: rp(28),
    borderRadius: rb(8),
    backgroundColor: "#fde8e8",
    alignItems: "center",
    justifyContent: "center",
    marginRight: rp(10),
  },
  detailTextContainer: {
    flex: 1,
  },
  detailLabel: {
    fontSize: rf(11, { minSize: 9, maxSize: 13 }),
    color: "#718096",
    marginBottom: rp(2),
    fontFamily: "Inter_400Regular",
  },
  detailValue: {
    fontSize: rf(13, { minSize: 11, maxSize: 15 }),
    color: "#1a202c",
    fontWeight: "600",
    fontFamily: "Inter_600SemiBold",
  },
  amountValue: {
    color: theme.colors.error,
    fontWeight: "700",
    fontSize: rf(15, { minSize: 13, maxSize: 18 }),
  },
  divider: {
    height: 1,
    backgroundColor: "#edf2f7",
    marginVertical: rp(2),
  },
  buttonContainer: {
    width: "100%",
    alignItems: "center",
    marginBottom: rp(12),
  },
  buttonRow: {
    flexDirection: "row",
    width: "100%",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: rp(10),
    gap: rp(12),
  },
  button: {
    paddingVertical: rp(12),
    paddingHorizontal: rp(16),
    borderRadius: rb(12),
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    minHeight: rp(46),
    ...shadows.small,
  },
  buttonHalf: {
    flex: 1,
  },
  buttonRetry: {
    backgroundColor: theme.colors.error,
    elevation: 8,
    shadowColor: theme.colors.error,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  buttonHome: {
    backgroundColor: theme.colors.white,
    borderWidth: 1,
    borderColor: "#e5e5e5",
    elevation: 2,
  },
  buttonText: {
    color: "#ffffff",
    fontSize: rf(13, { minSize: 11, maxSize: 15 }),
    fontWeight: "700",
    fontFamily: "Inter_700Bold",
    marginLeft: rp(4),
  },
  buttonTextHome: {
    color: theme.colors.textDark,
  },
  upiNoticeBox: {
    backgroundColor: "#fff5f5",
    borderColor: "#feb2b2",
    borderWidth: 1,
    borderRadius: rb(12),
    padding: rp(10),
    flexDirection: "row",
    alignItems: "center",
    marginBottom: rp(10),
    width: "100%",
  },
  upiNoticeText: {
    color: "#c53030",
    fontSize: rf(12, { minSize: 10, maxSize: 14 }),
    flex: 1,
    lineHeight: rp(16),
  },
  supportButton: {
    width: "100%",
    minHeight: rp(46),
    borderRadius: rb(12),
    backgroundColor: "#25d366",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: rp(10),
    paddingHorizontal: rp(20),
    elevation: 4,
    shadowColor: "#25d366",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    gap: 8,
  },
  supportButtonText: {
    color: "#ffffff",
    fontSize: rf(14, { minSize: 12, maxSize: 16 }),
    fontWeight: "700",
    fontFamily: "Inter_700Bold",
  },
  countdownText: {
    fontSize: rf(12, { minSize: 10, maxSize: 14 }),
    color: "#718096",
    fontFamily: "Inter_400Regular",
    marginBottom: rp(12),
    textAlign: "center",
  },
}) }

var styles = getStyles(theme);;
