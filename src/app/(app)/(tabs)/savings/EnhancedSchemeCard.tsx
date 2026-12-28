import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { formatGoldWeight } from "@/utils/imageUtils";
import { resolveConfiguredScheduleTotal, resolveInstallmentInfo } from "@/utils/schemeInstallments";
import { useTranslation } from "@/hooks/useTranslation";
import { theme } from "@/constants/theme";
import api from "@/services/api";
import useGlobalStore, { useAppTheme, getAppConfig } from "@/store/global.store";
import { logger } from "@/utils/logger";
import CustomAlert from "@/components/Alert";
import { checkIsDepositScheme } from "@/utils/schemeUtils";
import { isSchemeMatured } from "@/utils/maturity";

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
  maturityDateRaw?: string;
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
  flexiMonthlyPayments?: Array<{
    month: string;
    totalAmount: number;
    paymentCount: number;
  }>;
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
    // `payment_duration` is a frequency interval (normally 1), not the
    // configured number of payments. The API now sends the actual chit total
    // explicitly, e.g. 330 days / 48 weeks / 11 months.
    const apiScheduleTotal = Number(
      item.schemesData?.schedule_total_slots ??
      (item as any).schedule?.totalSlots ??
      item.noOfIns ??
      0
    );
    const scheduleTotal = resolveConfiguredScheduleTotal({
      rawFrequency: freqText,
      apiTotal: apiScheduleTotal,
      tenureMonths: item.schemesData?.duration_months,
      cyclesPerMonth: item.schemesData?.frequency_duration,
      intervalCount: item.schemesData?.interval_count,
    });
    return resolveInstallmentInfo(freqText, scheduleTotal, item.monthsPaid, translations.monthsLabel);
  }, [item.paymentFrequency, item.schemesData?.paymentFrequencyName, item.schemesData?.paymentFrequencyId, item.schemesData?.schedule_total_slots, item.schemesData?.duration_months, item.schemesData?.frequency_duration, item.schemesData?.interval_count, (item as any).schedule?.totalSlots, item.schemeName, item.noOfIns, item.monthsPaid, translations.monthsLabel]);

  const progressPercentage = useMemo(() => {
    const total = installmentInfo.total || 1;
    return Math.min(100, Math.round((installmentInfo.paid / total) * 100));
  }, [installmentInfo]);

  const isHybrid = useMemo(() => {
    if (Number(item.schemesData?.scheme_plan_type_id) === 3) return true;
    const frequency = (getLocalizedText(item.paymentFrequency) || "").toLowerCase();
    const name = (getLocalizedText(item.schemeName) || "").toLowerCase();
    const freqName = (getLocalizedText(item.schemesData?.paymentFrequencyName) || "").toLowerCase();
    return frequency.includes("hybrid") || name.includes("hybrid") || freqName.includes("hybrid");
  }, [item.paymentFrequency, item.schemeName, item.schemesData?.paymentFrequencyName, item.schemesData?.scheme_plan_type_id]);

  const isFlexiOrHybrid = useMemo(() => {
    const planTypeId = Number(item.schemesData?.scheme_plan_type_id);
    if (planTypeId === 2 || planTypeId === 3) return true;
    const frequency = (getLocalizedText(item.paymentFrequency) || "").toLowerCase();
    const name = (getLocalizedText(item.schemeName) || "").toLowerCase();
    const freqName = (getLocalizedText(item.schemesData?.paymentFrequencyName) || "").toLowerCase();
    return frequency.includes("flexi") || name.includes("flexi") || freqName.includes("flexi") ||
      frequency.includes("hybrid") || name.includes("hybrid") || freqName.includes("hybrid");
  }, [item.paymentFrequency, item.schemeName, item.schemesData?.paymentFrequencyName, item.schemesData?.scheme_plan_type_id]);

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
    return isSchemeMatured(item.status, item.maturityDateRaw || item.maturityDate);
  }, [item.status, item.maturityDate, item.maturityDateRaw]);

  const displayStatus = useMemo(() => {
    const status = String(item.status || "").toUpperCase();
    if (["DEACTIVE", "DEACTIVATED", "DROPPED", "CANCELLED"].includes(status)) return "DEACTIVATED";
    if (status === "SETTLEMENT-PENDING") return "PURCHASE PENDING";
    if (["CLOSED", "COMPLETED", "CLAIMED"].includes(status)) return "PURCHASED";
    return isMaturedOrClosed ? "MATURED" : (status || "INACTIVE");
  }, [item.status, isMaturedOrClosed]);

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
        maturityDate: item.maturityDateRaw || item.maturityDate || "",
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
        paymentDuration: String(item.schemesData?.payment_duration || ""),
        chitId: item?.chitData?.chitId || "",
        schemesData: JSON.stringify(item.schemesData || {}),
        transactions: JSON.stringify(item.transactions || []),
        paymentFrequency: getLocalizedText(item.paymentFrequency),
        rewards: JSON.stringify(item?.rewards || []),
        dueDate: item.dueDate || "",
        status: item.status || "",
        associatedBranch: String((item as any).associated_branch || (item as any).associatedBranch || ""),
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
          Number(missedData.payableCount || 0) > 0
        ) {
          const freq = String(missedData.frequency || "period").toLowerCase();
          const unitLabel =
            freq === "daily" ? "day(s)" : freq === "weekly" ? "week(s)" : "month(s)";
          const payableAmountText = Number(missedData.totalPayableAmount || 0).toLocaleString("en-IN");

          setIsLoading(false);
          setAlertConfig({
            visible: true,
            title: "Pending Missed Payments",
            message: `You have ${missedData.payableCount} payable missed ${unitLabel} (₹${payableAmountText}). Please view details to pay your pending dues.`,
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
        isAdvance: false,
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
          scheduleTotal: String(installmentInfo.total || item.schemesData?.schedule_total_slots || (item as any).schedule?.totalSlots || 0),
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
          paidPaymentCount: String(installmentInfo.paid),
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
  const isPureFlexi = isFlexiOrHybrid && !isHybrid;
  const flexiMonthlyPayments = useMemo(() => {
    const rows = Array.isArray(item.flexiMonthlyPayments) ? item.flexiMonthlyPayments : [];
    return rows
      .map((row) => ({
        month: String(row.month || ""),
        totalAmount: Number(row.totalAmount || 0),
        paymentCount: Number(row.paymentCount || 0),
      }))
      .filter((row) => row.month);
  }, [item.flexiMonthlyPayments]);

  const paymentSnapshot = useMemo(() => {
    const flexiMonthCount = flexiMonthlyPayments.length;
    const flexiPaymentCount = flexiMonthlyPayments.reduce((total, row) => total + row.paymentCount, 0);
    const flexiTotalAmount = flexiMonthlyPayments.reduce((total, row) => total + row.totalAmount, 0);
    const paid = isPureFlexi
      ? flexiMonthCount
      : Math.max(0, Number(installmentInfo.paid || item.monthsPaid || 0));
    // Flexi tenure is a calendar window, not a required installment count.
    // It must never become a green completion percentage.
    const total = isPureFlexi ? 0 : Math.max(0, Number(installmentInfo.total || 0));
    const missed = Math.max(0, missedCount);
    const upcoming = total > 0 ? Math.max(0, total - paid - missed) : 0;
    const isFlexible = isPureFlexi;
    const hybridStatus = (item as any).hybridStatus || null;
    const phase = isHybrid
      ? (hybridStatus?.isFixedPhase ? t("schemeFixedPhase") : t("schemeFlexiPhase"))
      : isFlexible
        ? t("schemeFlexiblePayments")
        : `${installmentInfo.frequencyType[0].toUpperCase()}${installmentInfo.frequencyType.slice(1)} schedule`;

    return {
      paid,
      total,
      missed,
      upcoming,
      phase,
      isFlexible,
      hasSchedule: total > 0,
      paidPercent: total > 0 ? Math.min(100, (paid / total) * 100) : 0,
      missedPercent: total > 0 ? Math.min(100, (missed / total) * 100) : 0,
      hybridFlexiMonths: Number(hybridStatus?.flexiMonths || 0),
      flexiMonthCount,
      flexiPaymentCount,
      flexiTotalAmount,
    };
  }, [flexiMonthlyPayments, installmentInfo, item.monthsPaid, isPureFlexi, isHybrid, item, missedCount]);

  const activeBonus = useMemo(() => {
    const slabs = Array.isArray(item.schemesData?.interest_slabs)
      ? item.schemesData.interest_slabs
      : [];
    if (slabs.length === 0) return null;

    const startDate = new Date(item.joiningDate);
    const today = new Date();
    const elapsedDays = !Number.isNaN(startDate.getTime())
      ? Math.max(1, Math.floor((today.getTime() - startDate.getTime()) / 86400000) + 1)
      : null;
    const currentSlab = elapsedDays === null
      ? null
      : slabs.find((slab: any) => elapsedDays >= Number(slab.from_day) && elapsedDays <= Number(slab.to_day));

    return {
      slabCount: slabs.length,
      currentSlab,
    };
  }, [item.joiningDate, item.schemesData?.interest_slabs]);
  const blinkAnim = useRef(new Animated.Value(1)).current;
  const isWeightScheme = item.savingType === "old_gold" || String(item.schemesData?.schemeType || (item as any).schemeType || item.savingType || "").toLowerCase() === "weight";
  const isSilverScheme = getLocalizedText(item.metalType).toLowerCase().includes("silver");
  const schemePalette = isSilverScheme
    ? {
        surface: "#F5F7FA",
        border: "#C4CEDA",
        accent: "#8A9AAE",
        text: "#324154",
        metricSurface: "#EEF3F7",
        metricBorder: "#AEBBC9",
      }
    : {
        surface: "#FFF9EF",
        border: "#E9C46A",
        accent: "#C8911B",
        text: "#4A3212",
        metricSurface: "#FFF3D7",
        metricBorder: "#D29A24",
      };
  const primaryActionColor = theme.colors.primary || "#850111";

  useEffect(() => {
    if (payableMissedCount <= 0) {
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
  }, [payableMissedCount, blinkAnim]);

  const currentPeriodPaidInfo = useMemo(() => {
    if (isFlexiOrHybrid || isDepositScheme || isMaturedOrClosed) {
      return { paid: false, label: "" };
    }
    const explicitPaid = Boolean((item as any).isCurrentPeriodPaid ?? (item as any).paidForCurrentPeriod);
    const freqType = installmentInfo.frequencyType;
    const periodTag = freqType === "daily" ? "Paid Today" : freqType === "weekly" ? "Paid This Week" : "Paid This Month";
    if (explicitPaid) {
      return { paid: true, label: periodTag };
    }
    const rawLastPay = (item as any).lastPaymentDate || (item as any).last_payment_date || (item as any).lastPaidDate;
    if (!rawLastPay) return { paid: false, label: "" };
    const lastPay = new Date(rawLastPay);
    if (Number.isNaN(lastPay.getTime())) return { paid: false, label: "" };
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfLastPay = new Date(lastPay.getFullYear(), lastPay.getMonth(), lastPay.getDate());
    const diffDays = Math.floor((startOfToday.getTime() - startOfLastPay.getTime()) / 86400000);
    if (freqType === "daily" && diffDays === 0) {
      return { paid: true, label: "Paid Today" };
    }
    if (freqType === "weekly" && diffDays >= 0 && diffDays < 7) {
      return { paid: true, label: "Paid This Week" };
    }
    if (freqType === "monthly" && lastPay.getFullYear() === now.getFullYear() && lastPay.getMonth() === now.getMonth()) {
      return { paid: true, label: "Paid This Month" };
    }
    return { paid: false, label: "" };
  }, [isFlexiOrHybrid, isDepositScheme, isMaturedOrClosed, item, installmentInfo.frequencyType]);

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
    if (isSilverScheme) return schemePalette.accent;
    if (item.savingType === "old_gold") {
      return "#D97706"; // Warm dark gold
    }
    if (isHybrid) {
      return "#8B5CF6"; // Violet
    }
    if (isFlexiOrHybrid) {
      return "#06B6D4"; // Cyan
    }
    return schemePalette.accent;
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
          borderColor: isExpanded ? schemePalette.border : "rgba(0, 0, 0, 0.08)",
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
                backgroundColor: schemePalette.surface,
                borderTopLeftRadius: 16,
                borderTopRightRadius: 16,
                borderBottomWidth: 1.5,
                borderBottomColor: schemePalette.border,
                marginBottom: 8,
              },
            ]}
          >
            <View style={styles.schemeInfo}>
              <View style={styles.schemeTitleContainer}>
                <Text style={[styles.schemeTitle, { color: schemePalette.text }]}>
                  {(getLocalizedText(item.schemeName) || "").toUpperCase()}
                </Text>
                <View style={styles.schemeSubtitleContainer}>
                  <View
                    style={[
                      styles.metalTypeBadge,
                      { backgroundColor: schemePalette.metricSurface, borderColor: schemePalette.metricBorder },
                    ]}
                  >
                    <Text style={[styles.metalTypeText, { color: schemePalette.text }]}>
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
                          {
                            backgroundColor: isFlexiOrHybrid ? "#E9F7F0" : "#EEF2F7",
                            borderColor: isFlexiOrHybrid ? "#9ED6B8" : "#C9D3DF",
                          },
                        ]}
                      >
                        <Text style={[styles.savingTypeText, { color: isFlexiOrHybrid ? "#247A55" : "#3D5067" }]}>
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
                          { backgroundColor: schemePalette.metricSurface, borderColor: schemePalette.metricBorder },
                          ]}
                        >
                        <Text style={[styles.savingTypeText, { color: schemePalette.text }]}>
                            {getLocalizedText(item.schemesData.paymentFrequencyName)}
                          </Text>
                        </View>
                      )}
                    </>
                  )}
                  <View
                    style={[
                      styles.savingTypeBadge,
                      { backgroundColor: schemePalette.metricSurface, borderColor: schemePalette.metricBorder },
                    ]}
                  >
                    <Text style={[styles.savingTypeText, { color: schemePalette.text }]}>
                      {item.savingType === "old_gold" ? "Weight" : (String(item.schemesData?.schemeType || (item as any).schemeType || item.savingType || "").toLowerCase() === "weight" ? "Weight" : "Amount")}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.headerRight}>
              {payableMissedCount > 0 ? (
                <Animated.View style={[styles.missedCornerPill, { opacity: blinkAnim }]}>
                  <Ionicons name="warning" size={11} color="#FFFFFF" />
                  <Text style={styles.missedCornerPillText}>
                    {payableMissedCount} Missed
                  </Text>
                </Animated.View>
              ) : currentPeriodPaidInfo.paid ? (
                <View style={[styles.statusBadge, { backgroundColor: "#DCFCE7", flexDirection: "row", alignItems: "center", gap: 3 }]}>
                  <Ionicons name="checkmark-circle" size={12} color="#15803D" />
                  <Text style={[styles.statusText, { color: "#15803D" }]}>
                    {currentPeriodPaidInfo.label}
                  </Text>
                </View>
              ) : null}
              {displayStatus === "ACTIVE" ? (
                <View style={styles.activeStatusDot} accessibilityLabel="Active scheme" />
              ) : (
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: displayStatus === "PURCHASED" ? "#DCFCE7" : "#FEE2E2" },
                  ]}
                >
                  <Text style={[styles.statusText, { color: displayStatus === "PURCHASED" ? "#166534" : "#991B1B" }]}>
                    {displayStatus}
                  </Text>
                </View>
              )}
              <View style={[styles.expandIcon, { backgroundColor: schemePalette.metricSurface, borderWidth: 1, borderColor: schemePalette.metricBorder }]}>
                <Ionicons
                  name={isExpanded ? "chevron-up" : "chevron-down"}
                  size={20}
                  color={schemePalette.text}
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
          {/* Keep the customer card focused on the scheme's current total. */}
          <View style={styles.paymentInfoRow}>
            {isWeightScheme && (
              <>
                <View style={styles.paymentInfoItem}>
                  <View style={styles.paymentInfoIconContainer}>
                    <Ionicons name="scale-outline" size={16} color={theme.colors.textDark} />
                  </View>
                  <View style={styles.paymentInfoContent}>
                    <Text style={[styles.paymentInfoLabel, { color: "#374151" }]}>{translations.totalWeight}</Text>
                    <Text style={styles.paymentInfoValue}>
                      {formatGoldWeight((item as any).silverWeight && Number((item as any).silverWeight) > 0 ? (item as any).silverWeight : item.goldWeight)}
                    </Text>
                  </View>
                </View>
                <View style={styles.paymentInfoDivider} />
              </>
            )}
            <View style={styles.paymentInfoItem}>
              <View style={styles.paymentInfoIconContainer}>
                <Ionicons name="cash-outline" size={16} color={theme.colors.textDark} />
              </View>
              <View style={styles.paymentInfoContent}>
                <Text style={[styles.paymentInfoLabel, { color: "#374151" }]}>{t("totalPaid")}</Text>
                <Text style={[styles.paymentInfoValue, { color: theme.colors.gold || "#D97706", fontWeight: "bold" }]}>
                  ₹{item.totalPaid?.toLocaleString('en-IN') || "0"}
                </Text>
              </View>
            </View>
          </View>

        </TouchableOpacity>

        <Animated.View
          style={[
            styles.cardContent,
            {
              maxHeight: animatedHeight.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 680],
              }),
            },
          ]}
        >
          {/* Total Investment Highlighted at the Top */}
          {!isWeightScheme && (
            <View style={{
              backgroundColor: schemePalette.metricSurface,
              borderColor: schemePalette.metricBorder,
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
                <Text style={{ fontSize: 11, fontWeight: "600", color: schemePalette.text, textTransform: "uppercase" }}>
                  Total Invested
                </Text>
                <Text style={{ fontSize: 18, fontWeight: "800", color: schemePalette.text, marginTop: 2 }}>
                  ₹{(item.totalPaid + totalRewardAmount).toLocaleString()}
                </Text>
              </View>
              <View style={{ backgroundColor: schemePalette.accent, borderRadius: 8, padding: 6 }}>
                <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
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
                    <Text style={styles.enhancedInfoLabel}>{t("startDate")}</Text>
                    <Text style={styles.enhancedInfoValue}>
                      {item.joiningDate || "N/A"}
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="checkmark-done-circle-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>{t("maturityDate")}</Text>
                    <Text style={styles.enhancedInfoValue}>
                      {item?.maturityDate || "N/A"}
                    </Text>
                  </View>
                  <View style={styles.enhancedInfoItem}>
                    <View style={styles.enhancedInfoIconContainer}>
                      <Ionicons name="cash-outline" size={20} color={theme.colors.textDark} />
                    </View>
                    <Text style={styles.enhancedInfoLabel}>{t("paymentAmount")}</Text>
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

          {/* Customer-facing payment snapshot.  It remains on the expanded card;
              View Details is only needed for the transaction-level history. */}
          {!isDepositScheme && (
            <View style={styles.progressContainer}>
              <View style={styles.progressHeader}>
                <View>
                  <Text style={styles.progressLabel}>{isPureFlexi ? "Flexi payment summary" : translations.installmentProgress}</Text>
                  <Text style={styles.progressCaption}>{paymentSnapshot.phase}</Text>
                </View>
                <View style={styles.progressCountPill}>
                  <Ionicons name={isPureFlexi ? "wallet-outline" : "checkmark-circle-outline"} size={14} color="#166534" />
                  <Text style={styles.progressCountText}>
                    {isPureFlexi
                      ? `${paymentSnapshot.flexiMonthCount} months saved`
                      : paymentSnapshot.hasSchedule
                      ? `${paymentSnapshot.paid}/${paymentSnapshot.total} ${installmentInfo.unitLabel}`
                      : `${paymentSnapshot.paid} payments`}
                  </Text>
                </View>
              </View>

              {!isPureFlexi && paymentSnapshot.hasSchedule && (
                <View style={styles.progressTrack} accessibilityLabel="Payment progress">
                  <View style={[styles.progressSegment, styles.paidSegment, { flex: paymentSnapshot.paidPercent || 0.001 }]} />
                  {paymentSnapshot.missedPercent > 0 && (
                    <View style={[styles.progressSegment, styles.missedSegment, { flex: paymentSnapshot.missedPercent }]} />
                  )}
                  <View style={[styles.progressSegment, styles.upcomingSegment, { flex: Math.max(0.001, 100 - paymentSnapshot.paidPercent - paymentSnapshot.missedPercent) }]} />
                </View>
              )}

              {isPureFlexi ? (
                <>
                  <View style={styles.paymentSnapshotGrid}>
                    <View style={styles.paymentSnapshotItem}>
                      <View style={[styles.snapshotIcon, { backgroundColor: "#DCFCE7" }]}>
                        <Ionicons name="calendar-outline" size={14} color="#166534" />
                      </View>
                      <Text style={styles.snapshotLabel}>Months paid</Text>
                      <Text style={styles.snapshotValue}>{paymentSnapshot.flexiMonthCount}</Text>
                    </View>
                    <View style={styles.paymentSnapshotItem}>
                      <View style={[styles.snapshotIcon, { backgroundColor: "#E0F2FE" }]}>
                        <Ionicons name="card-outline" size={14} color="#0369A1" />
                      </View>
                      <Text style={styles.snapshotLabel}>Payments made</Text>
                      <Text style={styles.snapshotValue}>{paymentSnapshot.flexiPaymentCount}</Text>
                    </View>
                    <View style={styles.paymentSnapshotItem}>
                      <View style={[styles.snapshotIcon, { backgroundColor: "#FEF3C7" }]}>
                        <Ionicons name="wallet-outline" size={14} color="#92400E" />
                      </View>
                      <Text style={styles.snapshotLabel}>{isWeightScheme ? t("schemeCurrentWeight") : t("schemeTotalSaved")}</Text>
                      <Text style={styles.snapshotValue} numberOfLines={1}>
                        {isWeightScheme
                          ? formatGoldWeight(Number((item as any).silverWeight || item.goldWeight || 0))
                          : `₹${paymentSnapshot.flexiTotalAmount.toLocaleString("en-IN")}`}
                      </Text>
                    </View>
                  </View>

                  {flexiMonthlyPayments.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.flexiMonthList}>
                      {flexiMonthlyPayments.map((month) => (
                        <View key={month.month} style={styles.flexiMonthItem}>
                          <Text style={styles.flexiMonthLabel}>
                            {new Date(`${month.month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}
                          </Text>
                          <Text style={styles.flexiMonthAmount}>₹{month.totalAmount.toLocaleString("en-IN")}</Text>
                          <Text style={styles.flexiMonthCount}>
                            {month.paymentCount} {month.paymentCount === 1 ? "payment" : "payments"}
                          </Text>
                        </View>
                      ))}
                    </ScrollView>
                  )}
                </>
              ) : (
              <>
              {(paymentSnapshot.missed > 0 || isFlexiOrHybrid) && (
              <View style={styles.paymentSnapshotGrid}>
                <View style={styles.paymentSnapshotItem}>
                  <View style={[styles.snapshotIcon, { backgroundColor: "#DCFCE7" }]}>
                    <Ionicons name="checkmark" size={14} color="#166534" />
                  </View>
                  <Text style={styles.snapshotLabel}>{translations.paid}</Text>
                  <Text style={styles.snapshotValue}>{paymentSnapshot.paid}</Text>
                </View>
                {paymentSnapshot.missed > 0 && (
                <View style={styles.paymentSnapshotItem}>
                  <View style={[styles.snapshotIcon, { backgroundColor: paymentSnapshot.missed > 0 ? "#FEE2E2" : "#F3F4F6" }]}>
                    <Ionicons name={paymentSnapshot.missed > 0 ? "warning-outline" : "shield-checkmark-outline"} size={14} color={paymentSnapshot.missed > 0 ? "#B91C1C" : "#4B5563"} />
                  </View>
                  <Text style={styles.snapshotLabel}>Missed</Text>
                  <Text style={[styles.snapshotValue, paymentSnapshot.missed > 0 && { color: "#B91C1C" }]}>{paymentSnapshot.missed}</Text>
                </View>
                )}
                {isFlexiOrHybrid && (
                  <View style={styles.paymentSnapshotItem}>
                    <View style={[styles.snapshotIcon, { backgroundColor: "#E0F2FE" }]}>
                      <Ionicons name="wallet-outline" size={14} color="#0369A1" />
                    </View>
                    <Text style={styles.snapshotLabel}>{isHybrid ? t("schemeFlexiPhase") : (isWeightScheme ? t("schemeCurrentWeight") : t("totalPaid"))}</Text>
                    <Text style={styles.snapshotValue} numberOfLines={1}>
                      {isHybrid && paymentSnapshot.hybridFlexiMonths > 0
                        ? `${paymentSnapshot.hybridFlexiMonths} months`
                        : isWeightScheme
                          ? formatGoldWeight(Number((item as any).silverWeight || item.goldWeight || 0))
                          : `₹${Number(item.totalPaid || 0).toLocaleString("en-IN")}`}
                    </Text>
                  </View>
                )}
              </View>
              )}
              </>
              )}

              {activeBonus && (
                <View style={styles.bonusRow}>
                  <Ionicons name="gift-outline" size={15} color="#7C3AED" />
                  <Text style={styles.bonusText}>
                    {activeBonus.currentSlab
                      ? `Bonus active: ${Number(activeBonus.currentSlab.percentage)}% (days ${activeBonus.currentSlab.from_day}–${activeBonus.currentSlab.to_day})`
                      : `${activeBonus.slabCount} bonus slabs configured`}
                  </Text>
                </View>
              )}
            </View>
          )}
        </Animated.View>

        <View
          style={[
            styles.actionButtonsContainer,
            {
              backgroundColor: schemePalette.surface,
              borderBottomLeftRadius: 16,
              borderBottomRightRadius: 16,
              borderTopWidth: 1.5,
              borderTopColor: schemePalette.border,
              paddingTop: 8,
              paddingBottom: 9,
            },
          ]}
        >
          {canPayNow && (
            <TouchableOpacity
              style={[
                styles.payNowButtonLarge,
                (isLoading || (currentPeriodPaidInfo.paid && payableMissedCount === 0)) && styles.disabledButton,
                { borderWidth: 1, borderColor: currentPeriodPaidInfo.paid && payableMissedCount === 0 ? "#15803D" : primaryActionColor },
              ]}
              onPress={handlePayNow}
              disabled={isLoading || (currentPeriodPaidInfo.paid && payableMissedCount === 0)}
            >
              <LinearGradient
                colors={
                  currentPeriodPaidInfo.paid && payableMissedCount === 0
                    ? ["#15803D", "#166534"]
                    : isLoading
                      ? ["#6B6B6B", "#4A4A4A", "#2E2E2E"]
                      : [primaryActionColor, primaryActionColor]
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.payNowButtonGradient}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : currentPeriodPaidInfo.paid && payableMissedCount === 0 ? (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                    <Text style={styles.payNowButtonTextLarge}>
                      {currentPeriodPaidInfo.label}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.payNowButtonTextLarge}>
                      {translations.payNow}
                    </Text>
                    <Ionicons name="card-outline" size={20} color="#FFFFFF" />
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={
              !canPayNow
                ? [styles.detailsButton, { width: "100%", borderColor: primaryActionColor }]
                : [styles.detailsButton, { borderColor: primaryActionColor }]
            }
            onPress={() => {
              if (item.savingType === "old_gold") {
                router.push("/(app)/old_gold");
              } else {
                handleNavigation(item);
              }
            }}
          >
            <LinearGradient
              colors={[primaryActionColor, primaryActionColor]}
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
    minHeight: 0,
    borderRadius: 16,
    backgroundColor: theme.colors.white,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingHorizontal: 12,
    paddingTop: 11,
    paddingBottom: 8,
  },
  schemeInfo: {
    flex: 1,
    marginRight: 8,
  },
  schemeTitleContainer: {
    marginBottom: 5,
  },
  schemeTitle: {
    fontSize: 16,
    fontWeight: "bold",
    color: theme.colors.textDark,
    marginBottom: 5,
  },
  schemeSubtitleContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
  },
  metalTypeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  metalTypeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#000",
  },
  savingTypeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  savingTypeText: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.textDark,
  },
  headerRight: {
    alignItems: "flex-end",
    gap: 5,
  },
  statusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 10,
    fontWeight: "800",
  },
  activeStatusDot: {
    width: 9,
    height: 9,
    borderRadius: 99,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: "#DCFCE7",
  },
  expandIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
    paddingHorizontal: 12,
    paddingBottom: 10,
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
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginBottom: 2,
  },
  paymentInfoValue: {
    fontSize: 13,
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
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 8,
  },
  detailsButton: {
    flex: 1,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    overflow: "hidden",
  },
  detailsButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 5,
  },
  detailsButtonText: {
    color: theme.colors.white,
    fontSize: 12,
    fontWeight: "600",
  },
  payNowButtonLarge: {
    flex: 1,
    borderRadius: 7,
    overflow: "hidden",
  },
  payNowButtonGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 5,
  },
  payNowButtonTextLarge: {
    color: "#fff",
    fontSize: 12,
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
    fontWeight: "700",
    color: theme.colors.textDark,
  },
  progressCaption: {
    marginTop: 2,
    fontSize: 12,
    color: theme.colors.textSecondary,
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
  progressCountPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 99,
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  progressCountText: {
    color: "#166534",
    fontSize: 12,
    fontWeight: "800",
  },
  progressTrack: {
    height: 9,
    borderRadius: 99,
    overflow: "hidden",
    flexDirection: "row",
    backgroundColor: "#E5E7EB",
    marginBottom: 14,
  },
  progressSegment: {
    height: "100%",
  },
  paidSegment: {
    backgroundColor: "#22C55E",
  },
  missedSegment: {
    backgroundColor: "#EF4444",
  },
  upcomingSegment: {
    backgroundColor: "#D1D5DB",
  },
  paymentSnapshotGrid: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap",
  },
  paymentSnapshotItem: {
    minWidth: "29%",
    flexGrow: 1,
    alignItems: "center",
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 7,
    paddingVertical: 9,
  },
  flexiMonthList: {
    gap: 8,
    paddingTop: 12,
  },
  flexiMonthItem: {
    width: 116,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1FAE5",
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  flexiMonthLabel: {
    color: theme.colors.textSecondary,
    fontSize: 11,
    fontWeight: "700",
  },
  flexiMonthAmount: {
    color: "#166534",
    fontSize: 14,
    fontWeight: "800",
    marginTop: 3,
  },
  flexiMonthCount: {
    color: theme.colors.textSecondary,
    fontSize: 10,
    marginTop: 2,
  },
  snapshotIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  snapshotLabel: {
    color: theme.colors.textSecondary,
    fontSize: 11,
  },
  snapshotValue: {
    color: theme.colors.textDark,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 2,
  },
  bonusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: "#F3E8FF",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  bonusText: {
    color: "#6B21A8",
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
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
