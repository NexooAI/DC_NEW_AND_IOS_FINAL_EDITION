import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { formatGoldWeight } from "@/utils/imageUtils";
import { resolveInstallmentInfo } from "@/utils/schemeInstallments";
import { useTranslation } from "@/hooks/useTranslation";
import { theme } from "@/constants/theme";
import api from "@/services/api";
import useGlobalStore, { useAppTheme, getAppConfig } from "@/store/global.store";
import { logger } from "@/utils/logger";
import CustomAlert from "@/components/Alert";
import { checkIsDepositScheme } from "@/utils/schemeUtils";

type Scheme = {
  rewards?: Array<{
    id: number;
    amount: number;
    gold_grams: string;
    date: string;
    investment_id: number;
  }>;
  chitId: string | number | (string | number)[];
  investmentId: string;
  id: string;
  schemeName: string | { en: string; ta: string };
  metalType: string | { en: string; ta: string };
  savingType: string | { en: string; ta: string };
  status?: string;
  totalPaid: number;
  monthsPaid: number;
  emiAmount: number;
  maturityDate: string;
  goldWeight: number;
  silverWeight?: number;
  metal?: string;
  accountHolder: string;
  accNo: string;
  schemeCode: string;
  noOfIns: string;
  transactions: any[];
  joiningDate: string;
  schemesData: any;
  chitData: any;
  paymentFrequency: string | { en: string; ta: string };
  dueDate?: string;
};

interface EnhancedSchemeCardProps {
  item: Scheme;
  translations: any;
  autoExpand?: boolean;
}

