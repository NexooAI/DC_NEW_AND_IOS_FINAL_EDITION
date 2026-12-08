import React, { useEffect, useMemo, useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Platform,
  useWindowDimensions,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Alert,
  StatusBar,
  Animated,
  RefreshControl,
  LayoutAnimation,
  ImageBackground,
  TextInput,
  Switch,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useLocalSearchParams, useNavigation, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "@/hooks/useTranslation";
import useGlobalStore, { useAppTheme, getAppConfig } from "@/store/global.store";
import api, { paymentAPI } from "@/services/api";
import { initiatePayment, initializeSocket } from "@/utils/paymentUtils";
import { saveFileToPublicDirectory, getPdfFileUri } from "@/utils/fileUtils";
import { loadLogoAsBase64 } from "@/utils/imageUtils";
import { moderateScale } from "react-native-size-matters";
import SupportContactCard from "@/components/SupportContactCard";
import CustomAlert from "@/components/Alert";
import { checkIsDepositScheme } from "@/utils/schemeUtils";
import Icon from "react-native-vector-icons/AntDesign";
import Svg, { Path, Circle } from "react-native-svg";
import { resolveInstallmentInfo } from "@/utils/schemeInstallments";
import {
  resolveAllowedMissedLimit,
  buildMissedPaymentSummary,
  toggleSequentialPayment,
  MissedInstallmentItem,
} from "@/utils/missedPayments";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Linking from "expo-linking";
import * as Print from "expo-print";
import * as WebBrowser from "expo-web-browser";
import {
  generatePaymentReceiptHTML,
  PaymentReceiptData,
} from "@/templates/html";
import { Socket } from "socket.io-client";
import { formatGoldWeight } from "@/utils/imageUtils";
import { formatDate, formatDateTime } from "@/utils/dateTimeUtils";
import { theme } from "@/constants/theme";
import COLORS from "@/constants/colors";
import { SkeletonSavingsDetailPage } from "@/components/SkeletonLoader";
import { responsiveUtils } from "@/utils/responsiveUtils";
import JoiningGiftBanner from "@/components/JoiningGiftBanner";
import { useAppVisibility } from "@/hooks/useAppVisibility";

import { logger } from "@/utils/logger";

type Transaction = {
  paymentId: number;
  amountPaid: string;
  paymentDate: string;
  paymentMode: string;
  paymentModeType?: string;
  transactionId: string;
  orderId?: string;
  utrReference?: string;
  monthNumber?: number;
  status: string;
  current_goldrate?: string | number;
  gold_rate?: string | number;
  gold_weight?: string | number;
  goldRate?: string | number;
  goldWeight?: string | number;
  current_silverrate?: string | number;
  silver_rate?: string | number;
  silver_weight?: string | number;
  silverRate?: string | number;
  silverWeight?: string | number;
  rate?: string | number;
  weight?: string | number;
  rewardsList?: {
    id: number;
    amount: number;
    gold_grams: string;
    paymentId: number;
    date: string;
    investment_id: number;
  };
  rewardAmount?: string | number;
  rewardGoldGrams?: string | number;
};

type SchemeParams = {
  accNo: any;
  chitId: any;
  accountNo: any;
  schemeName: string;
  totalPaid: string;
  monthsPaid: string;
  emiAmount: string;
  maturityDate: string;
  goldWeight: string;
  accountHolder: string;
  schemeCode: string;
  transactionId: string;
  id: string;
  noOfIns: string;
  paymentFrequency?: string;
};

interface DetailRowProps {
  label: string;
  value: string;
  labelColor?: string;
  valueColor?: string;
  icon?: string;
}


const SavingsDetail = () => {
  const theme = useAppTheme();
  styles = getStyles(theme);
  const { t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<any>();
  const { language, user, customerInvestments } = useGlobalStore();
  const { isVisible } = useAppVisibility();

  // Find pre-cached investment data from RAM store
  const invId = params.id || params.investmentId;
  const initialCachedInv = useMemo(() => {
    if (!customerInvestments || !invId) return null;
    return customerInvestments.find(
      (item: any) => String(item.id || item.investmentId) === String(invId)
    );
  }, [customerInvestments, invId]);

  const [paymentHistrory, setPaymentHistrory] = useState<Transaction[]>([]);
  const [inversement, setInversement] = useState<any>(initialCachedInv || undefined);
  const [giftDetails, setGiftDetails] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(!initialCachedInv);
  const [refreshing, setRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [socket, setSocket] = useState<Socket | null>(null);
  const { height, width } = useWindowDimensions();
  const { bottom, top } = useSafeAreaInsets();
  const bottomPadding = height * 0.1 + bottom;
  const [isNavigationReady, setIsNavigationReady] = useState(false);
  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null);
  const [alertVisible, setAlertVisible] = useState(false);
  const [alertMessage, setAlertMessage] = useState("");
  const [alertType, setAlertType] = useState<"success" | "error" | "info">(
    "info"
  );
  const [selectedPayments, setSelectedPayments] = useState<MissedInstallmentItem[]>([]);
  const [showAdvancePayment, setShowAdvancePayment] = useState(false);
  const [showPayAllModal, setShowPayAllModal] = useState(false);
  const [missedSelectionHint, setMissedSelectionHint] = useState<string | null>(null);
  const [apiResponseMeta, setApiResponseMeta] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "SUCCESS" | "PENDING" | "FAILED">("ALL");
  const [showAllTransactions, setShowAllTransactions] = useState(false);

  const filteredHistory = useMemo(() => {
    return paymentHistrory.filter((txn) => {
      // 1. Status Filter
      const status = (txn.status || "Success").toUpperCase();
      let matchesStatus = true;
      if (statusFilter === "SUCCESS") {
        matchesStatus = status === "SUCCESS" || status === "ACTIVE" || status === "COMPLETED";
      } else if (statusFilter === "PENDING") {
        matchesStatus = status === "PENDING";
      } else if (statusFilter === "FAILED") {
        matchesStatus = status === "FAILED";
      }

      // 2. Search Query (Transaction ID, Amount, Payment Mode)
      const txnId = (txn.transactionId || "").toLowerCase();
      const amount = (txn.amountPaid || "").toString();
      const mode = (txn.paymentMode || "").toLowerCase();
      const query = searchQuery.toLowerCase().trim();
      const matchesQuery = txnId.includes(query) || amount.includes(query) || mode.includes(query);

      return matchesStatus && matchesQuery;
    });
  }, [paymentHistrory, statusFilter, searchQuery]);

  const chronologicalPayments = useMemo(() => {
    return [...paymentHistrory]
      .filter((txn) => {
        const s = (txn.status || "Success").toUpperCase();
        return s === "SUCCESS" || s === "ACTIVE" || s === "COMPLETED";
      })
      .sort((a, b) => {
        return new Date(a.paymentDate).getTime() - new Date(b.paymentDate).getTime();
      });
  }, [paymentHistrory]);

  const getStatusColor = (status?: string) => {
    const s = (status || "Success").toUpperCase();
    if (s === "SUCCESS" || s === "ACTIVE" || s === "COMPLETED") {
      return {
        bg: "#E8F5E9",
        text: "#2E7D32",
        icon: "checkmark-circle-outline",
      };
    }
    if (s === "PENDING") {
      return {
        bg: "#FFF3E0",
        text: "#EF6C00",
        icon: "time-outline",
      };
    }
    return {
      bg: "#FFEBEE",
      text: "#C62828",
      icon: "alert-circle-outline",
    };
  };

  // Animation for scrolling
  const scrollY = new Animated.Value(0);

  const translations = useMemo(
    () => ({
      totalInvested: t("totalInvested"),
      goldAccumulated: t("goldAccumulated"),
      accountHolder: t("accountHolder"),
      schemeType: t("schemeType"),
      monthlyEMI: t("monthlyEMI"),
      maturityDate: t("maturityDate"),
      paymentProgress: t("paymentProgress"),
      transactionHistory: t("transactionHistory"),
      noTransactionsFound: t("noTransactionsFound"),
      months: t("months"),
      back: t("back"),
      goldRate: t("goldRate"),
      paymentMethod: t("paymentMethod"),
      advancePayment: t("advancePayment"),
      selectAll: t("selectAll"),
      unselectAll: t("unselectAll"),
      paySelected: t("paySelected"),
      payNow: t("payNow"),
      hide: t("hide"),
      show: t("show"),
      month: t("month"),
      due: t("due"),
      accountDetails: t("accountDetails"),
      accountNo: t("accountNo"),
      goldWeight: t("goldWeight"),
      totalPaid: t("totalPaid"),
      monthsPaid: t("monthsPaid"),
      rewards: t("rewards"),
      viewAll: t("viewAll") || "View All",
      recentActivity: t("recentActivity") || "Recent Activity",
      schemeDetails: t("schemeDetails") || "Scheme Details",
      statusActive: t("statusActive"),
      downloadReceipt: t("downloadReceipt"),
      startDate: t("startDate") || "Start Date",
      nextDueDate: t("nextDueDate") || "Next Due Date",
      depositAmount: t("depositAmount") || "Deposit Amount",
      oneTimeDeposit: t("oneTimeDeposit") || "One-Time Deposit",
      bonusRewards: t("bonusRewards") || "Bonus Rewards",
      schemeMatured: t("schemeMatured") || "Scheme Matured",
      redeemAtStore: t("redeemAtStore") || "Redeem Jewellery at Showroom",
      maturedCongratulations: t("maturedCongratulations") || "Congratulations! Your scheme has successfully matured. Visit our showroom to redeem your jewellery.",
      collectGiftAtStore: t("collectGiftAtStore") || "Collect Gift at Showroom",
      searchTxnPlaceholder: t("searchTxnPlaceholder") || "Search by ID, amount, or mode...",
      transactionDetails: t("transactionDetails") || "Transaction Details",
      showLess: t("showLess") || "Show Less",
      silverAccumulated: t("silverAccumulated") || "Silver Accumulated",
      silverRate: t("silverRate") || "Silver Rate",
      silverWeight: t("silverWeight") || "Silver Weight",
      oneTimeDepositCompleted: t("oneTimeDepositCompleted") || "One-Time Deposit Completed",
      depositActiveDesc: t("depositActiveDesc"),
      allInstallmentsCompleted: t("allInstallmentsCompleted") || "All Installments Paid",
      allInstallmentsCompletedDesc: t("allInstallmentsCompletedDesc"),
      daysRemainingSuffix: t("daysToMaturity") || "Days to Maturity",
    }),
    [language]
  );
  const [advancePayments, setAdvancePayments] = useState<any[]>([]);
  const [missedApiData, setMissedApiData] = useState<any | null>(null);
  const [showPayChoiceModal, setShowPayChoiceModal] = useState(false);
  const [includeTodayWithMissed, setIncludeTodayWithMissed] = useState(false);
  const [showLockedDates, setShowLockedDates] = useState(false);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});

  const totalSelectedAmount = useMemo(() => {
    if (selectedPayments.length === 0) return 0;
    const rawEmi =
      missedApiData?.installmentAmount ??
      (Number(selectedPayments[0]?.amount) > 0 ? selectedPayments[0].amount : null) ??
      params.emiAmount ??
      inversement?.chits?.monthlyInstallment ??
      inversement?.installmentAmount ??
      0;
    const emi = Number(rawEmi) || 0;
    const missedSum = selectedPayments.reduce(
      (sum, item) => sum + (Number(item?.amount) > 0 ? Number(item.amount) : emi),
      0
    );
    return missedSum + (includeTodayWithMissed ? emi : 0);
  }, [selectedPayments, includeTodayWithMissed, missedApiData?.installmentAmount, params.emiAmount, inversement]);



  const schemesData = useMemo(() => {
    try {
      return JSON.parse(params.schemesData);
    } catch (e) {
      return {};
    }
  }, [params.schemesData]);

  const rewardsData = useMemo(() => {
    try {
      return JSON.parse(params?.rewards || "[]");
    } catch {
      return [];
    }
  }, [params?.rewards]);

  const rewardsListFromInv = useMemo(() => {
    if (Array.isArray(inversement?.rewardsList) && inversement.rewardsList.length > 0) {
      return inversement.rewardsList;
    }
    const fromPayments = (paymentHistrory || [])
      .map(p => (p as any).rewardsList || ((p as any).rewardAmount ? { amount: (p as any).rewardAmount, gold_grams: (p as any).rewardGoldGrams } : null))
      .filter(Boolean);
    if (fromPayments.length > 0) return fromPayments;
    return rewardsData;
  }, [inversement, paymentHistrory, rewardsData]);

  const totalPaidAmount = useMemo(() => {
    const rawPaid = params?.totalPaid ?? inversement?.total_paid ?? inversement?.totalPaid ?? 0;
    const num = Number(rawPaid);
    return isNaN(num) ? 0 : num;
  }, [params?.totalPaid, inversement]);

  const totalRewardsAmount = useMemo(() => {
    if (inversement?.totalBonusAmount !== undefined && Number(inversement.totalBonusAmount) > 0) {
      return Number(inversement.totalBonusAmount);
    }
    if (inversement?.totalRewardAmount !== undefined && Number(inversement.totalRewardAmount) > 0) {
      return Number(inversement.totalRewardAmount);
    }
    return rewardsListFromInv.reduce((acc: number, curr: any) => {
      const val = Number(curr?.amount || curr?.interest_amount || 0);
      return acc + (isNaN(val) ? 0 : val);
    }, 0);
  }, [inversement, rewardsListFromInv]);

  const totalRewardsGold = useMemo(() => {
    if (inversement?.totalBonusGold !== undefined && Number(inversement.totalBonusGold) > 0) {
      return Number(inversement.totalBonusGold);
    }
    if (inversement?.totalRewardGoldGrams !== undefined && Number(inversement.totalRewardGoldGrams) > 0) {
      return Number(inversement.totalRewardGoldGrams);
    }
    return rewardsListFromInv.reduce((acc: number, curr: any) => {
      const val = Number(curr?.gold_grams || 0);
      return acc + (isNaN(val) ? 0 : val);
    }, 0);
  }, [inversement, rewardsListFromInv]);

  const hasBonusRewards = useMemo(() => {
    return totalRewardsAmount > 0 || totalRewardsGold > 0 || inversement?.is_interest_enabled === true || inversement?.is_interest_enabled == 1;
  }, [totalRewardsAmount, totalRewardsGold, inversement]);

  const totalAmountandRewards = useMemo(() => {
    return totalPaidAmount + totalRewardsAmount;
  }, [totalPaidAmount, totalRewardsAmount]);

  const onlyTotalRewards = totalRewardsAmount;

  // Metal type detection (thorough check including scheme name, metal, metalType)
  const metalType = useMemo(() => {
    const combined = String(
      params.metal ||
      params.metalType ||
      inversement?.metal ||
      inversement?.metalType ||
      inversement?.schemes?.metal ||
      schemesData?.metal ||
      schemesData?.metalType ||
      schemesData?.type ||
      params.schemeName ||
      inversement?.schemeName ||
      inversement?.chits?.name ||
      ""
    ).toLowerCase();

    if (
      combined.includes("silver") ||
      combined.includes("வெள்ளி") ||
      combined.includes("வெண்டி") ||
      combined.includes("వెండి") ||
      combined.includes("चांदी")
    ) return "silver";
    if (combined.includes("diamond")) return "diamond";
    if (combined.includes("platinum")) return "platinum";
    if (combined.includes("old_gold") || combined.includes("old gold")) return "old_gold";
    return "gold";
  }, [params.metal, params.metalType, params.schemeName, inversement, schemesData]);

  const isSilver = metalType === "silver";
  const accumulatedLabel = isSilver
    ? (translations.silverAccumulated || "Silver Accumulated")
    : (translations.goldAccumulated || "Gold Accumulated");
  const rateLabel = isSilver
    ? (translations.silverRate || "Silver Rate")
    : (translations.goldRate || "Gold Rate");
  const weightLabel = isSilver
    ? (translations.silverWeight || "Silver Weight")
    : (translations.goldWeight || "Gold Weight");

  // Accumulated metal weight for Gold / Silver (checking all possible backend and frontend field aliases)
  const accumulatedWeight = useMemo(() => {
    if (isSilver) {
      // 1. Check inversement from API or cached store
      const invSilver = Number(
        inversement?.totalsilverweight ??
        inversement?.silver_weight ??
        inversement?.total_silver ??
        inversement?.silverWeight ??
        inversement?.total_silver_weight ??
        0
      );
      if (!isNaN(invSilver) && invSilver > 0) return invSilver;

      // 2. Check params.silverWeight
      const paramSilver = Number(params.silverWeight);
      if (!isNaN(paramSilver) && paramSilver > 0) return paramSilver;

      // 3. Fallback: Sum up weight from transaction history
      const historySilver = (paymentHistrory || []).reduce((acc: number, txn: any) => {
        const s = (txn.status || "Success").toUpperCase();
        if (s !== "SUCCESS" && s !== "ACTIVE" && s !== "COMPLETED") return acc;
        const w = Number(txn.weight || txn.silverWeight || txn.silver_weight || 0);
        if (!isNaN(w) && w > 0) return acc + w;
        const rate = Number(txn.rate || txn.silverRate || txn.silver_rate || txn.current_silverrate || 0);
        const amt = Number(txn.amountPaid || txn.amount || 0);
        if (rate > 0 && amt > 0) return acc + (amt / rate);
        return acc;
      }, 0);
      if (historySilver > 0) return Number(historySilver.toFixed(3));

      // 4. Fallback if params.goldWeight was passed with silver weight
      const fallbackParam = Number(params.goldWeight);
      if (!isNaN(fallbackParam) && fallbackParam > 0) return fallbackParam;

      return 0;
    } else {
      // Gold
      // 1. Check inversement from API or cached store
      const invGold = Number(
        inversement?.totalgoldweight ??
        inversement?.gold_weight ??
        inversement?.total_gold ??
        inversement?.goldWeight ??
        inversement?.total_gold_weight ??
        0
      );
      if (!isNaN(invGold) && invGold > 0) return invGold;

      // 2. Check params.goldWeight
      const paramGold = Number(params.goldWeight);
      if (!isNaN(paramGold) && paramGold > 0) return paramGold;

      // 3. Fallback: Sum up weight from transaction history
      const historyGold = (paymentHistrory || []).reduce((acc: number, txn: any) => {
        const s = (txn.status || "Success").toUpperCase();
        if (s !== "SUCCESS" && s !== "ACTIVE" && s !== "COMPLETED") return acc;
        const w = Number(txn.weight || txn.goldWeight || txn.gold_weight || 0);
        if (!isNaN(w) && w > 0) return acc + w;
        const rate = Number(txn.rate || txn.goldRate || txn.gold_rate || txn.current_goldrate || 0);
        const amt = Number(txn.amountPaid || txn.amount || 0);
        if (rate > 0 && amt > 0) return acc + (amt / rate);
        return acc;
      }, 0);
      if (historyGold > 0) return Number(historyGold.toFixed(3));

      return 0;
    }
  }, [isSilver, inversement, params.silverWeight, params.goldWeight, paymentHistrory]);

  const { displayGoldRate, displayGoldWeight } = useMemo(() => {
    if (!selectedTransaction) return { displayGoldRate: 0, displayGoldWeight: 0 };
    const rate = isSilver
      ? Number(
          selectedTransaction.rate ||
          selectedTransaction.silverRate ||
          selectedTransaction.current_silverrate ||
          (Number(selectedTransaction.silver_rate) > 50 ? selectedTransaction.silver_rate : 0) ||
          inversement?.current_silverrate ||
          0
        )
      : Number(
          selectedTransaction.rate ||
          selectedTransaction.goldRate ||
          selectedTransaction.current_goldrate ||
          (Number(selectedTransaction.gold_rate) > 500 ? selectedTransaction.gold_rate : 0) ||
          inversement?.current_goldrate ||
          0
        );

    let weight = isSilver
      ? Number(
          selectedTransaction.weight ||
          selectedTransaction.silverWeight ||
          selectedTransaction.silver_weight ||
          (Number(selectedTransaction.silver_rate) <= 50 ? selectedTransaction.silver_rate : 0) ||
          0
        )
      : Number(
          selectedTransaction.weight ||
          selectedTransaction.goldWeight ||
          selectedTransaction.gold_weight ||
          (Number(selectedTransaction.gold_rate) <= 500 ? selectedTransaction.gold_rate : 0) ||
          0
        );

    // If weight is 0 but amountPaid and rate exist, compute it!
    if (weight === 0 && rate > 0 && Number(selectedTransaction.amountPaid) > 0) {
      weight = Number((Number(selectedTransaction.amountPaid) / rate).toFixed(3));
    }

    return { displayGoldRate: rate, displayGoldWeight: weight };
  }, [selectedTransaction, isSilver, inversement]);

  // Scheme Type Detection
  const isDeposit = useMemo(() => {
    return checkIsDepositScheme({
      schemeName: params.schemeName || inversement?.schemeName || inversement?.chits?.name,
      schemePlanTypeName: schemesData?.schemePlanTypeName || params.schemePlanTypeName || inversement?.schemePlanTypeName,
      scheme_plan_type_id: params.scheme_plan_type_id || schemesData?.scheme_plan_type_id,
      schemeType: inversement?.schemeType || schemesData?.schemeType || params.schemeType,
      paymentFrequency: params.paymentFrequency || inversement?.chits?.paymentFrequency,
      paymentFrequencyName: schemesData?.paymentFrequencyName || inversement?.chits?.paymentFrequencyName,
    });
  }, [schemesData, params, inversement]);

  // Determines whether this scheme strictly accumulates gold/silver weight (Recurring Weight scheme)
  const isWeightScheme = useMemo(() => {
    if (isDeposit) return false;

    // If accumulated weight is already present (> 0), it is definitely a weight-accumulating scheme!
    if (accumulatedWeight > 0) return true;

    const st = String(
      schemesData?.savingType ||
      inversement?.savingType ||
      params.savingType ||
      ""
    ).toLowerCase();
    if (st === "amount") return false;
    if (st === "weight" || st === "old_gold") return true;

    const sType = String(
      schemesData?.schemeType ||
      inversement?.schemeType ||
      params.schemeType ||
      ""
    ).toLowerCase();
    if (sType === "amount") return false;
    if (sType === "weight") return true;

    // For silver schemes, if not explicitly amount, default to true
    if (isSilver) return true;

    const planName = String(
      schemesData?.schemeTypeName ||
      inversement?.schemeTypeName ||
      params.schemeTypeName ||
      ""
    ).toLowerCase();
    if (planName === "fixed") return false;

    return false;
  }, [isDeposit, accumulatedWeight, isSilver, schemesData, inversement, params]);

  const isFlexi = useMemo(() => {
    const freq = String(schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "").toLowerCase();
    const name = String(params.schemeName || inversement?.schemeName || inversement?.chits?.name || "").toLowerCase();
    const type = String(schemesData?.schemeTypeName || params.schemeType || inversement?.schemeType || "").toLowerCase();
    return freq.includes("flexi") || name.includes("flexi") || type.includes("flexi");
  }, [schemesData, params, inversement]);

  const isHybrid = useMemo(() => {
    const freq = String(schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "").toLowerCase();
    const name = String(params.schemeName || inversement?.schemeName || inversement?.chits?.name || "").toLowerCase();
    const type = String(schemesData?.schemeTypeName || params.schemeType || inversement?.schemeType || "").toLowerCase();
    return freq.includes("hybrid") || name.includes("hybrid") || type.includes("hybrid");
  }, [schemesData, params, inversement]);

  const isFixed = useMemo(() => {
    return !isDeposit && !isFlexi && !isHybrid;
  }, [isDeposit, isFlexi, isHybrid]);

  const maturityDateValue = useMemo(() => {
    return params.maturityDate || inversement?.maturity_date || inversement?.maturityDate || "N/A";
  }, [params.maturityDate, inversement]);

  // Date-based expiration check
  const isDateExpired = useMemo(() => {
    const maturityDateStr = params.maturityDate || inversement?.maturity_date || inversement?.maturityDate;
    if (maturityDateStr && maturityDateStr !== "N/A" && maturityDateStr !== "") {
      const matDate = new Date(maturityDateStr);
      if (!isNaN(matDate.getTime())) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const compareMat = new Date(matDate);
        compareMat.setHours(23, 59, 59, 999);
        return today.getTime() > compareMat.getTime();
      }
    }
    return false;
  }, [params.maturityDate, inversement]);

  // Explicit status check from API
  const isExplicitlyMatured = useMemo(() => {
    const status = (inversement?.status || params.status || "").toUpperCase();
    return ["MATURED", "COMPLETED", "CLOSED", "CLAIMED"].includes(status);
  }, [inversement?.status, params.status]);

  // True scheme maturity when date has expired or status is explicitly matured
  const isSchemeMatured = useMemo(() => {
    return isExplicitlyMatured || isDateExpired;
  }, [isExplicitlyMatured, isDateExpired]);

  // Days remaining until maturity
  const daysToMaturity = useMemo(() => {
    const maturityDateStr = params.maturityDate || inversement?.maturity_date || inversement?.maturityDate;
    if (maturityDateStr && maturityDateStr !== "N/A" && maturityDateStr !== "") {
      const matDate = new Date(maturityDateStr);
      if (!isNaN(matDate.getTime())) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const compareMat = new Date(matDate);
        compareMat.setHours(0, 0, 0, 0);
        const diffMs = compareMat.getTime() - today.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return diffDays > 0 ? diffDays : 0;
      }
    }
    return null;
  }, [params.maturityDate, inversement]);

  // One-time deposit payment completed (only applicable if strictly a deposit scheme)
  const isDepositPaymentCompleted = useMemo(() => {
    if (!isDeposit) return false;
    const paid = Number(totalPaidAmount) || Number(params.totalPaid) || Number(inversement?.total_paid) || 0;
    const months = Number(params.monthsPaid) || Number(inversement?.lastInstallment) || 0;
    return paid > 0 || months >= 1;
  }, [isDeposit, totalPaidAmount, params.totalPaid, inversement, params.monthsPaid]);

  const canMakePayment = useMemo(() => {
    if (isSchemeMatured) return false;
    // Only block payment if it is a deposit scheme AND deposit has already been paid
    if (isDeposit && isDepositPaymentCompleted) return false;
    return true;
  }, [isSchemeMatured, isDeposit, isDepositPaymentCompleted]);

  const isMaturedOrCompleted = useMemo(() => {
    return isSchemeMatured || (isDeposit && isDepositPaymentCompleted);
  }, [isSchemeMatured, isDeposit, isDepositPaymentCompleted]);

  const sanitizeFileName = (str: string) => str.replace(/[^a-zA-Z0-9]/g, "_");

  // PDF Generation functions
  const buildReceiptData = async (
    transaction: Transaction,
    inversement: any
  ): Promise<PaymentReceiptData> => {
    const rewardAmount = (transaction as any).rewardAmount || (transaction.rewardsList?.amount
      ? Number(transaction.rewardsList.amount)
      : undefined);
    const rewardGoldGrams = (transaction as any).rewardGoldGrams || (transaction.rewardsList?.gold_grams
      ? Number(transaction.rewardsList.gold_grams)
      : undefined);

    const schemePlanTypeName = inversement?.schemePlanTypeName || params.schemePlanTypeName || schemesData?.schemePlanTypeName || params.scheme_plan_type_id || inversement?.schemeType;

    // Resolve rate according to metal type
    let txnRate = isSilver
      ? Number(
          (transaction as any).rate ||
          (transaction as any).silverRate ||
          (transaction as any).current_silverrate ||
          (Number((transaction as any).silver_rate) > 50 ? (transaction as any).silver_rate : 0) ||
          inversement?.current_silverrate ||
          0
        )
      : Number(
          (transaction as any).rate ||
          (transaction as any).goldRate ||
          transaction.current_goldrate ||
          (Number(transaction.gold_rate) > 500 ? transaction.gold_rate : 0) ||
          inversement?.current_goldrate ||
          0
        );

    // If rate is 0 and this is a weight scheme, fallback to live cached rates
    if (txnRate === 0 && isWeightScheme) {
      try {
        const cachedRates = useGlobalStore.getState().getCachedRates()?.data;
        if (isSilver) {
          txnRate = Number(cachedRates?.silver_rate || 0);
          if (txnRate === 0) {
            const stored = await AsyncStorage.getItem("silver_rate");
            if (stored) txnRate = Number(stored);
          }
        } else {
          txnRate = Number(cachedRates?.gold_rate || 0);
          if (txnRate === 0) {
            const stored = await AsyncStorage.getItem("gold_rate");
            if (stored) txnRate = Number(stored);
          }
        }
      } catch {
        // ignore fallback errors
      }
    }

    // Resolve weight according to metal type
    let txnWeight = isSilver
      ? Number(
          (transaction as any).weight ||
          (transaction as any).silverWeight ||
          (transaction as any).silver_weight ||
          (Number((transaction as any).silver_rate) <= 50 ? (transaction as any).silver_rate : 0) ||
          inversement?.totalsilverweight ||
          0
        )
      : Number(
          (transaction as any).weight ||
          (transaction as any).goldWeight ||
          transaction.gold_weight ||
          (Number(transaction.gold_rate) <= 500 ? transaction.gold_rate : 0) ||
          inversement?.totalgoldweight ||
          0
        );

    if (txnWeight === 0 && isWeightScheme && txnRate > 0 && Number(transaction.amountPaid) > 0) {
      txnWeight = Number((Number(transaction.amountPaid) / txnRate).toFixed(3));
    }

    const txAny: any = transaction;
    const instStart = Number(txAny.installmentStart || txAny.monthNumber || 0);
    const instEnd = Number(txAny.installmentEnd || instStart);
    const instCount = Number(txAny.installmentCount || 1);
    const txMissedDates: string[] = Array.isArray(txAny.missedDates) ? txAny.missedDates : [];
    const txIncludeToday = Boolean(txAny.includeToday);
    const freqWord =
      installmentInfo.frequencyType === "daily"
        ? "Day"
        : installmentInfo.frequencyType === "weekly"
        ? "Week"
        : "Month";
    const installmentLabel =
      instStart > 0
        ? instCount > 1
          ? `${freqWord} #${instStart} – #${instEnd} (${instCount} Installments)`
          : `${freqWord} #${instStart}`
        : undefined;
    const paymentCategory =
      txMissedDates.length > 0
        ? txIncludeToday
          ? "Missed Catch-Up + Today"
          : "Missed Payment Catch-Up"
        : "Regular Installment";

    return {
      transactionId: transaction.transactionId,
      paymentId: String(transaction.paymentId),
      amountPaid: Number(transaction.amountPaid),
      paymentDate: transaction.paymentDate,
      paymentMode: transaction.paymentMode || "NB",
      paymentModeType: transaction.paymentModeType,
      orderId: transaction.orderId,
      utrReference: transaction.utrReference,
      status: transaction.status,
      installmentLabel,
      missedDates: txMissedDates,
      includeToday: txIncludeToday,
      paymentCategory,
      rate: txnRate,
      weight: txnWeight,
      goldRate: isSilver ? 0 : txnRate,
      goldWeight: isSilver ? 0 : txnWeight,
      silverRate: isSilver ? txnRate : 0,
      silverWeight: isSilver ? txnWeight : 0,
      isWeightScheme: isWeightScheme,
      userName: user?.name,
      userMobile: user?.mobile?.toString(),
      userEmail: user?.email,
      rewardAmount: rewardAmount,
      rewardGoldGrams: rewardGoldGrams,
      schemePlanTypeName: schemePlanTypeName,
      maturityDate: params.maturityDate as string,
      metal: metalType,
      inversement: {
        ...inversement,
        schemeName: params.schemeName || inversement?.schemeName,
        schemePlanTypeName: schemePlanTypeName,
        current_silverrate: isSilver ? txnRate : inversement?.current_silverrate,
        current_goldrate: !isSilver ? txnRate : inversement?.current_goldrate,
      },
    };
  };

  const handleShareReceipt = async (
    transaction: Transaction,
    inversement: any
  ) => {
    try {
      const receiptData = await buildReceiptData(transaction, inversement);
      const logoBase64 = await loadLogoAsBase64();
      const htmlContent = generatePaymentReceiptHTML({ ...receiptData, logoBase64 });
      const customerName = sanitizeFileName(user?.name || "Customer");
      const accountNo = sanitizeFileName(user?.id?.toString() || "000000");
      const paymentId = sanitizeFileName(
        transaction.paymentId?.toString() || "000000"
      );
      const fileName = `Payment_${customerName}_${accountNo}_${paymentId}.pdf`;

      const targetUri = await getPdfFileUri(htmlContent, fileName);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(targetUri, {
          UTI: "com.adobe.pdf",
          mimeType: "application/pdf",
          dialogTitle: "Share payment receipt",
        });
      } else {
        if (Platform.OS === "ios") {
          await WebBrowser.openBrowserAsync(targetUri);
        } else {
          Alert.alert(
            "Saved",
            `Receipt saved successfully!\n\nLocation:\n${targetUri}\n\nYou can access it from your device's Files/Documents folder: On My Device -> ${fileName}`
          );
        }
      }
    } catch (e) {
      console.error("Receipt generation failed", e);
      Alert.alert("Error", "Failed to generate receipt");
    }
  };

  const handleDownloadReceipt = async (
    transaction: Transaction,
    inversement: any
  ) => {
    try {
      const receiptData = await buildReceiptData(transaction, inversement);
      const logoBase64 = await loadLogoAsBase64();
      const htmlContent = generatePaymentReceiptHTML({ ...receiptData, logoBase64 });
      const customerName = sanitizeFileName(user?.name || "Customer");
      const accountNo = sanitizeFileName(user?.id?.toString() || "000000");
      const paymentId = sanitizeFileName(
        transaction.paymentId?.toString() || "000000"
      );
      const fileName = `Payment_${customerName}_${accountNo}_${paymentId}.pdf`;

      const targetUri = await getPdfFileUri(htmlContent, fileName);

      await saveFileToPublicDirectory(targetUri, fileName, "Payment receipt saved to your chosen folder successfully!");
    } catch (e) {
      console.error("Receipt download failed", e);
      Alert.alert("Error", "Failed to download receipt");
    }
  };

  // Initialize socket connection
  useEffect(() => {
    const socketInstance = initializeSocket();
    setSocket(socketInstance);
    return () => {
      socketInstance.disconnect();
    };
  }, []);

  // Hide bottom navigation tab bar when on savings detail screen
  useFocusEffect(
    useCallback(() => {
      useGlobalStore.getState().setTabVisibility(false);
      return () => {
        useGlobalStore.getState().setTabVisibility(true);
      };
    }, [])
  );

  const PaymentNow = async () => {
    if (isFixed && !isSchemeMatured && missedPaymentSummary.allowedCount > 0) {
      setShowPayChoiceModal(true);
      return;
    }
    await proceedCurrentPaymentNow();
  };

  const proceedCurrentPaymentNow = async () => {
    if (!user) {
      setAlertMessage("User not found. Please log in again.");
      setAlertType("error");
      setAlertVisible(true);
      return;
    }

    if (!canMakePayment) {
      if (isDeposit && isDepositPaymentCompleted) {
        setAlertMessage("Single-time deposit has already been paid for this scheme.");
        setAlertType("info");
        setAlertVisible(true);
        return;
      }
      return;
    }

    setIsLoading(true);

    let payload = {
      userId: user.id,
      investmentId: params.id || params.investmentId || inversement?.id,
      isAdvance: (paymentHistrory?.length || 0) > 0,
    };

    try {
      let responce = await api.post("investments/check-payment", payload);

      if (responce?.data?.success === false) {
        setAlertMessage(responce?.data.message || "Something went wrong");
        setAlertType("error");
        setAlertVisible(true);
        return;
      }

      let parseSchemes;
      try {
        parseSchemes = JSON.parse(params.schemesData);
      } catch (parseError) {
        parseSchemes = {
          schemeTypeName: "Fixed",
          paymentFrequencyName: params.paymentFrequency || "Monthly",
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

      const hybridStatus = responce?.data?.data?.hybridStatus || null;

      router.push({
        pathname: "/(tabs)/home/paymentNewOverView",
        params: {
          amount: params.emiAmount,
          schemeName: params.schemeName,
          schemeId: responce?.data.data.schemeId,
          chitId: responce?.data.data?.chitId,
          paymentFrequency: parseSchemes.paymentFrequencyName || params.paymentFrequency,
          schemeType: parseSchemes.schemeTypeName,
          source: params.source || "savings_detail",
          savinsTypes: parseSchemes.schemeType,
          metalType: metalType,
          metal: metalType,
          isSilver: String(isSilver),
          hybridStatus: hybridStatus ? JSON.stringify(hybridStatus) : "",
          userDetails: JSON.stringify({
            amount: params.emiAmount,
            accountname: params.accountHolder,
            accNo: params.accNo,
            associated_branch: 1,
            investmentId: responce?.data.data?.investmentId,
            schemeId: responce?.data.data?.schemeId,
            schemeType: parseSchemes.schemeTypeName,
            schemeName: params?.schemeName,
            metalType: metalType,
            metal: metalType,
            isSilver: isSilver,
            paymentFrequency: parseSchemes.paymentFrequencyName || params.paymentFrequency,
            chitId: responce?.data.data?.chitId,
          }),
          paidPaymentCount: String(paymentHistrory?.length + 1 || 0),
          maturityDate: params.maturityDate,
          joiningDate: params.joiningDate || inversement?.joiningDate || (inversement as any)?.created_at || (inversement as any)?.joiningdate,
          totalPaid: params.totalPaid,
          noOfIns: params.noOfIns,
          goldWeight: !isSilver ? String(accumulatedWeight || params.goldWeight || 0) : "0",
          silverWeight: isSilver ? String(accumulatedWeight || params.silverWeight || 0) : "0",
          accNo: params.accNo,
          investmentId: responce?.data?.data?.investmentId || params.id || params.investmentId || inversement?.id,
          schemesData: params.schemesData,
          interestSlabs: JSON.stringify(
            schemesData?.interest_slabs ||
            parseSchemes?.interest_slabs ||
            inversement?.interest_slabs ||
            inversement?.schemes?.interest_slabs ||
            []
          ),
        },
      });
    } catch (error: any) {
      logger.error("Error in PaymentNow:", error);
      const errMsg = error?.response?.data?.message || "An error occurred while preparing payment. Please try again.";
      setAlertMessage(errMsg);
      setAlertType("error");
      setAlertVisible(true);
    } finally {
      setIsLoading(false);
    }
  };

  // Auto-trigger PaymentNow
  useEffect(() => {
    if (params.autoPayNow === "1") {
      setIsLoading(true);
      setLoading(true);
      const timer = setTimeout(() => {
        PaymentNow();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, []);

  // Pre-load transactions passed from navigation params
  useEffect(() => {
    if (params.transactions) {
      try {
        const parsed = JSON.parse(params.transactions);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPaymentHistrory(parsed);
        }
      } catch (e) {
        // ignore
      }
    }
  }, [params.transactions]);

  const fetchTransactions = async () => {
    const invId = params.id || params.investmentId;
    if (!invId || invId === "undefined" || invId === "0") {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const response = await api.get(`investments/${invId}`, { skipLoading: true } as any);
      const data = response?.data?.data || response?.data;

      let historyList: any[] = [];
      if (Array.isArray(data?.paymentHistory)) {
        historyList = data.paymentHistory;
      } else if (Array.isArray(data?.transactions)) {
        historyList = data.transactions;
      } else if (Array.isArray(data?.payments)) {
        historyList = data.payments;
      } else if (Array.isArray(data?.payment_history)) {
        historyList = data.payment_history;
      } else if (Array.isArray(data?.paymentList)) {
        historyList = data.paymentList;
      } else if (Array.isArray(data?.investmentList?.paymentHistory)) {
        historyList = data.investmentList.paymentHistory;
      } else if (Array.isArray(data?.investmentList?.payments)) {
        historyList = data.investmentList.payments;
      } else if (Array.isArray(data?.investmentList?.transactions)) {
        historyList = data.investmentList.transactions;
      }

      // If transactions returned, set them
      if (historyList.length > 0) {
        setPaymentHistrory(historyList);
      } else if (user?.id) {
        // Fallback 1: Query user's payment history to find records matching this investment or chit
        try {
          const userHistoryRes = await api.get(`/payments/history/${user.id}`, { skipLoading: true } as any);
          const allUserTxns = userHistoryRes?.data?.data || userHistoryRes?.data?.history || userHistoryRes?.data;
          if (Array.isArray(allUserTxns)) {
            const matched = allUserTxns.filter((t: any) =>
              String(t.investmentId || t.investment_id) === String(invId) ||
              (params.chitId && String(t.chitId || t.chit_id) === String(params.chitId)) ||
              (params.accNo && String(t.accountNumber || t.accNo) === String(params.accNo))
            );
            if (matched.length > 0) {
              const mapped: Transaction[] = matched.map((t: any) => ({
                paymentId: t.paymentId || t.id,
                amountPaid: String(t.amount || t.amountPaid || 0),
                paymentDate: t.paymentDate || t.createdAt || new Date().toISOString(),
                paymentMode: t.paymentMethod || t.paymentMode || "Online",
                paymentModeType: t.payment_method_type || t.paymentModeType,
                transactionId: t.gatewayTransactionId || t.transactionId || t.orderId || String(t.id),
                orderId: t.orderId,
                utrReference: t.utr_reference || t.utrReference,
                monthNumber: t.installment || 1,
                status: t.paymentStatus || t.status || "SUCCESS",
                current_goldrate: String(t.gold_rate || params.goldRate || ""),
                gold_rate: String(t.gold_rate || params.goldRate || ""),
                gold_weight: t.gold_weight || params.goldWeight || 0,
                current_silverrate: String(t.silver_rate || t.current_silverrate || params.silverRate || ""),
                silver_rate: String(t.silver_rate || params.silverRate || ""),
                silver_weight: t.silver_weight || t.silverWeight || params.silverWeight || 0,
                rate: t.rate || (isSilver ? (t.silver_rate || t.current_silverrate) : (t.gold_rate || t.current_goldrate)),
                weight: t.weight || (isSilver ? (t.silver_weight || t.silverWeight) : (t.gold_weight || t.goldWeight)),
              }));
              setPaymentHistrory(mapped);
              historyList = mapped;
            }
          }
        } catch (e) {
          logger.warn("Fallback payment history fetch error:", e);
        }
      }

      // Fallback 2: For One-Time Deposit scheme (or any scheme where payment has been made),
      // if history is still empty, synthesize the deposit transaction so user sees their payment record & can download receipt!
      const currentInv = data?.investmentList || inversement;
      const paidAmount = Number(currentInv?.total_paid || currentInv?.amount || params.totalPaid || params.emiAmount || 0);
      const isOneTime = checkIsDepositScheme({
        schemeName: params.schemeName || currentInv?.schemeName,
        schemePlanTypeName: schemesData?.schemePlanTypeName || params.schemePlanTypeName || currentInv?.schemePlanTypeName,
        scheme_plan_type_id: params.scheme_plan_type_id || schemesData?.scheme_plan_type_id,
        schemeType: currentInv?.schemeType || schemesData?.schemeType || params.schemeType,
        paymentFrequency: params.paymentFrequency || currentInv?.chits?.paymentFrequency,
        paymentFrequencyName: schemesData?.paymentFrequencyName || currentInv?.chits?.paymentFrequencyName,
      });

      if (historyList.length === 0 && (isOneTime || paidAmount > 0)) {
        const syntheticTxn: Transaction = {
          paymentId: Number(currentInv?.paymentId || invId) || 1,
          amountPaid: String(paidAmount),
          paymentDate: currentInv?.joiningDate || currentInv?.created_at || currentInv?.createdAt || params.joiningDate || new Date().toISOString(),
          paymentMode: currentInv?.paymentMode || currentInv?.payment_mode || "Online",
          paymentModeType: isOneTime ? "One-Time Deposit" : "Initial Installment",
          transactionId: currentInv?.transactionId || currentInv?.transaction_id || currentInv?.orderId || currentInv?.utrReference || `TXN-DEP-${invId}`,
          orderId: currentInv?.orderId,
          utrReference: currentInv?.utrReference || currentInv?.utr_reference,
          monthNumber: 1,
          status: currentInv?.status || "SUCCESS",
          current_goldrate: String(currentInv?.gold_rate || currentInv?.current_goldrate || params.goldRate || ""),
          gold_rate: String(currentInv?.gold_rate || params.goldRate || ""),
          gold_weight: currentInv?.totalgoldweight || currentInv?.gold_weight || params.goldWeight || 0,
          current_silverrate: String(currentInv?.current_silverrate || currentInv?.silver_rate || params.silverRate || ""),
          silver_rate: String(currentInv?.current_silverrate || currentInv?.silver_rate || params.silverRate || ""),
          silver_weight: currentInv?.totalsilverweight || currentInv?.silver_weight || params.silverWeight || 0,
          rate: isSilver ? (currentInv?.current_silverrate || currentInv?.silver_rate || params.silverRate) : (currentInv?.current_goldrate || currentInv?.gold_rate || params.goldRate),
          weight: isSilver ? (currentInv?.totalsilverweight || currentInv?.silver_weight) : (currentInv?.totalgoldweight || currentInv?.gold_weight),
        };
        setPaymentHistrory([syntheticTxn]);
      }

      if (response?.data?.data) {
        setApiResponseMeta(response.data.data);
      }
      if (response?.data?.data?.paymentStatus) {
        setAdvancePayments(response.data.data.paymentStatus);
      } else {
        setAdvancePayments([]);
      }
      setSelectedPayments([]);
      if (response?.data?.data?.investmentList) {
        setInversement(response.data.data.investmentList);
      }
      if (response?.data?.data?.giftDetails || response?.data?.data?.gift) {
        setGiftDetails(response.data.data.giftDetails || response.data.data.gift);
      }

      // Fetch backend-driven missed payments (Daily 30 / Weekly 4 / Monthly 2 + DB overrides)
      try {
        const missedRes = await api.get(`missed-payments/${invId}`, { skipLoading: true } as any);
        if (missedRes?.data?.success && missedRes?.data?.data) {
          setMissedApiData(missedRes.data.data);
        } else {
          setMissedApiData(null);
        }
      } catch (missedErr) {
        setMissedApiData(null);
      }
    } catch (error) {
      logger.error("Error fetching transactions:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, [params.id, params.investmentId]);

  const onRefresh = React.useCallback(() => {
    setRefreshing(true);
    fetchTransactions();
  }, [params.id, params.investmentId]);

  const installmentInfo = useMemo(() => {
    const rawPaid = params.monthsPaid ?? inversement?.lastInstallment ?? inversement?.monthsPaid ?? 0;
    const rawTotal = params.noOfIns ?? inversement?.chits?.noOfInstallments ?? inversement?.noOfInstallments ?? 11;
    const freqId = Number(schemesData?.paymentFrequencyId || inversement?.scheme?.paymentFrequencyId);
    const freqFromId = freqId === 1 ? "Daily" : freqId === 2 ? "Weekly" : "";
    const freqText =
      schemesData?.paymentFrequencyName ||
      inversement?.scheme?.paymentFrequencyName ||
      freqFromId ||
      params.paymentFrequency ||
      inversement?.chits?.paymentFrequency ||
      params.schemeName ||
      "";
    return resolveInstallmentInfo(freqText, rawTotal, rawPaid, translations.months || "Months");
  }, [params.monthsPaid, params.noOfIns, params.paymentFrequency, params.schemeName, inversement, schemesData?.paymentFrequencyName, schemesData?.paymentFrequencyId, translations.months]);

  const missedPaymentSummary = useMemo(() => {
    const rawEmi =
      params.emiAmount ??
      inversement?.chits?.monthlyInstallment ??
      inversement?.installmentAmount ??
      0;
    const defaultEmiAmount = Number(rawEmi) || 0;

    if (missedApiData) {
      if (missedApiData.eligible === false) {
        return {
          items: [],
          totalPendingCount: 0,
          allowedCount: 0,
          unallowedCount: 0,
          allowedLimit: missedApiData.maxAllowedMissed ?? null,
          allowedTotalAmount: 0,
        };
      }

      const lockedMapped = (missedApiData.lockedInstallments || []).map((item: any, idx: number) => ({
        monthNumber: idx + 1,
        installmentNumber: idx + 1,
        dueDate: item.missedDate,
        amount: Number(item.amount ?? missedApiData.installmentAmount ?? defaultEmiAmount) || 0,
        status: "LOCKED",
        isAllowed: false,
        missedPaymentId: item.missedPaymentId,
        lockReason: item.lockReason,
      }));

      const payableOffset = lockedMapped.length;
      const payableMapped = (missedApiData.payableInstallments || []).map((item: any, idx: number) => ({
        monthNumber: payableOffset + idx + 1,
        installmentNumber: payableOffset + idx + 1,
        dueDate: item.missedDate,
        amount: Number(item.amount ?? missedApiData.installmentAmount ?? defaultEmiAmount) || 0,
        status: "PENDING",
        isAllowed: true,
        missedPaymentId: item.missedPaymentId,
        stepIndex: item.stepIndex ?? idx + 1,
      }));

      return buildMissedPaymentSummary([...lockedMapped, ...payableMapped], {
        defaultEmiAmount: Number(missedApiData.installmentAmount ?? defaultEmiAmount) || 0,
        allowedLimit: missedApiData.maxAllowedMissed ?? null,
      });
    }

    const allowedLimit = resolveAllowedMissedLimit(
      installmentInfo.frequencyType,
      apiResponseMeta,
      inversement,
      inversement?.scheme,
      inversement?.chits,
      schemesData
    );
    // Fallback: only include genuinely past-due items (never future schedule dates)
    const todayIso = new Date().toISOString().split("T")[0];
    const pastDueOnly = (Array.isArray(advancePayments) ? advancePayments : []).filter((item: any) => {
      const rawDate = item?.dueDate || item?.due_date || item?.date;
      if (!rawDate) return false;
      const itemDate = String(rawDate).split("T")[0];
      return itemDate < todayIso;
    });
    return buildMissedPaymentSummary(pastDueOnly, {
      defaultEmiAmount,
      allowedLimit,
    });
  }, [missedApiData, advancePayments, installmentInfo.frequencyType, apiResponseMeta, inversement, schemesData, params.emiAmount]);

  const getProgressPercentage = () => {
    const total = installmentInfo.total || 1;
    return Math.min(Math.max((installmentInfo.paid / total) * 100, 0), 100);
  };

  const handleSelectPayment = (payment: MissedInstallmentItem) => {
    setSelectedPayments((prev) => {
      const result = toggleSequentialPayment(prev, payment, missedPaymentSummary.items);
      if (result.blockedReason === "sequential") {
        setMissedSelectionHint(t("missedSelectInOrder"));
      } else if (result.blockedReason === "disabled") {
        setMissedSelectionHint(t("missedOutsideWindow"));
      } else {
        setMissedSelectionHint(null);
      }
      if (result.nextSelected.length < missedPaymentSummary.allowedCount) {
        setIncludeTodayWithMissed(false);
      }
      return result.nextSelected;
    });
  };

  const isDailyOrWeeklyHistory =
    installmentInfo.frequencyType === "daily" || installmentInfo.frequencyType === "weekly";

  const groupedHistoryMonths = useMemo(() => {
    const groups: {
      key: string;
      label: string;
      totalAmount: number;
      items: Transaction[];
    }[] = [];
    const idxMap = new Map<string, number>();

    filteredHistory.forEach((tx) => {
      const d = new Date(tx.paymentDate);
      if (isNaN(d.getTime())) return;
      const year = d.getFullYear();
      const month = d.getMonth();
      const key = `${year}-${String(month + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      if (!idxMap.has(key)) {
        idxMap.set(key, groups.length);
        groups.push({ key, label, totalAmount: 0, items: [] });
      }
      const grp = groups[idxMap.get(key)!];
      grp.items.push(tx);
      grp.totalAmount += Number(tx.amountPaid || 0);
    });
    return groups;
  }, [filteredHistory]);

  const handleBulkPayment = async (overridePayments?: MissedInstallmentItem[]) => {
    const paymentsToProcess =
      Array.isArray(overridePayments) && overridePayments.length > 0
        ? overridePayments
        : selectedPayments;

    if (!user || paymentsToProcess.length === 0) {
      setAlertMessage(t("missedSelectAtLeastOne"));
      setAlertType("error");
      setAlertVisible(true);
      return;
    }

    const rawEmi =
      missedApiData?.installmentAmount ??
      (Number(paymentsToProcess[0]?.amount) > 0 ? paymentsToProcess[0].amount : null) ??
      params.emiAmount ??
      inversement?.chits?.monthlyInstallment ??
      inversement?.installmentAmount ??
      0;
    const emi = Number(rawEmi) || 0;
    const effectiveIncludeToday = Boolean(
      includeTodayWithMissed &&
      (!overridePayments || overridePayments.length === 0) &&
      paymentsToProcess.length > 0 &&
      paymentsToProcess.length === missedPaymentSummary.allowedCount
    );
    let amountToPay =
      paymentsToProcess.reduce(
        (sum, item) => sum + (Number(item?.amount) > 0 ? Number(item.amount) : emi),
        0
      ) + (effectiveIncludeToday ? emi : 0);

    setIsLoading(true);

    const invIdValue = params.id || params.investmentId || inversement?.id;
    const missedPaymentIds = paymentsToProcess
      .map((item) => item?.raw?.missedPaymentId)
      .filter((id) => id !== undefined && id !== null)
      .map((id) => Number(id));

    let missedPaymentOrderId: string | null = null;
    if (missedPaymentIds.length > 0) {
      try {
        const initRes = await api.post("missed-payments/initiate", {
          investmentId: Number(invIdValue),
          userId: user.id,
          missedPaymentIds,
          payAll: Boolean(overridePayments && overridePayments.length > 0),
          includeToday: effectiveIncludeToday,
          paymentMethod: "UPI",
          platform: Platform.OS,
        });
        if (initRes?.data?.success && initRes?.data?.data?.orderId) {
          missedPaymentOrderId = initRes.data.data.orderId;
          if (Number(initRes.data.data.totalAmount) > 0) {
            amountToPay = Number(initRes.data.data.totalAmount);
          }
        }
      } catch (initErr: any) {
        setIsLoading(false);
        setAlertMessage(
          initErr?.response?.data?.message ||
            initErr?.message ||
            t("unableToInitiateMissedPayment")
        );
        setAlertType("error");
        setAlertVisible(true);
        return;
      }
    }

    let payload = {
      userId: user.id,
      investmentId: invIdValue,
      isAdvance: true,
      amount: amountToPay,
    };

    try {
      let responce: any = { data: { success: true, data: { investmentId: invIdValue, schemeId: params.schemeCode, chitId: params.chitId } } };
      if (!missedPaymentOrderId) {
        responce = await api.post("investments/check-payment", payload);
        logger.log(responce.data);
        if (responce?.data?.success === false) {
          setAlertMessage(responce?.data.message || "Something went wrong");
          setAlertType("error");
          setAlertVisible(true);
          return;
        }
      }

      // Safely parse schemes data
      let parseSchemes;
      try {
        parseSchemes = JSON.parse(params.schemesData);
      } catch (parseError) {
        logger.error("Error parsing schemes data:", parseError);
        // Fallback to a default structure
        parseSchemes = {
          schemeTypeName: "Fixed",
          paymentFrequencyName: params.paymentFrequency || "Monthly",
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

      const hybridStatus = responce?.data?.data?.hybridStatus || null;

      router.push({
        pathname: "/(tabs)/home/paymentNewOverView",
        params: {
          amount: amountToPay,
          schemeName: params.schemeName,
          schemeId: responce?.data.data.schemeId,
          chitId: responce?.data.data?.chitId,
          paymentFrequency:
            parseSchemes.paymentFrequencyName || params.paymentFrequency,
          schemeType: parseSchemes.schemeTypeName,
          source: params.source || "savings_detail_bulk",
          savinsTypes: parseSchemes.schemeType,
          metalType: metalType,
          metal: metalType,
          isSilver: String(isSilver),
          hybridStatus: hybridStatus ? JSON.stringify(hybridStatus) : "",
          userDetails: JSON.stringify({
            amount: amountToPay,
            accountname: params.accountHolder,
            accNo: params.accNo,
            associated_branch: 1,
            investmentId: responce?.data.data?.investmentId,
            schemeId: responce?.data.data?.schemeId,
            schemeType: parseSchemes.schemeTypeName,
            schemeName: params?.schemeName,
            metalType: metalType,
            metal: metalType,
            isSilver: isSilver,
            paymentFrequency:
              parseSchemes.paymentFrequencyName || params.paymentFrequency,
            chitId: responce?.data.data?.chitId,
            selectedMonths: paymentsToProcess.map((p) => p.monthNumber).join(","),
            missedPaymentOrderId: missedPaymentOrderId || undefined,
            selectedMissedPaymentIds: missedPaymentIds.length > 0 ? missedPaymentIds : undefined,
          }),
          paidPaymentCount: String(
            (paymentHistrory?.length || 0) + paymentsToProcess.length
          ),
          maturityDate: params.maturityDate,
          joiningDate: params.joiningDate || inversement?.joiningDate || (inversement as any)?.created_at || (inversement as any)?.joiningdate,
          totalPaid: params.totalPaid,
          noOfIns: params.noOfIns,
          goldWeight: !isSilver ? String(accumulatedWeight || params.goldWeight || 0) : "0",
          silverWeight: isSilver ? String(accumulatedWeight || params.silverWeight || 0) : "0",
          accNo: params.accNo,
          investmentId: responce?.data?.data?.investmentId || params.id || params.investmentId || inversement?.id,
          schemesData: params.schemesData,
          interestSlabs: JSON.stringify(
            schemesData?.interest_slabs ||
            parseSchemes?.interest_slabs ||
            inversement?.interest_slabs ||
            inversement?.schemes?.interest_slabs ||
            []
          ),
        },
      });
    } catch (error) {
      logger.error("Error in handleBulkPayment:", error);
      setAlertMessage("An error occurred. Please try again.");
      setAlertType("error");
      setAlertVisible(true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectAll = () => {
    const allowedPayments = missedPaymentSummary.items.filter((p) => p.isAllowed);
    setSelectedPayments(allowedPayments);
    setMissedSelectionHint(null);
  };

  const handleUnselectAll = () => {
    setSelectedPayments([]);
    setIncludeTodayWithMissed(false);
    setMissedSelectionHint(null);
  };

  const handlePayAllPress = () => {
    const allowedPayments = missedPaymentSummary.items.filter((p) => p.isAllowed);
    setSelectedPayments(allowedPayments);
    setMissedSelectionHint(null);
    setShowPayAllModal(true);
  };

  // New Component Renderers

  const renderHeroCard = () => {
    const totalMonths = installmentInfo.total;
    const monthsPaid = installmentInfo.paid;
    const progressPercent = getProgressPercentage();
    
    // SVG radial configuration
    const size = 95;
    const radius = 38;
    const strokeWidth = 5;
    const cx = size / 2;
    const cy = size / 2 + 10;
    
    // We will draw a semi-circle dial from -180 deg (left) to 0 deg (right)
    // Semi-circle path: start at (cx - radius, cy), end at (cx + radius, cy)
    const startX = cx - radius;
    const endX = cx + radius;
    const dialPath = `M ${startX} ${cy} A ${radius} ${radius} 0 0 1 ${endX} ${cy}`;
    const circumference = Math.PI * radius; // Approx 119.38
    const strokeDashoffset = circumference - (circumference * progressPercent) / 100;

    // Generate tick pointers (12 markers or based on totalMonths)
    const ticks = [];
    const maxTicks = Math.min(totalMonths, 12);
    for (let i = 0; i < maxTicks; i++) {
      const angle = 180 - (i * 180) / (maxTicks - 1); // 180 to 0 degrees
      const rad = (angle * Math.PI) / 180;
      const tx = cx + (radius + 6) * Math.cos(rad);
      const ty = cy - (radius + 6) * Math.sin(rad);
      const isReached = i < Math.round((monthsPaid / Math.max(totalMonths, 1)) * maxTicks);
      ticks.push(
        <Circle
          key={i}
          cx={tx}
          cy={ty}
          r={2}
          fill={isReached ? theme.colors.secondary : "rgba(255, 255, 255, 0.3)"}
        />
      );
    }

    const schemeNameDisplay = (params.schemeName || inversement?.schemeName || inversement?.chits?.name || "").toUpperCase();
    const schemeCodeDisplay = params.schemeCode || inversement?.schemeCode || inversement?.chits?.code || "";

    return (
      <View style={styles.heroContainer}>
        <LinearGradient
          colors={theme.colors.gradientPrimary || ["#0b162c", "#16315c", "#d4af37"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={[styles.heroBackground, { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}>
            {/* Left Column: Stats */}
            <View style={{ flex: 1.2, paddingRight: 10 }}>
              <Text style={styles.heroSchemeName} numberOfLines={1}>{schemeNameDisplay}</Text>
              <Text style={[styles.heroSchemeCode, { fontSize: 12, marginBottom: 8 }]}>{schemeCodeDisplay}</Text>
              
              <View style={{ marginBottom: 6 }}>
                <Text style={[styles.heroStatLabel, { fontSize: 10, marginBottom: 2 }]}>{translations.totalInvested}</Text>
                <Text style={styles.heroStatValue}>₹{Number(totalPaidAmount || 0).toLocaleString()}</Text>
              </View>
              
              {isWeightScheme && (
                <View>
                  <Text style={[styles.heroStatLabel, { fontSize: 10, marginBottom: 2 }]}>{accumulatedLabel}</Text>
                  <Text style={[styles.heroStatValue, { fontSize: 16 }]}>
                    {formatGoldWeight(accumulatedWeight)}
                  </Text>
                </View>
              )}

              {hasBonusRewards && (totalRewardsAmount > 0 || totalRewardsGold > 0) && (
                <View style={{ backgroundColor: 'rgba(255, 255, 255, 0.15)', borderRadius: 8, padding: 6, marginTop: 6, borderWidth: 1, borderColor: 'rgba(255, 215, 0, 0.45)' }}>
                  <Text style={{ color: '#FFD700', fontSize: 9.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    {translations.bonusRewards}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <Text style={{ color: '#FFF', fontSize: 12, fontWeight: 'bold' }}>
                      ₹{totalRewardsAmount.toLocaleString()}
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 10 }}>|</Text>
                    <Text style={{ color: '#FFD700', fontSize: 12, fontWeight: 'bold' }}>
                      +{totalRewardsGold.toFixed(3)} g
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {/* Right Column: Speedometer Progress Gauge or Deposit Status */}
            {isDeposit ? (
              <View style={{ flex: 0.8, alignItems: "center", justifyContent: "center" }}>
                <View style={{
                  backgroundColor: "rgba(255, 255, 255, 0.12)",
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: "rgba(255, 215, 0, 0.4)",
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  alignItems: "center",
                  justifyContent: "center",
                }}>
                  <Ionicons name="shield-checkmark" size={24} color="#FFD700" />
                  <Text style={{ color: "#FFF", fontSize: 12, fontWeight: "bold", marginTop: 4, textAlign: "center" }}>
                    {translations.oneTimeDeposit || "One-Time"}
                  </Text>
                  {daysToMaturity !== null && (
                    <Text style={{ color: "#FFD700", fontSize: 10, fontWeight: "700", marginTop: 2, textAlign: "center" }}>
                      {daysToMaturity} {translations.daysRemainingSuffix || "Days Left"}
                    </Text>
                  )}
                </View>
              </View>
            ) : schemesData?.paymentFrequencyName !== "Flexi" && schemesData?.paymentFrequencyName !== "Hybrid" && String(schemesData?.paymentFrequencyName || "").toLowerCase() !== "hybrid" ? (
              <View style={{ flex: 0.8, alignItems: "center", justifyContent: "center" }}>
                <View style={{ width: size, height: size - 10, position: "relative", alignItems: "center", justifyContent: "center" }}>
                  <Svg width={size} height={size}>
                    {/* Background Dial Track */}
                    <Path
                      d={dialPath}
                      fill="none"
                      stroke="rgba(255, 255, 255, 0.15)"
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                    />
                    {/* Active Dial Fill */}
                    <Path
                      d={dialPath}
                      fill="none"
                      stroke={theme.colors.secondary}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                    />
                    {/* Pointer Ticks */}
                    {ticks}
                  </Svg>
                  
                  {/* Central Text overlay */}
                  <View style={{ position: "absolute", bottom: 12, alignItems: "center" }}>
                    <Text style={{ color: "#FFF", fontSize: 14, fontWeight: "800" }}>
                      {monthsPaid}/{totalMonths}
                    </Text>
                    <Text style={{ color: "rgba(255,255,255,0.7)", fontSize: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>
                      {installmentInfo.unitLabel}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}
          </View>
        </LinearGradient>
      </View>
    );
  };

  const renderGiftBanner = () => {
    return <JoiningGiftBanner gift={giftDetails || inversement?.giftDetails || inversement?.gift} />;
  };

  const renderInfoGrid = () => {
    const isFlexiOrHybrid = String(schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "").toLowerCase().includes("flexi") ||
      String(schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "").toLowerCase().includes("hybrid") ||
      String(params.schemeName || inversement?.schemeName || "").toLowerCase().includes("flexi") ||
      String(params.schemeName || inversement?.schemeName || "").toLowerCase().includes("hybrid");

    const schemeTypeDisplay = isDeposit
      ? (translations.oneTimeDeposit || "One-Time Deposit")
      : (isFlexiOrHybrid
          ? (((String(schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "").toLowerCase().includes("hybrid") || String(params.schemeName || inversement?.schemeName || "").toLowerCase().includes("hybrid")) ? "Hybrid" : "Flexi"))
          : (schemesData?.paymentFrequencyName || params.paymentFrequency || inversement?.chits?.paymentFrequency || "Fixed"));

    const getStartDate = () => {
      const rawDate = inversement?.start_date || inversement?.joiningDate || params.joiningDate;
      if (rawDate && rawDate !== "N/A" && rawDate !== "") {
        return formatDate(rawDate);
      }
      return null;
    };

    const rawEmi = params.emiAmount ?? inversement?.chits?.monthlyInstallment ?? inversement?.installmentAmount ?? 0;
    const emiAmount = Number(rawEmi) || 0;
    const dueDateValue = params.dueDate || inversement?.next_due_date || inversement?.nextDueDate;
    const maturityDateValue = params.maturityDate || inversement?.maturity_date || inversement?.maturityDate || "N/A";
    const accNoValue = params.accNo || params.accountNo || inversement?.account_no || inversement?.accountNo || "N/A";

    return (
      <View style={styles.sectionContainer}>
        <Text style={styles.sectionTitle}>{translations.schemeDetails}</Text>
        <View style={styles.gridContainer}>
          {/* Scheme Type */}
          <View style={styles.gridItem}>
            <View style={[styles.gridIcon, { backgroundColor: '#FFF3E0' }]}>
              <Ionicons name="card" size={20} color="#F57C00" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.gridLabel}>{translations.schemeType}</Text>
              <Text style={styles.gridValue} numberOfLines={1}>{schemeTypeDisplay}</Text>
            </View>
          </View>

          {/* Monthly EMI / Deposit Amount */}
          {!isFlexiOrHybrid && (
            <View style={styles.gridItem}>
              <View style={[styles.gridIcon, { backgroundColor: '#E8F5E9' }]}>
                <Ionicons name="cash" size={20} color="#388E3C" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.gridLabel}>{isDeposit ? (translations.depositAmount || "Deposit Amount") : translations.monthlyEMI}</Text>
                <Text style={styles.gridValue} numberOfLines={1}>₹{emiAmount.toLocaleString()}</Text>
              </View>
            </View>
          )}

          {/* Next Due Date - Hide for One-Time deposit schemes */}
          {!isDeposit && dueDateValue && dueDateValue !== "N/A" && dueDateValue !== "" ? (
            <View style={styles.gridItem}>
              <View style={[styles.gridIcon, { backgroundColor: '#E0F7FA' }]}>
                <Ionicons name="time" size={20} color="#00838F" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.gridLabel}>{translations.nextDueDate || "Next Due Date"}</Text>
                <Text style={styles.gridValue} numberOfLines={1}>
                  {formatDate(dueDateValue)}
                </Text>
              </View>
            </View>
          ) : null}

          {/* Start Date */}
          {getStartDate() ? (
            <View style={styles.gridItem}>
              <View style={[styles.gridIcon, { backgroundColor: '#E8F5E9' }]}>
                <Ionicons name="calendar-outline" size={20} color="#2E7D32" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.gridLabel}>{translations.startDate || "Start Date"}</Text>
                <Text style={styles.gridValue} numberOfLines={1}>{getStartDate()}</Text>
              </View>
            </View>
          ) : null}

          {/* Maturity Date */}
          <View style={styles.gridItem}>
            <View style={[styles.gridIcon, { backgroundColor: '#FFEBEE' }]}>
              <Ionicons name="calendar" size={20} color="#D32F2F" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.gridLabel}>{translations.maturityDate}</Text>
              <Text style={styles.gridValue} numberOfLines={1}>{maturityDateValue}</Text>
            </View>
          </View>

          {/* Account Number */}
          <View style={[styles.gridItem, { width: "100%" }]}>
            <View style={[styles.gridIcon, { backgroundColor: '#F3E5F5' }]}>
              <Ionicons name="bookmark" size={20} color="#7B1FA2" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.gridLabel}>{translations.accountNo}</Text>
              <Text style={styles.gridValue} numberOfLines={1}>{accNoValue}</Text>
            </View>
          </View>

          {/* Rewards (Only if total rewards > 0) */}
          {onlyTotalRewards > 0 && (
            <View style={styles.gridItem}>
              <View style={[styles.gridIcon, { backgroundColor: '#FFF8E1' }]}>
                <Ionicons name="trophy" size={20} color="#FFD700" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.gridLabel}>{translations.rewards}</Text>
                <Text style={styles.gridValue} numberOfLines={1}>₹{Number(onlyTotalRewards).toLocaleString()}</Text>
              </View>
            </View>
          )}
        </View>
      </View>
    );
  };

  const renderMissedPaymentsSection = () => {
    if (!isFixed || isSchemeMatured || missedPaymentSummary.totalPendingCount === 0) {
      return null;
    }

    const unitSingular =
      installmentInfo.frequencyType === "daily"
        ? t("day")
        : installmentInfo.frequencyType === "weekly"
        ? t("week")
        : t("month");
    const unitPlural =
      installmentInfo.frequencyType === "daily"
        ? t("days")
        : installmentInfo.frequencyType === "weekly"
        ? t("weeks")
        : t("months");

    const selectedSet = new Set(selectedPayments.map((p) => p.monthNumber));
    const enabledItems = missedPaymentSummary.items.filter((i) => i.isAllowed);
    const nextSequentialItem = enabledItems.find((i) => !selectedSet.has(i.monthNumber));

    return (
      <View style={styles.missedSectionCard}>
        <View style={styles.missedHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.missedSectionTitle}>
              {t("missedPendingPayments")} ({missedPaymentSummary.totalPendingCount})
            </Text>
            {missedPaymentSummary.allowedLimit !== null && (
              <Text style={styles.missedLimitSubtext}>
                {t("allowedWindowLast", {
                  limit: missedPaymentSummary.allowedLimit,
                  unit: unitPlural,
                })}
              </Text>
            )}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {selectedPayments.length > 0 && (
              <TouchableOpacity
                onPress={handleUnselectAll}
                style={styles.missedClearBtn}
                activeOpacity={0.7}
              >
                <Text style={styles.missedClearBtnText}>{t("clear")}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={handlePayAllPress}
              style={[
                styles.payAllBtn,
                missedPaymentSummary.allowedCount === 0 && styles.payAllBtnDisabled,
              ]}
              disabled={missedPaymentSummary.allowedCount === 0 || isLoading}
              activeOpacity={0.8}
            >
              <Text style={styles.payAllBtnText}>{t("payAll")}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Summary Pills (Tappable Allowed vs Unallowed/Locked Filter) */}
        <View style={styles.missedPillsRow}>
          <View style={[styles.missedPill, { backgroundColor: "#FEF3C7" }]}>
            <Text style={[styles.missedPillText, { color: "#92400E" }]}>
              {t("pending")}: {missedPaymentSummary.totalPendingCount}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setShowLockedDates(false)}
            activeOpacity={0.75}
            style={[
              styles.missedPill,
              { backgroundColor: "#DCFCE7" },
              !showLockedDates && { borderWidth: 1.5, borderColor: "#166534" },
            ]}
          >
            <Text style={[styles.missedPillText, { color: "#166534" }]}>
              {t("allowedLabel")}: {missedPaymentSummary.allowedCount}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowLockedDates((prev) => !prev)}
            activeOpacity={0.75}
            disabled={missedPaymentSummary.unallowedCount === 0}
            style={[
              styles.missedPill,
              { backgroundColor: "#FEE2E2", flexDirection: "row", alignItems: "center", gap: 4 },
              showLockedDates && { borderWidth: 1.5, borderColor: "#991B1B" },
            ]}
          >
            <Ionicons name="lock-closed" size={11} color="#991B1B" />
            <Text style={[styles.missedPillText, { color: "#991B1B" }]}>
              {t("unallowedLabel")}: {missedPaymentSummary.unallowedCount}
            </Text>
          </TouchableOpacity>
        </View>

        {missedSelectionHint && (
          <View style={styles.missedHintBanner}>
            <Ionicons name="information-circle-outline" size={16} color="#92400E" />
            <Text style={styles.missedHintText}>{missedSelectionHint}</Text>
          </View>
        )}

        {/* Allowed / Payable Missed Installment Rows (Shown when !showLockedDates) */}
        {!showLockedDates && (
          <View style={{ gap: 8, marginTop: 10 }}>
            {missedPaymentSummary.items
              .filter((item) => item.isAllowed)
              .map((item) => {
                const isChecked = selectedSet.has(item.monthNumber);

                return (
                  <TouchableOpacity
                    key={`missed-${item.monthNumber}`}
                    style={[
                      styles.missedRow,
                      isChecked && styles.missedRowSelected,
                    ]}
                    onPress={() => handleSelectPayment(item)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.missedCheckboxWrap}>
                      <View
                        style={[
                          styles.missedCheckbox,
                          isChecked && styles.missedCheckboxChecked,
                        ]}
                      >
                        {isChecked && <Ionicons name="checkmark" size={14} color="#FFF" />}
                      </View>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={styles.missedRowTitle}>
                        {unitSingular} {item.labelNumber}
                      </Text>
                      {item.dueDate ? (
                        <Text style={styles.missedRowDate}>
                          {t("due")}: {formatDate(item.dueDate)}
                        </Text>
                      ) : null}
                    </View>

                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      <Text style={styles.missedRowAmount}>
                        ₹{Number(item.amount).toLocaleString("en-IN")}
                      </Text>
                      <View style={[styles.missedStatusBadge, { backgroundColor: "#FEF3C7" }]}>
                        <Text style={[styles.missedStatusBadgeText, { color: "#92400E" }]}>
                          {t("pending")}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
          </View>
        )}

        {/* Include Today's Payment Checkbox (Only enabled when ALL allowed missed installments are selected) */}
        {missedPaymentSummary.allowedCount > 0 && (
          <TouchableOpacity
            style={[
              styles.includeTodayBox,
              selectedPayments.length < missedPaymentSummary.allowedCount && { opacity: 0.55 },
            ]}
            disabled={selectedPayments.length < missedPaymentSummary.allowedCount}
            onPress={() => setIncludeTodayWithMissed((prev) => !prev)}
            activeOpacity={0.75}
          >
            <View
              style={[
                styles.missedCheckbox,
                includeTodayWithMissed && { backgroundColor: "#15803D", borderColor: "#15803D" },
              ]}
            >
              {includeTodayWithMissed && <Ionicons name="checkmark" size={14} color="#FFF" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.includeTodayTitle}>
                Include {installmentInfo.frequencyType === "daily" ? "Today's" : installmentInfo.frequencyType === "weekly" ? "This Week's" : "This Month's"} Payment
              </Text>
              <Text style={styles.includeTodaySub}>
                {selectedPayments.length < missedPaymentSummary.allowedCount
                  ? `Select all ${missedPaymentSummary.allowedCount} allowed missed installments above to include today's payment.`
                  : `Adds 1 current installment (+₹${Number(missedApiData?.installmentAmount ?? (Number(selectedPayments[0]?.amount) > 0 ? selectedPayments[0].amount : null) ?? params.emiAmount ?? inversement?.installmentAmount ?? 0).toLocaleString("en-IN")})`}
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Toggle Switch for Unallowed / Locked Dates */}
        {missedPaymentSummary.unallowedCount > 0 && (
          <View style={styles.lockedToggleContainer}>
            <View style={styles.lockedToggleRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                <Ionicons name="lock-closed" size={15} color="#991B1B" />
                <Text style={styles.lockedToggleLabel}>
                  Show Unallowed / Locked Dates ({missedPaymentSummary.unallowedCount})
                </Text>
              </View>
              <Switch
                value={showLockedDates}
                onValueChange={setShowLockedDates}
                trackColor={{ false: "#E5E7EB", true: "#FCA5A5" }}
                thumbColor={showLockedDates ? "#DC2626" : "#9CA3AF"}
              />
            </View>
            {showLockedDates && (
              <View style={{ gap: 6, marginTop: 8 }}>
                {missedPaymentSummary.items
                  .filter((item) => !item.isAllowed)
                  .map((item) => (
                    <View
                      key={`locked-${item.monthNumber}`}
                      style={[styles.missedRow, styles.missedRowDisabled]}
                    >
                      <View style={styles.missedCheckboxWrap}>
                        <View style={[styles.missedCheckbox, styles.missedCheckboxDisabled]}>
                          <Ionicons name="lock-closed" size={12} color="#9CA3AF" />
                        </View>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.missedRowTitle, styles.missedRowTextDisabled]}>
                          {unitSingular} {item.labelNumber}
                        </Text>
                        {item.dueDate ? (
                          <Text style={styles.missedRowDate}>
                            {t("due")}: {formatDate(item.dueDate)}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        <Text style={[styles.missedRowAmount, styles.missedRowTextDisabled]}>
                          ₹{Number(item.amount).toLocaleString("en-IN")}
                        </Text>
                        <View style={[styles.missedStatusBadge, { backgroundColor: "#FEE2E2" }]}>
                          <Text style={[styles.missedStatusBadgeText, { color: "#991B1B" }]}>
                            {t("notAllowed")}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  const renderTransactionHistory = () => {
    const displayList = showAllTransactions
      ? filteredHistory
      : filteredHistory.slice(0, 20);

    return (
      <View style={[styles.sectionContainer, { marginBottom: 120 }]}>
        {/* Header with View All toggle */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>{translations.transactionHistory} ({paymentHistrory.length})</Text>
          {filteredHistory.length > 20 && (
            <TouchableOpacity onPress={() => setShowAllTransactions(!showAllTransactions)}>
              <Text style={styles.viewAllText}>
                {showAllTransactions ? (translations.showLess || "Show Less") : translations.viewAll}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Search Bar */}
        <View style={styles.searchBarContainer}>
          <Ionicons name="search-outline" size={18} color="#888" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder={translations.searchTxnPlaceholder || "Search by ID, amount, or mode..."}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor="#888"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color="#888" style={styles.searchClearIcon} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Chips - Hidden as we only show success payments, kept code for future usage */}
        {/* <View style={styles.filterContainer}>
          {(["ALL", "SUCCESS", "PENDING", "FAILED"] as const).map((filter) => {
            const isActive = statusFilter === filter;
            return (
              <TouchableOpacity
                key={filter}
                style={[
                  styles.filterChip,
                  isActive && styles.activeFilterChip
                ]}
                onPress={() => setStatusFilter(filter)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    isActive && styles.activeFilterChipText
                  ]}
                >
                  {filter === "ALL" 
                    ? "All" 
                    : filter === "SUCCESS" 
                    ? "Success" 
                    : filter === "PENDING" 
                    ? "Pending" 
                    : "Failed"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View> */}

        {/* Transaction Cards List (Monthly) OR Month-wise Collapsed Accordion Cards + Table (Daily/Weekly) */}
        {filteredHistory.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="receipt-outline" size={48} color="#CCC" />
            <Text style={styles.emptyStateText}>
              {searchQuery || statusFilter !== "ALL"
                ? "No transactions match your search/filters"
                : translations.noTransactionsFound}
            </Text>
          </View>
        ) : isDailyOrWeeklyHistory ? (
          <View style={{ gap: 10 }}>
            {groupedHistoryMonths.map((grp) => {
              const isExpanded = Boolean(expandedMonths[grp.key]);
              return (
                <View key={grp.key} style={styles.monthAccordionCard}>
                  <TouchableOpacity
                    style={styles.monthAccordionHeader}
                    onPress={() =>
                      setExpandedMonths((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                    }
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.monthAccordionTitle}>{grp.label}</Text>
                      <Text style={styles.monthAccordionSub}>
                        {grp.items.length} payment{grp.items.length > 1 ? "s" : ""} • Total ₹{grp.totalAmount.toLocaleString("en-IN")}
                      </Text>
                    </View>
                    <View style={styles.monthTotalBadge}>
                      <Text style={styles.monthTotalBadgeText}>
                        ₹{grp.totalAmount.toLocaleString("en-IN")}
                      </Text>
                      <Ionicons
                        name={isExpanded ? "chevron-up" : "chevron-down"}
                        size={18}
                        color={theme.colors.primary}
                      />
                    </View>
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={styles.txTableContainer}>
                      <View style={styles.txTableHeader}>
                        <Text style={[styles.txTableHeaderText, { width: 52 }]}>Inst #</Text>
                        <Text style={[styles.txTableHeaderText, { flex: 1 }]}>Date</Text>
                        <Text style={[styles.txTableHeaderText, { width: 76, textAlign: "right" }]}>Amount</Text>
                        <Text style={[styles.txTableHeaderText, { width: 60, textAlign: "center" }]}>View</Text>
                      </View>
                      {grp.items.map((txn: any, idx) => {
                        const instStart = Number(txn.installmentStart || txn.monthNumber || idx + 1);
                        const instEnd = Number(txn.installmentEnd || instStart);
                        const instCount = Number(txn.installmentCount || 1);
                        const missedDates: string[] = Array.isArray(txn.missedDates) ? txn.missedDates : [];
                        const instLabel = instCount > 1 ? `#${instStart}-${instEnd}` : `#${instStart}`;
                        return (
                          <TouchableOpacity
                            key={txn.transactionId || `${grp.key}-${idx}`}
                            style={[
                              styles.txTableRow,
                              idx % 2 === 1 && { backgroundColor: "#F9FAFB" },
                            ]}
                            onPress={() => setSelectedTransaction(txn)}
                            activeOpacity={0.7}
                          >
                            <View style={{ width: 52 }}>
                              <Text style={[styles.txTableCell, { fontWeight: "700" }]}>{instLabel}</Text>
                              {instCount > 1 && (
                                <Text style={{ fontSize: 9.5, color: "#B45309", fontWeight: "700" }}>
                                  {instCount}x
                                </Text>
                              )}
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.txTableCell}>{formatDate(txn.paymentDate)}</Text>
                              {missedDates.length > 0 && (
                                <Text style={{ fontSize: 10, color: "#6B7280", marginTop: 2 }} numberOfLines={1}>
                                  Missed: {missedDates.slice(0, 2).map((d) => formatDate(d)).join(", ")}
                                  {missedDates.length > 2 ? ` +${missedDates.length - 2}` : ""}
                                </Text>
                              )}
                            </View>
                            <Text style={[styles.txTableCell, { width: 76, textAlign: "right", fontWeight: "700", color: "#15803D" }]}>
                              ₹{Number(txn.amountPaid || 0).toLocaleString("en-IN")}
                            </Text>
                            <View style={{ width: 60, flexDirection: "row", justifyContent: "center", gap: 10 }}>
                              <Ionicons name="eye-outline" size={18} color={theme.colors.primary} />
                              <Ionicons name="download-outline" size={18} color="#B45309" />
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ) : (
          displayList.map((txn, index) => {
            const statusConfig = getStatusColor(txn.status);
            return (
              <TouchableOpacity
                key={txn.transactionId || index}
                style={[styles.transactionCard, { borderLeftColor: statusConfig.text }]}
                onPress={() => setSelectedTransaction(txn)}
                activeOpacity={0.7}
              >
                {/* Left status icon */}
                <View style={[styles.statusIconContainer, { backgroundColor: statusConfig.bg }]}>
                  {(() => {
                    const s = (txn.status || "Success").toUpperCase();
                    const isSuccess = s === "SUCCESS" || s === "ACTIVE" || s === "COMPLETED";
                    const seqNum = isSuccess
                      ? chronologicalPayments.findIndex(p => p.paymentId === txn.paymentId || (p.transactionId && p.transactionId === txn.transactionId)) + 1
                      : 0;
                    return seqNum > 0 ? (
                      <Text style={{ color: statusConfig.text, fontWeight: "bold", fontSize: 15 }}>
                        {seqNum}
                      </Text>
                    ) : (
                      <Ionicons name={statusConfig.icon as any} size={20} color={statusConfig.text} />
                    );
                  })()}
                </View>

                {/* Transaction Info */}
                <View style={styles.transactionContent}>
                  <View style={styles.transactionHeader}>
                    <View>
                      <Text style={styles.transactionDate}>
                        {formatDate(txn.paymentDate)}
                      </Text>
                      <View style={styles.metaRow}>
                        <Text style={styles.transactionMode}>{(txn.paymentMode || "NB").toUpperCase()}</Text>
                        {(() => {
                          const txnRate = isSilver
                            ? (txn.silver_rate || txn.silverRate || txn.current_silverrate || txn.rate)
                            : (txn.gold_rate || txn.goldRate || txn.current_goldrate || txn.rate);
                          const txnWeight = isSilver
                            ? (txn.silver_weight || txn.silverWeight || txn.weight || (Number(txnRate) > 0 && Number(txn.amountPaid) > 0 ? (Number(txn.amountPaid) / Number(txnRate)).toFixed(3) : null))
                            : (txn.gold_weight || txn.goldWeight || txn.weight || (Number(txnRate) > 0 && Number(txn.amountPaid) > 0 ? (Number(txn.amountPaid) / Number(txnRate)).toFixed(3) : null));
                          return (
                            <>
                              {txnRate ? (
                                <Text style={styles.transactionRate}> • ₹{Number(txnRate).toLocaleString()}/g</Text>
                              ) : null}
                              {txnWeight && Number(txnWeight) > 0 ? (
                                <Text style={styles.transactionRate}> • {Number(txnWeight).toFixed(3)}g</Text>
                              ) : null}
                            </>
                          );
                        })()}
                      </View>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.transactionAmount}>₹{Number(txn.amountPaid).toLocaleString()}</Text>
                      <View style={[styles.statusMiniBadge, { backgroundColor: statusConfig.bg }]}>
                        <Text style={[styles.statusMiniBadgeText, { color: statusConfig.text }]}>
                          {txn.status || "Success"}
                        </Text>
                      </View>
                    </View>
                  </View>
                  {(() => {
                    const rAmt = Number((txn as any).rewardAmount || txn.rewardsList?.amount || 0);
                    const rGold = Number((txn as any).rewardGoldGrams || txn.rewardsList?.gold_grams || 0);
                    if (rAmt > 0 || rGold > 0) {
                      return (
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FBF5E8', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginTop: 6, borderWidth: 0.5, borderColor: '#F2D492' }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Ionicons name="gift-outline" size={13} color="#B8860B" />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#B8860B' }}>{translations.bonusRewards}</Text>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {rAmt > 0 && <Text style={{ fontSize: 11, fontWeight: '700', color: '#2E7D32' }}>+₹{rAmt.toLocaleString()}</Text>}
                            {rGold > 0 && <Text style={{ fontSize: 11, fontWeight: '700', color: '#B8860B' }}>({rGold.toFixed(3)} g)</Text>}
                          </View>
                        </View>
                      );
                    }
                    return null;
                  })()}
                  <View style={styles.transactionDivider} />
                  <View style={styles.transactionFooter}>
                    <Text style={styles.transactionId}>ID: {txn.transactionId}</Text>
                    <TouchableOpacity onPress={() => setSelectedTransaction(txn)} style={styles.receiptButton}>
                      <Ionicons name="download-outline" size={16} color={theme.colors.textDark} />
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={theme.colors.quaternary || '#F2E6D2'} />
      {/* Header Container that includes the top safe area with quaternary color */}
      <View style={{ backgroundColor: theme.colors.quaternary || '#F2E6D2', zIndex: 10 }}>
        <SafeAreaView edges={['top']} style={{ backgroundColor: 'transparent' }}>
          <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? 0 : 8 }]}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={theme.colors.textDark || "#850111"} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{translations.schemeDetails}</Text>
            <View style={{ width: 40 }} />
          </View>
        </SafeAreaView>
      </View>

      <SafeAreaView style={styles.safeArea} edges={['left', 'right']}>

        {loading ? (
          <SkeletonSavingsDetailPage />
        ) : (
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {renderHeroCard()}
            {isVisible('showGifts') && renderGiftBanner()}
            {renderInfoGrid()}
            {renderMissedPaymentsSection()}
            {renderTransactionHistory()}
            <View style={{ height: bottomPadding + 60 }} />
          </ScrollView>
        )}

        {/* Floating Bottom Bar for Payment / Status */}
        <View style={[styles.bottomBar, { paddingBottom: bottom || 20 }]}>
          {isSchemeMatured ? (
            <View style={styles.maturedBottomContainer}>
              <View style={styles.maturedHeaderRow}>
                <View style={styles.maturedBadge}>
                  <Ionicons name="ribbon" size={16} color="#B8860B" />
                  <Text style={styles.maturedBadgeText}>
                    {translations.schemeMatured || "Scheme Matured"}
                  </Text>
                </View>
                {giftDetails && giftDetails.status !== 'DELIVERED' && (
                  <TouchableOpacity
                    style={styles.collectGiftBtn}
                    onPress={() => router.push('/(app)/gifts' as any)}
                  >
                    <Text style={{ fontSize: 13 }}>🎁</Text>
                    <Text style={styles.collectGiftBtnText}>
                      {translations.collectGiftAtStore || "Gift Ready"}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.maturedSubText} numberOfLines={2}>
                {translations.maturedCongratulations || "Congratulations! Your scheme has successfully matured. Visit our nearest branch showroom to purchase your favourite jewellery."}
              </Text>
              <TouchableOpacity
                style={styles.redeemStoreBtn}
                activeOpacity={0.85}
                onPress={() => {
                  Linking.openURL("tel:+918754842999").catch(() => {});
                }}
              >
                <Ionicons name="storefront" size={18} color="#FFF" />
                <Text style={styles.redeemStoreBtnText}>
                  {translations.redeemAtStore || "Redeem Jewellery at Showroom"}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (isDeposit && isDepositPaymentCompleted) ? (
            <View style={styles.depositCompletedBottomContainer}>
              <View style={styles.depositHeaderRow}>
                <View style={styles.depositCompletedBadge}>
                  <Ionicons name="shield-checkmark" size={16} color="#1B5E20" />
                  <Text style={styles.depositCompletedBadgeText}>
                    {translations.oneTimeDepositCompleted || "One-Time Deposit Completed"}
                  </Text>
                </View>
                {daysToMaturity !== null && (
                  <View style={styles.daysRemainingBadge}>
                    <Ionicons name="hourglass-outline" size={13} color="#B45309" />
                    <Text style={styles.daysRemainingBadgeText}>
                      {daysToMaturity} {translations.daysRemainingSuffix || "Days to Maturity"}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.depositCompletedSubText} numberOfLines={2}>
                {translations.depositActiveDesc
                  ? translations.depositActiveDesc.replace("{{date}}", maturityDateValue)
                  : `Your single-time deposit has been paid successfully. Your investment is active and will mature on ${maturityDateValue}.`}
              </Text>
              <View style={styles.depositInfoPillRow}>
                <View style={styles.depositInfoPill}>
                  <Ionicons name="wallet-outline" size={13} color="#4B5563" />
                  <Text style={styles.depositInfoPillText}>
                    {translations.depositAmount || "Deposit"}: ₹{Number(totalPaidAmount || 0).toLocaleString()}
                  </Text>
                </View>
                <View style={styles.depositInfoPill}>
                  <Ionicons name="calendar-outline" size={13} color="#4B5563" />
                  <Text style={styles.depositInfoPillText}>
                    {translations.maturityDate || "Matures"}: {maturityDateValue}
                  </Text>
                </View>
              </View>
            </View>
          ) : selectedPayments.length > 0 ? (
            <TouchableOpacity
              style={[styles.payButton, isLoading && styles.payButtonDisabled]}
              onPress={() => handleBulkPayment()}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <Text style={styles.payButtonText}>
                    {translations.paySelected || "Pay Selected"} ({selectedPayments.length}) • ₹
                    {totalSelectedAmount.toLocaleString("en-IN")}
                  </Text>
                  <Ionicons name="arrow-forward" size={20} color="#FFF" />
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.payButton, isLoading && styles.payButtonDisabled]}
              onPress={PaymentNow}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <Text style={styles.payButtonText}>{translations.payNow}</Text>
                  <Ionicons name="arrow-forward" size={20} color="#FFF" />
                </>
              )}
            </TouchableOpacity>
          )}
        </View>

      </SafeAreaView>

      <CustomAlert
        visible={alertVisible}
        type={alertType}
        message={alertMessage}
        onClose={() => setAlertVisible(false)}
      />

      {/* Pay All Summary Modal */}
      <Modal
        visible={showPayAllModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPayAllModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t("payAllMissedPayments")}</Text>
              <TouchableOpacity onPress={() => setShowPayAllModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            <View style={styles.modalBody}>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>{t("totalPending")}</Text>
                <Text style={styles.receiptValue}>{missedPaymentSummary.totalPendingCount}</Text>
              </View>
              {missedPaymentSummary.allowedLimit !== null && (
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>{t("allowedWindow")}</Text>
                  <Text style={styles.receiptValue}>
                    {t("lastUnit", {
                      limit: missedPaymentSummary.allowedLimit,
                      unit:
                        installmentInfo.frequencyType === "daily"
                          ? t("days")
                          : installmentInfo.frequencyType === "weekly"
                          ? t("weeks")
                          : t("months"),
                    })}
                  </Text>
                </View>
              )}
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>{t("allowedToPay")}</Text>
                <Text style={[styles.receiptValue, { color: "#166534" }]}>
                  {missedPaymentSummary.allowedCount}
                </Text>
              </View>
              <View style={styles.receiptRow}>
                <Text style={styles.receiptLabel}>{t("unallowedExpired")}</Text>
                <Text style={[styles.receiptValue, { color: "#991B1B" }]}>
                  {missedPaymentSummary.unallowedCount}
                </Text>
              </View>
              <View style={[styles.receiptRow, { borderTopWidth: 1, borderTopColor: "#EEE", paddingTop: 12, marginTop: 4 }]}>
                <Text style={[styles.receiptLabel, { fontWeight: "700", color: "#111827" }]}>{t("totalPayable")}</Text>
                <Text style={[styles.receiptValue, { fontSize: 16, fontWeight: "700", color: theme.colors.primary }]}>
                  ₹{missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN")}
                </Text>
              </View>

              <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
                <TouchableOpacity
                  style={[styles.missedClearBtn, { flex: 1, paddingVertical: 12, alignItems: "center" }]}
                  onPress={() => setShowPayAllModal(false)}
                >
                  <Text style={[styles.missedClearBtnText, { fontSize: 14 }]}>{t("cancel")}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.payAllBtn, { flex: 2, paddingVertical: 12, alignItems: "center" }, missedPaymentSummary.allowedCount === 0 && styles.payAllBtnDisabled]}
                  disabled={missedPaymentSummary.allowedCount === 0 || isLoading}
                  onPress={() => {
                    const allowed = missedPaymentSummary.items.filter((i) => i.isAllowed);
                    setShowPayAllModal(false);
                    handleBulkPayment(allowed);
                  }}
                >
                  <Text style={[styles.payAllBtnText, { fontSize: 14 }]}>
                    {t("proceedToPayAmount", {
                      amount: missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN"),
                    })}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Pay Now Choice Modal when missed payments exist */}
      <Modal
        visible={showPayChoiceModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPayChoiceModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t("pendingMissedPayments")}</Text>
              <TouchableOpacity onPress={() => setShowPayChoiceModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            <View style={styles.modalBody}>
              <Text style={{ fontSize: 13, color: "#4B5563", marginBottom: 14, lineHeight: 19 }}>
                {t("missedPayChoiceDesc", {
                  count: missedPaymentSummary.allowedCount,
                  unit:
                    installmentInfo.frequencyType === "daily"
                      ? t("dayUnit")
                      : installmentInfo.frequencyType === "weekly"
                      ? t("weekUnit")
                      : t("monthUnit"),
                  amount: missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN"),
                })}
              </Text>

              <TouchableOpacity
                style={[styles.payAllBtn, { paddingVertical: 13, alignItems: "center", marginBottom: 10 }]}
                onPress={() => {
                  const allowed = missedPaymentSummary.items.filter((i) => i.isAllowed);
                  setShowPayChoiceModal(false);
                  handleBulkPayment(allowed);
                }}
              >
                <Text style={[styles.payAllBtnText, { fontSize: 14 }]}>
                  {t("payFullMissed", {
                    count: missedPaymentSummary.allowedCount,
                    amount: missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN"),
                  })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={{ paddingVertical: 10, alignItems: "center" }}
                onPress={() => setShowPayChoiceModal(false)}
              >
                <Text style={{ fontSize: 13, color: theme.colors.primary, fontWeight: "700" }}>
                  {t("cancelSelectManually")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Transaction Modal (Optional if you want to show detailed receipt view on tap) */}
      {selectedTransaction && (
        <Modal
          visible={!!selectedTransaction}
          transparent
          animationType="slide"
          onRequestClose={() => setSelectedTransaction(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={styles.modalTitle}>{translations.transactionDetails || "Transaction Details"}</Text>
                  <View style={{ backgroundColor: '#E8F5E9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                    <Text style={{ color: '#2E7D32', fontSize: 12, fontWeight: 'bold' }}>SUCCESS</Text>
                  </View>
                </View>
                <TouchableOpacity onPress={() => setSelectedTransaction(null)}>
                  <Ionicons name="close" size={24} color="#333" />
                </TouchableOpacity>
              </View>
              <View style={styles.modalBody}>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Transaction ID</Text>
                  <Text style={styles.receiptValue}>{selectedTransaction.transactionId}</Text>
                </View>
                {(() => {
                  const stx: any = selectedTransaction;
                  const instStart = Number(stx.installmentStart || stx.monthNumber || 0);
                  const instEnd = Number(stx.installmentEnd || instStart);
                  const instCount = Number(stx.installmentCount || 1);
                  const missedDates: string[] = Array.isArray(stx.missedDates) ? stx.missedDates : [];
                  const incToday = Boolean(stx.includeToday);
                  const freqWord =
                    installmentInfo.frequencyType === "daily"
                      ? "Day"
                      : installmentInfo.frequencyType === "weekly"
                      ? "Week"
                      : "Month";
                  return (
                    <>
                      {instStart > 0 && (
                        <View style={styles.receiptRow}>
                          <Text style={styles.receiptLabel}>Installment ({freqWord})</Text>
                          <Text style={styles.receiptValue}>
                            {instCount > 1
                              ? `#${instStart} – #${instEnd} (${instCount} Installments)`
                              : `${freqWord} #${instStart}`}
                          </Text>
                        </View>
                      )}
                      {missedDates.length > 0 && (
                        <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#F3F4F6" }}>
                          <Text style={[styles.receiptLabel, { marginBottom: 6 }]}>
                            Paid Missed Dates ({missedDates.length}){incToday ? " + Today" : ""}
                          </Text>
                          <ScrollView style={{ maxHeight: 110 }} nestedScrollEnabled>
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                              {missedDates.map((dStr, i) => (
                                <View
                                  key={`${dStr}-${i}`}
                                  style={{
                                    backgroundColor: "#FEF3C7",
                                    borderWidth: 1,
                                    borderColor: "#FDE68A",
                                    borderRadius: 6,
                                    paddingHorizontal: 8,
                                    paddingVertical: 3,
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: "700", color: "#92400E" }}>
                                    {formatDate(dStr)}
                                  </Text>
                                </View>
                              ))}
                              {incToday && (
                                <View
                                  style={{
                                    backgroundColor: "#DCFCE7",
                                    borderWidth: 1,
                                    borderColor: "#86EFAC",
                                    borderRadius: 6,
                                    paddingHorizontal: 8,
                                    paddingVertical: 3,
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: "700", color: "#166534" }}>
                                    + Today
                                  </Text>
                                </View>
                              )}
                            </View>
                          </ScrollView>
                        </View>
                      )}
                    </>
                  );
                })()}
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Date</Text>
                  <Text style={styles.receiptValue}>
                    {formatDateTime(selectedTransaction.paymentDate)}
                  </Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Amount</Text>
                  <Text style={styles.receiptValueHighlight}>₹{Number(selectedTransaction.amountPaid).toLocaleString()}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Payment Mode</Text>
                  <Text style={styles.receiptValue}>
                    {(selectedTransaction.paymentMode || "NB").toUpperCase()}
                    {selectedTransaction.paymentModeType ? ` (${selectedTransaction.paymentModeType.toUpperCase()})` : ""}
                  </Text>
                </View>
                {selectedTransaction.orderId && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Order ID</Text>
                    <Text style={styles.receiptValue}>{selectedTransaction.orderId}</Text>
                  </View>
                )}
                {selectedTransaction.utrReference && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>UTR Reference</Text>
                    <Text style={styles.receiptValue}>{selectedTransaction.utrReference}</Text>
                  </View>
                )}
                {isWeightScheme && (displayGoldRate > 0 || displayGoldWeight > 0) && (
                  <>
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptLabel}>{weightLabel}</Text>
                      <Text style={styles.receiptValue}>
                        {displayGoldWeight.toFixed(3)} g
                      </Text>
                    </View>
                    {displayGoldRate > 0 && (
                      <View style={styles.receiptRow}>
                        <Text style={styles.receiptLabel}>{rateLabel}</Text>
                        <Text style={styles.receiptValue}>₹{displayGoldRate.toLocaleString()}/g</Text>
                      </View>
                    )}
                  </>
                )}
                {(() => {
                  const rAmt = Number((selectedTransaction as any).rewardAmount || selectedTransaction.rewardsList?.amount || 0);
                  const rGold = Number((selectedTransaction as any).rewardGoldGrams || selectedTransaction.rewardsList?.gold_grams || 0);
                  if (rAmt > 0 || rGold > 0) {
                    return (
                      <>
                        <View style={styles.receiptRow}>
                          <Text style={styles.receiptLabel}>Bonus Reward Amount</Text>
                          <Text style={[styles.receiptValue, { color: '#2E7D32', fontWeight: 'bold' }]}>+₹{rAmt.toLocaleString()}</Text>
                        </View>
                        <View style={styles.receiptRow}>
                          <Text style={styles.receiptLabel}>Bonus Reward Gold</Text>
                          <Text style={[styles.receiptValue, { color: '#B8860B', fontWeight: 'bold' }]}>+{rGold.toFixed(3)} g</Text>
                        </View>
                      </>
                    );
                  }
                  return null;
                })()}
              </View>

              <View style={styles.modalActionRow}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.downloadBtn]}
                  onPress={() => handleDownloadReceipt(selectedTransaction, inversement)}
                >
                  <Ionicons name="download-outline" size={18} color={theme.colors.textDark} style={{ marginRight: 6 }} />
                  <Text style={styles.downloadBtnText}>Download</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButton, styles.shareBtn]}
                  onPress={() => handleShareReceipt(selectedTransaction, inversement)}
                >
                  <Ionicons name="share-social-outline" size={18} color="white" style={{ marginRight: 6 }} />
                  <Text style={styles.shareBtnText}>Share</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

    </View>
  );
};

function getStyles(theme: any) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8F9FA",
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: theme.colors.quaternary || '#F2E6D2',
    zIndex: 10,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.textDark,
  },
  backButton: {
    padding: 8,
    marginLeft: -8,
  },
  scrollContent: {
    paddingBottom: 20,
  },
  // Hero Card Styles
  heroContainer: {
    paddingHorizontal: 20,
    marginBottom: 25,
    marginTop: 10,
  },
  heroCard: {
    borderRadius: 24,
    padding: 2, // Gradient border effect if needed, otherwise padding for inner content
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 10,
    overflow: 'hidden',
  },
  heroBackground: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  heroSchemeName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFF',
    marginBottom: 2,
  },
  heroSchemeCode: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.7)',
  },
  heroStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  heroStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4CAF50',
    marginRight: 6,
  },
  heroStatusText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  heroStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  heroStatItem: {
    flex: 1,
  },
  heroStatLabel: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.7)',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  heroStatValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFF',
  },
  progressContainer: {
    marginTop: 5,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  progressLabelText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
  },
  progressValueText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  progressBarBg: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.secondary,
    borderRadius: 3,
  },

  // Section Styles
  sectionContainer: {
    paddingHorizontal: 20,
    marginBottom: 25,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.textDark || '#1A1A1A',
    marginBottom: 15,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 0,
  },
  viewAllText: {
    color: theme.colors.textDark,
    fontWeight: '600',
    fontSize: 14,
  },

  // Grid Styles
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.white,
    borderRadius: 20,
    padding: 15,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  gridItem: {
    width: '48%', // 2 columns
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  gridIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  gridLabel: {
    fontSize: 12,
    color: '#888',
    marginBottom: 2,
  },
  gridValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },

  // Search bar styles
  searchBarContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.white,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#E0E0E0",
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: "100%",
    fontSize: 14,
    color: "#333",
    padding: 0,
  },
  searchClearIcon: {
    marginLeft: 8,
  },

  // Filter chips styles
  filterContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 16,
    gap: 8,
  },
  filterChip: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.backgroundSecondary,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E0E0E0",
  },
  activeFilterChip: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterChipText: {
    fontSize: 12,
    color: "#666",
    fontWeight: "600",
  },
  activeFilterChipText: {
    color: "#FFF",
    fontWeight: "700",
  },

  // New transaction card styles
  transactionCard: {
    flexDirection: "row",
    backgroundColor: theme.colors.white,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderLeftWidth: 4,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  statusIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  transactionContent: {
    flex: 1,
  },
  transactionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  transactionDate: {
    fontSize: 14,
    fontWeight: "700",
    color: "#1A1A1A",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  transactionMode: {
    fontSize: 11,
    fontWeight: "600",
    color: "#777",
    backgroundColor: theme.colors.backgroundSecondary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  transactionRate: {
    fontSize: 11,
    color: "#777",
  },
  transactionAmount: {
    fontSize: 15,
    fontWeight: "800",
    color: "#1A1A1A",
  },
  statusMiniBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 4,
  },
  statusMiniBadgeText: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  transactionDivider: {
    height: 1,
    backgroundColor: "#F0F0F0",
    marginVertical: 10,
  },
  transactionFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  transactionId: {
    fontSize: 11,
    color: "#999",
  },
  receiptButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.backgroundSecondary,
    justifyContent: "center",
    alignItems: "center",
  },

  // Bottom Bar
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: theme.colors.white,
    paddingTop: 15,
    paddingHorizontal: 20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 20,
  },
  payButton: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 16,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  payButtonDisabled: {
    opacity: 0.7,
  },
  payButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
    marginRight: 8,
  },
  maturedBottomContainer: {
    backgroundColor: '#FFFDF5',
    borderWidth: 1,
    borderColor: '#F3E5AB',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  maturedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  maturedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  maturedBadgeText: {
    color: '#92400E',
    fontWeight: '800',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  collectGiftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  collectGiftBtnText: {
    color: '#166534',
    fontSize: 11,
    fontWeight: '700',
  },
  maturedSubText: {
    fontSize: 12,
    color: '#78350F',
    lineHeight: 16,
  },
  redeemStoreBtn: {
    backgroundColor: theme.colors.primary || '#A3203A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 8,
    marginTop: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  redeemStoreBtnText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '700',
  },
  depositCompletedBottomContainer: {
    backgroundColor: '#F8FAF9',
    borderWidth: 1,
    borderColor: '#D1E7DD',
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  depositHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  depositCompletedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 0.5,
    borderColor: '#A5D6A7',
  },
  depositCompletedBadgeText: {
    color: '#1B5E20',
    fontWeight: '800',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  daysRemainingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 0.5,
    borderColor: '#FDE68A',
  },
  daysRemainingBadgeText: {
    color: '#B45309',
    fontWeight: '700',
    fontSize: 11,
  },
  depositCompletedSubText: {
    fontSize: 12,
    color: '#374151',
    lineHeight: 16,
  },
  depositInfoPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  depositInfoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  depositInfoPillText: {
    fontSize: 11,
    color: '#4B5563',
    fontWeight: '600',
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: theme.colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    minHeight: '40%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#333',
  },
  modalBody: {
    gap: 16,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  receiptLabel: {
    fontSize: 14,
    color: '#666',
  },
  receiptValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  receiptValueHighlight: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.success || "green",
  },
  downloadButton: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    marginTop: 20,
  },
  downloadButtonText: {
    color: '#FFF',
    fontWeight: '600',
    marginLeft: 8,
  },
  modalActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
    gap: 12,
  },
  modalButton: {
    flex: 1,
    flexDirection: 'row',
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  downloadBtn: {
    backgroundColor: 'transparent',
    borderColor: theme.colors.primary,
  },
  downloadBtnText: {
    color: theme.colors.textDark,
    fontWeight: '700',
    fontSize: 14,
  },
  shareBtn: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  shareBtnText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 14,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
    backgroundColor: theme.colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#eee',
    borderStyle: 'dashed',
  },
  emptyStateText: {
    marginTop: 10,
    color: '#999',
    fontSize: 14,
  },
  missedSectionCard: {
    backgroundColor: theme.colors.white,
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  missedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  missedSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  missedLimitSubtext: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  missedPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  missedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  missedPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  missedHintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 10,
  },
  missedHintText: {
    flex: 1,
    fontSize: 12,
    color: '#92400E',
    fontWeight: '500',
  },
  missedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  missedRowSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: '#FFFBEB',
  },
  missedRowDisabled: {
    backgroundColor: '#F9FAFB',
    borderColor: '#E5E7EB',
    opacity: 0.65,
  },
  missedCheckboxWrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  missedCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  missedCheckboxChecked: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  missedCheckboxWaiting: {
    borderColor: '#D1D5DB',
  },
  missedCheckboxDisabled: {
    backgroundColor: '#F3F4F6',
    borderColor: '#D1D5DB',
  },
  missedRowTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  missedRowDate: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  missedRowAmount: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  missedRowTextDisabled: {
    color: '#9CA3AF',
  },
  missedStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  missedStatusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  payAllBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  payAllBtnDisabled: {
    backgroundColor: '#D1D5DB',
  },
  payAllBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  missedClearBtn: {
    backgroundColor: '#F3F4F6',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  missedClearBtnText: {
    color: '#374151',
    fontSize: 12,
    fontWeight: '600',
  },
  paySelectedBtn: {
    marginTop: 12,
    backgroundColor: theme.colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  paySelectedBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  includeTodayBox: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
  },
  includeTodayTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
  },
  includeTodaySub: {
    fontSize: 11,
    color: '#047857',
    marginTop: 2,
  },
  lockedToggleContainer: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  lockedToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lockedToggleLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  monthAccordionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    overflow: 'hidden',
  },
  monthAccordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#FFFBEB',
  },
  monthAccordionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#111827',
  },
  monthAccordionSub: {
    fontSize: 11.5,
    color: '#6B7280',
    marginTop: 2,
  },
  monthTotalBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monthTotalBadgeText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#15803D',
  },
  txTableContainer: {
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
  },
  txTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  txTableHeaderText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4B5563',
  },
  txTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    backgroundColor: '#FFFFFF',
  },
  txTableCell: {
    fontSize: 12.5,
    color: '#1F2937',
  },
}) }

var styles = getStyles(theme);;

export default SavingsDetail;