const EnhancedSchemeCard: React.FC<EnhancedSchemeCardProps> = ({
  item,
  translations,
  autoExpand = false,
}) => {
  const theme = useAppTheme();
  styles = getStyles(theme);
  const { t, locale } = useTranslation();
  const { user } = useGlobalStore();
  const [isExpanded, setIsExpanded] = useState(autoExpand);
  const animatedHeight = useRef(new Animated.Value(autoExpand ? 1 : 0)).current;
  const [isActive, setIsActive] = useState(autoExpand);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [alertConfig, setAlertConfig] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: "success" | "error" | "info" | "warning";
    buttons?: { text: string; onPress: () => void; style?: "default" | "cancel" | "destructive" }[];
  }>({
    visible: false,
    title: "",
    message: "",
    type: "info",
  });
  // Helper function to safely extract text from multilingual objects
  const getLocalizedText = (textObj: any): string => {
    if (textObj === null || textObj === undefined || textObj === "") {
      return "";
    }

    if (typeof textObj === "string") {
      return textObj.trim() || "";
    }

    if (typeof textObj === "number") {
      return isNaN(textObj) ? "" : String(textObj);
    }

    if (typeof textObj === "boolean") {
      return String(textObj);
    }

    if (typeof textObj === "object" && textObj !== null) {
      if (Array.isArray(textObj)) {
        const validItems = textObj.filter(
          (item) => item !== null && item !== undefined && item !== ""
        );
        return validItems.length > 0 ? validItems.join(", ") : "";
      }

      // Check if this object contains any translation keys
      const hasEn = textObj.hasOwnProperty("en") || textObj.hasOwnProperty("EN");
      const hasTa = textObj.hasOwnProperty("ta") || textObj.hasOwnProperty("TA");
      const hasTe = textObj.hasOwnProperty("te") || textObj.hasOwnProperty("TE");
      const hasHi = textObj.hasOwnProperty("hi") || textObj.hasOwnProperty("HI");
      const hasMal = textObj.hasOwnProperty("mal") || textObj.hasOwnProperty("MAL") || (textObj as any).hasOwnProperty("_ta") || (textObj as any).hasOwnProperty("_TA");

      if (hasEn || hasTa || hasTe || hasHi || hasMal) {
        const lang = (locale as string) || "en";
        const targetText = textObj[lang] || textObj[lang.toUpperCase()] || textObj[lang.toLowerCase()];
        const enText = textObj.en || textObj.EN || "";
        const taText = textObj.ta || textObj.TA || "";

        // Malayalam fallback logic if "mal" translation is missing
        if ((lang === "mal" || lang === "MAL") && !targetText) {
          const malTextLegacy = (textObj as any)._ta || (textObj as any)._TA || "";
          return malTextLegacy || taText || enText || Object.values(textObj)[0] || "";
        }

        return targetText || enText || taText || Object.values(textObj)[0] || "";
      }

      try {
        const stringified = JSON.stringify(textObj);
        return stringified === "{}" || stringified === "[]" ? "" : stringified;
      } catch {
        return "";
      }
    }

    try {
      return String(textObj);
    } catch {
      return "";
    }
  };

  const installmentInfo = useMemo(() => {
    const freqId = Number(item.schemesData?.paymentFrequencyId);
    const freqFromId = freqId === 1 ? "Daily" : freqId === 2 ? "Weekly" : "";
    const freqText =
      getLocalizedText(item.schemesData?.paymentFrequencyName) ||
      freqFromId ||
      getLocalizedText(item.paymentFrequency) ||
      getLocalizedText(item.schemeName) ||
      "";
    return resolveInstallmentInfo(freqText, item.noOfIns, item.monthsPaid, translations.monthsLabel);
  }, [item.paymentFrequency, item.schemesData?.paymentFrequencyName, item.schemesData?.paymentFrequencyId, item.schemeName, item.noOfIns, item.monthsPaid, translations.monthsLabel]);

  const progressPercentage = useMemo(() => {
    const total = installmentInfo.total || 1;
    return Math.min(100, Math.round((installmentInfo.paid / total) * 100));
  }, [installmentInfo]);

  const isHybrid = useMemo(() => {
    const frequency = (getLocalizedText(item.paymentFrequency) || "").toLowerCase();
    const name = (getLocalizedText(item.schemeName) || "").toLowerCase();
    const freqName = (getLocalizedText(item.schemesData?.paymentFrequencyName) || "").toLowerCase();
    return frequency.includes("hybrid") || name.includes("hybrid") || freqName.includes("hybrid");
  }, [item.paymentFrequency, item.schemeName, item.schemesData?.paymentFrequencyName]);

  const isFlexiOrHybrid = useMemo(() => {
    const frequency = (getLocalizedText(item.paymentFrequency) || "").toLowerCase();
    const name = (getLocalizedText(item.schemeName) || "").toLowerCase();
    const freqName = (getLocalizedText(item.schemesData?.paymentFrequencyName) || "").toLowerCase();
    return frequency.includes("flexi") || name.includes("flexi") || freqName.includes("flexi") ||
      frequency.includes("hybrid") || name.includes("hybrid") || freqName.includes("hybrid");
  }, [item.paymentFrequency, item.schemeName, item.schemesData?.paymentFrequencyName]);

  const isDepositScheme = useMemo(() => {
    return checkIsDepositScheme({
      schemeName: item.schemeName || item.schemesData?.schemeName,
      schemePlanTypeName: item.schemesData?.schemePlanTypeName,
      scheme_plan_type_id: item.schemesData?.scheme_plan_type_id,
      schemeType: item.schemesData?.schemeType,
      paymentFrequency: item.paymentFrequency,
      paymentFrequencyName: item.schemesData?.paymentFrequencyName,
    });
  }, [item.schemeName, item.schemesData, item.paymentFrequency]);

  const isDepositPaid = useMemo(() => {
    if (!isDepositScheme) return false;
    const paid = Number(item.totalPaid) || 0;
    const months = Number(item.monthsPaid) || 0;
    return paid > 0 || months >= 1;
  }, [isDepositScheme, item.totalPaid, item.monthsPaid]);

  const isMaturedOrClosed = useMemo(() => {
    const status = (item.status || "").toUpperCase();
    if (["MATURED", "COMPLETED", "CLOSED", "CLAIMED"].includes(status)) {
      return true;
    }
    if (item.maturityDate && item.maturityDate !== "N/A" && item.maturityDate !== "") {
      const mat = new Date(item.maturityDate);
      if (!isNaN(mat.getTime())) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const compareMat = new Date(mat);
        compareMat.setHours(23, 59, 59, 999);
        return today.getTime() > compareMat.getTime();
      }
    }
    return false;
  }, [item.status, item.maturityDate]);

  const canPayNow = useMemo(() => {
    // 1. Old gold schemes cannot be paid via Pay Now
    if (item.savingType === "old_gold") return false;

    // 2. Fixed Sub Deposit / Deposit scheme where deposit has already been paid once
    // Prevents attempting a 2nd payment which triggers a 500 error on the server
    if (isDepositScheme && isDepositPaid) return false;

    // 3. Schemes that are matured, completed, closed, or claimed
    if (isMaturedOrClosed) return false;

    // All active recurring schemes (Fixed, Flexi, Hybrid, etc.) can be paid!
    return true;
  }, [item.savingType, isDepositScheme, isDepositPaid, isMaturedOrClosed]);

  // Calculate total reward amount and gold grams from all rewards
  const totalRewardAmount = useMemo(() => {
    if (!item.rewards || !Array.isArray(item.rewards) || item.rewards.length === 0) {
      return 0;
    }

    const total = item.rewards.reduce((sum: number, reward: any, index: number) => {
      const amount = parseFloat(reward.amount || 0) || 0;
      return sum + amount;
    }, 0);

    return total;
  }, [item.rewards]);

  const totalRewardGoldGrams = useMemo(() => {
    if (!item.rewards || !Array.isArray(item.rewards) || item.rewards.length === 0) {
      return 0;
    }

    const total = item.rewards.reduce((sum: number, reward: any, index: number) => {
      const goldGrams = parseFloat(reward.gold_grams || 0) || 0;
      return sum + goldGrams;
    }, 0);

    return total;
  }, [item.rewards]);

  useEffect(() => {
    if (autoExpand) {
      console.log("Auto-expanding card:", item.id);
      setIsExpanded(true);
      setIsActive(true);
      Animated.spring(animatedHeight, {
        toValue: 1,
        useNativeDriver: false,
        friction: 8,
        tension: 40,
      }).start();
    }
  }, [autoExpand]);

  const toggleExpand = () => {
    setIsExpanded(!isExpanded);
    setIsActive(!isActive);
    Animated.spring(animatedHeight, {
      toValue: isExpanded ? 0 : 1,
      useNativeDriver: false,
      friction: 8,
      tension: 40,
    }).start();
  };

  const handleNavigation = (item: Scheme) => {
    if (!item) return;
    const isSilver =
      getLocalizedText(item.metalType).toLowerCase().includes("silver") ||
      (getLocalizedText(item.schemeName) || "").toLowerCase().includes("silver") ||
      (item as any).metal === "silver";

    const silverWt = (item as any).silverWeight !== undefined && Number((item as any).silverWeight) > 0
      ? String((item as any).silverWeight)
      : (isSilver && item.goldWeight > 0 ? String(item.goldWeight) : "0.00");

    router.push({
      pathname: "/(tabs)/savings/SavingsDetail",
      params: {
        schemeName: getLocalizedText(item.schemeName) || "",
        totalPaid: item.totalPaid?.toString() || "0",
        monthsPaid: item.monthsPaid?.toString() || "0",
        emiAmount: item.emiAmount?.toString() || "0",
        maturityDate: item.maturityDate || "",
        goldWeight: !isSilver ? (item.goldWeight?.toString() || "0.00") : "0.00",
        silverWeight: silverWt,
        metalType: isSilver ? "silver" : (getLocalizedText(item.metalType).toLowerCase() || "gold"),
        metal: isSilver ? "silver" : (getLocalizedText(item.metalType).toLowerCase() || "gold"),
        isSilver: String(isSilver),
        savingType: String(item.savingType || ""),
        accountHolder: item.accountHolder || "N/A",
        accNo: item.accNo || "N/A",
        schemeCode: item.schemeCode || "",
        id: item.id || "",
        noOfIns: item.noOfIns || 0,
        chitId: item?.chitData?.chitId || "",
        schemesData: JSON.stringify(item.schemesData || {}),
        transactions: JSON.stringify(item.transactions || []),
        paymentFrequency: getLocalizedText(item.paymentFrequency),
        rewards: JSON.stringify(item?.rewards || []),
        dueDate: item.dueDate || "",
      },
    });
  };

  const handlePayNow = async () => {
    if (!item || isLoading || !user) return;

    if (!canPayNow) {
      if (isDepositScheme && isDepositPaid) {
        setAlertConfig({
          visible: true,
          title: translations?.oneTimeDeposit || t("oneTimeDeposit") || "One-Time Deposit",
          message: "Single-time deposit has already been paid for this scheme.",
          type: "info",
        });
        return;
      }
      return;
    }

    setIsLoading(true);

    // Clear any existing timeout
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    try {
      // Check if this investment has pending missed payments before moving to payment overview
      try {
        const missedRes = await api.get(`missed-payments/${item.id}`, { skipLoading: true } as any);
        const missedData = missedRes?.data?.data;
        if (
          missedRes?.data?.success &&
          missedData?.eligible &&
          (Number(missedData.missedCount || 0) > 0 || Number(missedData.payableCount || 0) > 0)
        ) {
          const freq = String(missedData.frequency || "period").toLowerCase();
          const unitLabel =
            freq === "daily" ? "day(s)" : freq === "weekly" ? "week(s)" : "month(s)";
          const payableAmountText = Number(missedData.totalPayableAmount || 0).toLocaleString("en-IN");
          const lockedText =
            Number(missedData.lockedCount || 0) > 0
              ? ` (${missedData.lockedCount} older locked)`
              : "";

          setIsLoading(false);
          setAlertConfig({
            visible: true,
            title: "Pending Missed Payments",
            message: `You have ${missedData.missedCount} missed ${unitLabel} (${missedData.payableCount} payable • ₹${payableAmountText})${lockedText}. Please view details to pay your pending dues.`,
            type: "warning",
            buttons: [
              {
                text: "Cancel",
                style: "cancel",
                onPress: () => setAlertConfig((prev) => ({ ...prev, visible: false })),
              },
              {
                text: "View",
                style: "default",
                onPress: () => {
                  setAlertConfig((prev) => ({ ...prev, visible: false }));
                  handleNavigation(item);
                },
              },
            ],
          });
          return;
        }
      } catch (missedErr) {
        // Soft fail so normal Pay Now continues unaffected if missed-payments check fails
      }

      // Call API to check payment and get investment details
      const payload = {
        userId: user.id,
        investmentId: item.id,
        isAdvance: Number(item.monthsPaid || (item as any).lastInstallment || 0) > 0,
      };

      const response = await api.post("investments/check-payment", payload);
      logger.log("Payment check response:", response.data);

      if (response?.data?.success === false) {
        // Handle error - show alert
        logger.error("Payment check failed:", response?.data?.message);
        setAlertConfig({
          visible: true,
          title: "Payment Status",
          message: response?.data?.message || "Payment already made for this month or an error occurred.",
          type: "warning",
        });
        setIsLoading(false);
        return;
      }

      // Safely parse schemes data
      let parseSchemes;
      try {
        parseSchemes = item.schemesData ? { ...item.schemesData } : {};
      } catch (parseError) {
        logger.error("Error parsing schemes data:", parseError);
        parseSchemes = {
          schemeTypeName: "Fixed",
          paymentFrequencyName: getLocalizedText(
            item.schemesData?.paymentFrequencyName
          ) || "Monthly",
        };
      }

      if (parseSchemes) {
        const isSchemeHybridType = parseSchemes.SCHEMETYPE === "Hybrid" ||
          String(parseSchemes.SCHEMETYPE || "").toLowerCase() === "hybrid" ||
          parseSchemes.schemeType === "Hybrid" ||
          String(parseSchemes.schemeType || "").toLowerCase() === "hybrid";

        const isFixedNull = parseSchemes.FIXED === null ||
          parseSchemes.FIXED === undefined ||
          parseSchemes.FIXED === "" ||
          parseSchemes.fixed === null ||
          parseSchemes.fixed === undefined ||
          parseSchemes.fixed === "";

        if (isSchemeHybridType && isFixedNull) {
          parseSchemes.schemeTypeName = "Flexi";
        }
      }

      // Get payment history length for paidPaymentCount
      const paymentHistoryLength = Array.isArray(item.transactions)
        ? item.transactions.length
        : 0;

      // Extract hybridStatus if present
      const hybridStatus = response?.data?.data?.hybridStatus || null;

      // Navigate directly to paymentNewOverView
      router.push({
        pathname: "/(app)/(tabs)/home/paymentNewOverView",
        params: {
          amount: item.emiAmount?.toString() || "0",
          schemeName: getLocalizedText(item.schemeName) || "",
          schemeId: response?.data?.data?.schemeId || item.schemeCode || "",
          chitId: response?.data?.data?.chitId || item?.chitData?.chitId || "",
          paymentFrequency:
            parseSchemes.paymentFrequencyName ||
            getLocalizedText(item.schemesData?.paymentFrequencyName) ||
            "Monthly",
          schemeType: parseSchemes.schemeTypeName || "Fixed",
          source: "savings_index",
          savinsTypes: parseSchemes.schemeType || "amount",
          metalType: getLocalizedText(item.metalType).toLowerCase(),
          metal: getLocalizedText(item.metalType).toLowerCase(),
          isSilver: String(getLocalizedText(item.metalType).toLowerCase() === "silver"),
          hybridStatus: hybridStatus ? JSON.stringify(hybridStatus) : "",
          userDetails: JSON.stringify({
            amount: item.emiAmount?.toString() || "0",
            accountname: item.accountHolder || "N/A",
            accNo: item.accNo || "N/A",
            associated_branch: 1, // Default branch, adjust if needed
            investmentId: response?.data?.data?.investmentId || item.id || "",
            schemeId: response?.data?.data?.schemeId || item.schemeCode || "",
            schemeType: parseSchemes.schemeTypeName || "Fixed",
            schemeName: getLocalizedText(item.schemeName) || "",
            metalType: getLocalizedText(item.metalType).toLowerCase(),
            metal: getLocalizedText(item.metalType).toLowerCase(),
            isSilver: getLocalizedText(item.metalType).toLowerCase() === "silver",
            paymentFrequency:
              parseSchemes.paymentFrequencyName ||
              getLocalizedText(item.schemesData?.paymentFrequencyName) ||
              "Monthly",
            chitId: response?.data?.data?.chitId || item?.chitData?.chitId || "",
          }),
          paidPaymentCount: String(paymentHistoryLength + 1 || 0),
          joiningDate: item.joiningDate || (item as any)?.created_at || (item as any)?.joiningdate || "",
          interestSlabs: JSON.stringify(
            (item as any)?.interest_slabs ||
            item.schemesData?.interest_slabs ||
            parseSchemes?.interest_slabs ||
            []
          ),
        },
      });

      // Reset loading state after navigation
      setTimeout(() => {
        setIsLoading(false);
      }, 1000);
    } catch (error: any) {
      logger.error("Error in handlePayNow:", error);
      setIsLoading(false);
      const errorMsg = error?.response?.data?.message || "Unable to proceed with payment at this moment. Please view scheme details or try again later.";
      setAlertConfig({
        visible: true,
        title: "Payment Status",
        message: errorMsg,
        type: "warning",
      });
    }
  };

  // Reset loading state when item changes (e.g., when list refreshes)
  useEffect(() => {
    setIsLoading(false);
  }, [item.id]);

  const missedCount = Number((item as any).missedCount ?? (item as any).missedSummary?.missedCount ?? 0);
  const payableMissedCount = Number((item as any).payableMissedCount ?? (item as any).missedSummary?.payableCount ?? 0);
  const lockedMissedCount = Number((item as any).lockedMissedCount ?? (item as any).missedSummary?.lockedCount ?? 0);
  const blinkAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (missedCount <= 0) {
      blinkAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blinkAnim, { toValue: 0.35, duration: 650, useNativeDriver: true }),
        Animated.timing(blinkAnim, { toValue: 1, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [missedCount, blinkAnim]);

  // Safety mechanism: Reset loading if it's been true for too long (e.g., navigation failed or user returned)
  useEffect(() => {
    if (isLoading) {
      const safetyTimeout = setTimeout(() => {
        setIsLoading(false);
      }, 3000); // Reset after 3 seconds as a safety measure

      return () => clearTimeout(safetyTimeout);
    }
  }, [isLoading]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const getLeftAccentColor = () => {
    if (getLocalizedText(item.metalType).toLowerCase() === "silver") {
      return "#94A3B8"; // Silver slate
    }
    if (item.savingType === "old_gold") {
      return "#D97706"; // Warm dark gold
    }
    if (isHybrid) {
      return "#8B5CF6"; // Violet
    }
    if (isFlexiOrHybrid) {
      return "#06B6D4"; // Cyan
    }
    return "#EAB308"; // Gold
  };

  return (
    <View
      style={[
        styles.cardWrapper, 
        isActive && styles.cardWrapperActive,
        {
          borderLeftWidth: 6,
          borderLeftColor: getLeftAccentColor(),
          borderWidth: isExpanded ? 1.5 : 1,
          borderColor: isExpanded ? (theme.colors.gold || "#D97706") : "rgba(0, 0, 0, 0.08)",
        }
      ]}
    >
      <View
        style={styles.cardBackgroundImage}
      >
        <TouchableOpacity activeOpacity={0.9} onPress={toggleExpand}>
          <View
            style={[
              styles.cardHeader,
              {
                backgroundColor: isFlexiOrHybrid ? "#0F4C5C" : (theme.colors.primary || "#850111"),
                borderTopLeftRadius: 16,
                borderTopRightRadius: 16,
                borderBottomWidth: 1.5,
                borderBottomColor: "#D4AF37",
                marginBottom: 12,
              },
            ]}
          >
            <View style={styles.schemeInfo}>
              <View style={styles.schemeTitleContainer}>
                <Text style={[styles.schemeTitle, { color: "#FFFFFF" }]}>
                  {(getLocalizedText(item.schemeName) || "").toUpperCase()}
                </Text>
                <View style={styles.schemeSubtitleContainer}>
                  <View
                    style={[
                      styles.metalTypeBadge,
                      { backgroundColor: theme.colors.secondary },
                    ]}
                  >
                    <Text style={styles.metalTypeText}>
                      {getLocalizedText(item.metalType).charAt(0).toUpperCase() +
                        getLocalizedText(item.metalType).slice(1)}
                    </Text>
                  </View>
                  {item.savingType === "old_gold" ? (
                    <View
                      style={[
                        styles.savingTypeBadge,
                        { backgroundColor: theme.colors.bgGoldHeavy },
                      ]}
                    >
                      <Text style={styles.savingTypeText}>Old Gold</Text>
                    </View>
                  ) : (
                    <>
                      <View
                        style={[
                          styles.savingTypeBadge,
                          { backgroundColor: theme.colors.backgroundSecondary },
                        ]}
                      >
                        <Text style={styles.savingTypeText}>
                          {isDepositScheme
                            ? (translations?.oneTimeDeposit || t("oneTimeDeposit") || "One-Time Deposit")
                            : isHybrid
                              ? "Hybrid"
                              : isFlexiOrHybrid
                                ? translations.flexi
                                : translations.fixed}
                        </Text>
                      </View>
                      {!isFlexiOrHybrid && !isDepositScheme && item.schemesData?.paymentFrequencyName && (
                        <View
                          style={[
                            styles.savingTypeBadge,
                            { backgroundColor: theme.colors.bgGoldHeavy },
                          ]}
                        >
                          <Text style={styles.savingTypeText}>
                            {getLocalizedText(item.schemesData.paymentFrequencyName)}
                          </Text>
                        </View>
                      )}
                    </>
                  )}
                  <View
                    style={[
                      styles.savingTypeBadge,
                      { backgroundColor: theme.colors.bgErrorMedium },
                    ]}
                  >
                    <Text style={styles.savingTypeText}>
                      {item.savingType === "old_gold" ? "Weight" : (String(item.schemesData?.schemeType || (item as any).schemeType || item.savingType || "").toLowerCase() === "weight" ? "Weight" : "Amount")}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.headerRight}>
              {missedCount > 0 && (
                <Animated.View style={[styles.missedCornerPill, { opacity: blinkAnim }]}>
                  <Ionicons name="warning" size={11} color="#FFFFFF" />
                  <Text style={styles.missedCornerPillText}>
                    {missedCount} Missed
                  </Text>
                </Animated.View>
              )}
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor:
                      item.status === "ACTIVE"
                        ? "#DCFCE7"
                        : "#FEE2E2",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: item.status === "ACTIVE" ? "#166534" : "#991B1B",
                    },
                  ]}
                >
                  {item.status || "INACTIVE"}
                </Text>
              </View>
              <View style={styles.expandIcon}>
                <Ionicons
                  name={isExpanded ? "chevron-up" : "chevron-down"}
                  size={20}
                  color="#FFFFFF"
                />
              </View>
            </View>
          </View>

          <View style={styles.paymentInfoRow}>
            <View style={styles.paymentInfoItem}>
              <View style={styles.paymentInfoIconContainer}>
                <Ionicons name="person-outline" size={16} color={theme.colors.textDark} />
              </View>
              <View style={styles.paymentInfoContent}>
                <Text style={styles.paymentInfoLabel}>
                  A/C Name / No
                </Text>
                <Text style={styles.paymentInfoValue}>
                  {item.accountHolder?.toUpperCase()} / {item.accNo}
                </Text>
              </View>
            </View>
          </View>
          {/* Payment Info Row - Always Visible */}
          <View style={styles.paymentInfoRow}>
            <View style={styles.paymentInfoItem}>
              <View style={styles.paymentInfoIconContainer}>
                <Ionicons name="calendar-outline" size={16} color={theme.colors.textDark} />
              </View>
              <View style={styles.paymentInfoContent}>
                <Text style={styles.paymentInfoLabel}>
                  {(translations as any).nextDueDate || "Next Due Date"}
                </Text>
                <Text style={styles.paymentInfoValue}>
                  {(() => {
                    if (isFlexiOrHybrid) {
                      return (translations as any).payAnytime || "Pay Anytime";
                    }
                    if (!item.dueDate) {
                      return isDepositScheme ? "One-time" : "N/A";
                    }
                    const parsed = new Date(item.dueDate);
                    if (!isNaN(parsed.getTime())) {
                      return parsed.toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      });
                    }
                    return String(item.dueDate);
                  })()}
                </Text>
              </View>
            </View>
            <View style={styles.paymentInfoDivider} />
            <View style={styles.paymentInfoItem}>
              {item.savingType === "old_gold" || String(item.schemesData?.schemeType || (item as any).schemeType || item.savingType || "").toLowerCase() === "weight" ? (
                <>
                  <View style={styles.paymentInfoIconContainer}>
                    <Ionicons name="scale-outline" size={16} color={theme.colors.textDark} />
                  </View>
                  <View style={styles.paymentInfoContent}>
                    <Text style={styles.paymentInfoLabel}>
                      {translations.totalWeight}
                    </Text>
                    <Text style={styles.paymentInfoValue}>
                      {formatGoldWeight((item as any).silverWeight && Number((item as any).silverWeight) > 0 ? (item as any).silverWeight : item.goldWeight)}
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.paymentInfoIconContainer}>
                    <Ionicons name="cash-outline" size={16} color={theme.colors.textDark} />
                  </View>
                  <View style={styles.paymentInfoContent}>
                    <Text style={styles.paymentInfoLabel}>
                      Total Invested
                    </Text>
                    <Text style={[styles.paymentInfoValue, { color: theme.colors.gold || "#D97706", fontWeight: "bold" }]}>
                      ₹{item.totalPaid?.toLocaleString('en-IN') || "0"}
                    </Text>
                  </View>
                </>
              )}
            </View>
          </View>

        </TouchableOpacity>

        <Animated.View
          style={[
            styles.cardContent,
            {
              maxHeight: animatedHeight.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 500],
              }),
            },
          ]}
        >
          {/* Total Investment Highlighted at the Top */}
          {item.savingType !== "old_gold" && (
            <View style={{
              backgroundColor: "rgba(212, 175, 55, 0.12)",
              borderColor: "rgba(212, 175, 55, 0.3)",
              borderWidth: 1,
              borderRadius: 12,
              paddingVertical: 12,
              paddingHorizontal: 16,
              marginHorizontal: 16,
              marginBottom: 16,
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between"
            }}>
              <View>
                <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.textDark || "#666", textTransform: "uppercase" }}>
                  Total Invested
                </Text>
                <Text style={{ fontSize: 18, fontWeight: "800", color: theme.colors.textDark || "#111", marginTop: 2 }}>
                  ₹{(item.totalPaid + totalRewardAmount).toLocaleString()}
                </Text>
              </View>
              <View style={{ backgroundColor: theme.colors.secondary || "#FFD700", borderRadius: 8, padding: 6 }}>
                <Ionicons name="wallet-outline" size={20} color="#fff" />
              </View>
            </View>
          )}

          {/* Enhanced Info Grid with More Relevant Data */}
          <View style={styles.enhancedInfoGrid}>
            <View style={styles.enhancedInfoRow}>
              {item.savingType === "old_gold" ? (
                <>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="scale-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>Gross Weight</Text>
                    <Text style={styles.enhancedInfoValue}>
                      {((item as any).grossWeight || 0).toFixed(3)} g
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="ribbon-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>Purity Carat</Text>
                    <Text style={styles.enhancedInfoValue}>
                      {((item as any).purityCarat || 22)}K
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="time-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>Maturity Date</Text>
                    <Text style={styles.enhancedInfoValue}>
                      {item.maturityDate}
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="calendar-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>
                      Start Date
                    </Text>
                    <Text style={styles.enhancedInfoValue}>
                      {item.joiningDate || "N/A"}
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="checkmark-done-circle-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>
                      Maturity Date
                    </Text>
                    <Text style={styles.enhancedInfoValue}>
                      {item?.maturityDate || "N/A"}
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="cash-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>
                      Monthly EMI
                    </Text>
                    <Text style={styles.enhancedInfoValue}>₹{item.emiAmount}</Text>
                  </View>
                </>
              )}
            </View>

            {/* Additional Row for More Details */}
            <View style={styles.enhancedInfoRow}>
              {/* Reward Fields - Highlighted */}
              {totalRewardAmount > 0 && (
                <View style={styles.rewardInfoItem}>
                  <View style={styles.rewardIconContainer}>
                    <Ionicons name="trophy" size={22} color="#FFD700" />
                  </View>
                  <Text style={styles.rewardInfoLabel}>
                    {translations.rewardAmountLabel}
                  </Text>
                  <Text style={styles.rewardInfoValue}>
                    ₹{totalRewardAmount.toLocaleString()}
                  </Text>
                </View>
              )}
              {totalRewardGoldGrams > 0 && (
                <View style={styles.rewardInfoItem}>
                  <View style={styles.rewardIconContainer}>
                    <Ionicons name="trophy" size={22} color="#FFD700" />
                  </View>
                  <Text style={styles.rewardInfoLabel}>
                    {translations.rewardGoldLabel}
                  </Text>
                  <Text style={styles.rewardInfoValue}>
                    {formatGoldWeight(totalRewardGoldGrams)}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Installment Progress Section - Hide for paymentFrequencyId == 4, hybrid, or deposit */}
          {item.schemesData?.paymentFrequencyId !== 4 && !isHybrid && !isDepositScheme && (
            <View style={styles.progressContainer}>
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>
                  {translations.installmentProgress}
                </Text>
                <View style={styles.progressStats}>
                  <Text style={styles.progressMonths}>
                    {isFlexiOrHybrid
                      ? `${installmentInfo.paid} ${translations.paid}`
                      : `${installmentInfo.paid}/${installmentInfo.total} ${installmentInfo.unitLabel}`}
                  </Text>
                </View>
              </View>
              {/* ProgressBar hidden per user request */}
              {false && !isFlexiOrHybrid && (
                <View style={styles.progressBar}>
                  <Animated.View
                    style={[
                      styles.progressFill,
                      {
                        width: animatedHeight.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0%", `${progressPercentage}%`],
                        }),
                      },
                    ]}
                  />
                </View>
              )}
              <View style={styles.monthsInfo}>
                <View style={styles.monthItem}>
                  <View
                    style={[styles.monthDot, { backgroundColor: "#850111" }]}
                  />
                  <Text style={styles.monthLabel}>{translations.paid}</Text>
                  <Text style={styles.monthValue}>{item.monthsPaid}</Text>
                </View>
                {!isFlexiOrHybrid && (
                  <>
                    <View style={styles.monthItem}>
                      <View
                        style={[styles.monthDot, { backgroundColor: "#DAA520" }]}
                      />
                      <Text style={styles.monthLabel}>{translations.pending}</Text>
                      <Text style={styles.monthValue}>
                        {installmentInfo.pending}
                      </Text>
                    </View>
                    <View style={styles.monthItem}>
                      <View
                        style={[styles.monthDot, { backgroundColor: "#850111" }]}
                      />
                      <Text style={styles.monthLabel}>{translations.total}</Text>
                      <Text style={styles.monthValue}>{installmentInfo.total}</Text>
                    </View>
                  </>
                )}
              </View>
            </View>
          )}
        </Animated.View>

        <View
          style={[
            styles.actionButtonsContainer,
            {
              backgroundColor: isFlexiOrHybrid ? "#0F4C5C" : (theme.colors.primary || "#850111"),
              borderBottomLeftRadius: 16,
              borderBottomRightRadius: 16,
              borderTopWidth: 1.5,
              borderTopColor: "#D4AF37",
              paddingTop: 12,
              paddingBottom: 14,
            },
          ]}
        >
          <TouchableOpacity
            style={!canPayNow ? [styles.detailsButton, { width: "100%" }] : styles.detailsButton}
            onPress={() => {
              if (item.savingType === "old_gold") {
                router.push("/(app)/old_gold");
              } else {
                handleNavigation(item);
              }
            }}
          >
            <LinearGradient
              colors={theme.colors.gradientPrimary || ["#0b162c", "#16315c", "#d4af37"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.detailsButtonGradient}
            >
              <Text style={styles.detailsButtonText}>
                {translations.viewDetails}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={20}
                color={theme.colors.white}
              />
            </LinearGradient>
          </TouchableOpacity>
          {canPayNow && (
            <TouchableOpacity
              style={[
                styles.payNowButtonLarge,
                isLoading && styles.disabledButton,
              ]}
              onPress={handlePayNow}
              disabled={isLoading}
            >
              <LinearGradient
                colors={
                  isLoading
                    ? ["#6B6B6B", "#4A4A4A", "#2E2E2E"] // Disabled / Loading
                    : (theme.colors.gradientPrimary || ["#0b162c", "#16315c", "#d4af37"]) // Use theme primary gradient
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.payNowButtonGradient}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Text style={styles.payNowButtonTextLarge}>
                      {translations.payNow}
                    </Text>
                    <Ionicons name="card-outline" size={20} color="#fff" />
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <CustomAlert
        visible={alertConfig.visible}
        title={alertConfig.title}
        message={alertConfig.message}
        type={alertConfig.type}
        onClose={() => setAlertConfig((prev) => ({ ...prev, visible: false }))}
        buttons={
          alertConfig.buttons || [
            {
              text: "OK",
              onPress: () => setAlertConfig((prev) => ({ ...prev, visible: false })),
              style: "default",
            },
          ]
        }
      />
    </View>
  );
};

function getStyles(theme: any) { return StyleSheet.create({
  cardWrapper: {
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 16,
    overflow: "hidden",
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  cardWrapperActive: {
    elevation: 8,
    shadowOpacity: 0.35,
  },
  cardBackgroundImage: {
    width: "100%",
    minHeight: 200,
    borderRadius: 16,
    backgroundColor: theme.colors.white,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: 16,
    paddingBottom: 12,
  },
  schemeInfo: {
    flex: 1,
    marginRight: 12,
  },
  schemeTitleContainer: {
    marginBottom: 8,
  },
  schemeTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: theme.colors.textDark,
    marginBottom: 8,
  },
  schemeSubtitleContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metalTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  metalTypeText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#000",
  },
  savingTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  savingTypeText: {
    fontSize: 12,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  headerRight: {
    alignItems: "flex-end",
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "600",
  },
  expandIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  accountInfo: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  accountLabelsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  accountLabelItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  accountIconContainer: {
    width: 16,
    height: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  accountLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
  },
  accountValuesRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  accountValue: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  paymentInfoRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingBottom: 16,
    alignItems: "center",
  },
  paymentInfoItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  paymentInfoIconContainer: {
    width: 20,
    height: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  paymentInfoContent: {
    flex: 1,
  },
  paymentInfoLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 2,
  },
  paymentInfoValue: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  paymentInfoDivider: {
    width: 1,
    height: 30,
    backgroundColor: theme.colors.border,
    marginHorizontal: 12,
  },
  actionButtonsContainer: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 12,
  },
  detailsButton: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    overflow: "hidden",
  },
  detailsButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 8,
  },
  detailsButtonText: {
    color: theme.colors.white,
    fontSize: 14,
    fontWeight: "600",
  },
  payNowButtonLarge: {
    flex: 1,
    borderRadius: 8,
    overflow: "hidden",
  },
  payNowButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 8,
  },
  payNowButtonTextLarge: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "600",
  },
  disabledButton: {
    opacity: 0.7,
  },
  cardContent: {
    overflow: "hidden",
  },
  enhancedInfoGrid: {
    padding: 16,
    gap: 16,
  },
  enhancedInfoRow: {
    flexDirection: "row",
    gap: 12,
  },
  enhancedInfoItem: {
    flex: 1,
    alignItems: "center",
  },
  enhancedInfoIconContainer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  enhancedInfoLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    textAlign: "center",
    marginBottom: 4,
  },
  enhancedInfoValue: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textDark,
    textAlign: "center",
  },
  rewardInfoItem: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "rgba(255, 215, 0, 0.15)",
    borderRadius: 12,
    padding: 12,
    borderWidth: 2,
    borderColor: "rgba(255, 215, 0, 0.4)",
    marginHorizontal: 4,
  },
  rewardIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255, 215, 0, 0.25)",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
    borderWidth: 2,
    borderColor: "rgba(255, 215, 0, 0.5)",
  },
  rewardInfoLabel: {
    fontSize: 12,
    color: theme.colors.secondary,
    textAlign: "center",
    marginBottom: 4,
    fontWeight: "600",
  },
  rewardInfoValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#FF6B00",
    textAlign: "center",
    textShadowColor: "rgba(255, 215, 0, 0.3)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  smartTimelineContainer: {
    padding: 16,
    backgroundColor: theme.colors.backgroundSecondary,
    marginHorizontal: 16,
    borderRadius: 12,
    marginBottom: 16,
  },
  timelineHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  timelineTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#000",
  },
  timelineContent: {
    gap: 8,
  },
  timelineItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#DAA520",
  },
  timelineInfo: {
    flex: 1,
  },
  timelineLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginBottom: 2,
  },
  timelineValue: {
    fontSize: 14,
    fontWeight: "600",
    color: "#000",
  },
  timelineConnector: {
    width: 2,
    height: 20,
    backgroundColor: "rgba(0, 0, 0, 0.2)",
    marginLeft: 5,
  },
  progressContainer: {
    padding: 16,
    backgroundColor: "rgba(133, 1, 17, 0.04)",
    marginHorizontal: 16,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "rgba(133, 1, 17, 0.08)",
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  progressLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  progressStats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  progressMonths: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  progressBar: {
    height: 8,
    backgroundColor: theme.colors.border,
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 12,
  },
  progressFill: {
    height: "100%",
    backgroundColor: theme.colors.primary,
    borderRadius: 4,
  },
  monthsInfo: {
    flexDirection: "row",
    justifyContent: "space-around",
  },
  monthItem: {
    alignItems: "center",
    gap: 4,
  },
  monthDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  monthLabel: {
    fontSize: 12,
    color: theme.colors.textSecondary,
  },
  monthValue: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.secondary,
  },
  missedAlertBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#DC2626",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 8,
    marginBottom: 8,
  },
  missedAlertLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  missedAlertText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  missedAlertSubtext: {
    color: "#FEE2E2",
    fontSize: 11,
    fontWeight: "700",
  },
  missedCornerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#DC2626",
    borderRadius: 99,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  missedCornerPillText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
}) }

var styles = getStyles(theme);;

export default EnhancedSchemeCard;
