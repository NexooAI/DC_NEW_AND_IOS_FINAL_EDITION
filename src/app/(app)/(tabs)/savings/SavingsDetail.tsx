import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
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
  FlatList,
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
import { resolveConfiguredScheduleTotal, resolveInstallmentInfo } from "@/utils/schemeInstallments";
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
import { fetchBranchesWithCache } from "@/utils/apiCache";

import { logger } from "@/utils/logger";
import { isMaturedOnOrBeforeToday, isTerminalSchemeStatus } from "@/utils/maturity";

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

type JourneyUnit = {
  key: string;
  label: string;
  date: Date;
  phase: "flexi" | "fixed";
  status: "paid" | "open" | "pending" | "missed" | "locked" | "future";
  payments: Transaction[];
  isCurrentPeriod?: boolean;
  paidOnDate?: string | null;
  isLatePayment?: boolean;
  delayDays?: number;
  sameDayPaidCount?: number;
  todayIncluded?: boolean;
  amountPaid?: number;
};

type BonusSlab = {
  from_day: number;
  to_day: number;
  percentage: number;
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
  paymentDuration?: string;
};

const getLocalCalendarDate = (value?: string | Date | null): Date | null => {
  if (!value) return null;
  // API schedule fields are calendar dates.  Parsing YYYY-MM-DD through UTC
  // can move it by one day on some devices, so preserve the date portion.
  if (typeof value === "string") {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

const getCalendarDateKey = (value?: string | Date | null): string | null => {
  const date = getLocalCalendarDate(value);
  if (!date) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

const addCalendarMonths = (date: Date, months: number) => {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), lastDay));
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
    // The RAM cache can still be null or a stale hydrated value while this
    // route opens. Never let an optional cache prevent the detail API from
    // loading the scheme.
    if (!Array.isArray(customerInvestments) || !invId) return null;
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
  // Cached route data can contain the legacy 11-month value.  Keep only the
  // schedule visuals pending until the authoritative detail response arrives.
  const [isScheduleLoading, setIsScheduleLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "SUCCESS" | "PENDING" | "FAILED">("ALL");
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [showRedemptionOptions, setShowRedemptionOptions] = useState(false);
  const [redemptionBranches, setRedemptionBranches] = useState<any[]>([]);
  const [isLoadingRedemptionBranches, setIsLoadingRedemptionBranches] = useState(false);
  const [selectedJourneyUnit, setSelectedJourneyUnit] = useState<JourneyUnit | null>(null);
  const [expandedFlexiUnitKey, setExpandedFlexiUnitKey] = useState<string | null>(null);
  const journeyScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [journeyViewportWidth, setJourneyViewportWidth] = useState(0);
  const calendarPagerRef = useRef<FlatList<number>>(null);
  const [calendarPagerWidth, setCalendarPagerWidth] = useState(0);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [calendarMonthDate, setCalendarMonthDate] = useState(() => new Date());
  const [calendarDetail, setCalendarDetail] = useState<{
    dateKey: string;
    dateObj: Date;
    payments: Transaction[];
    unit: JourneyUnit | null;
  } | null>(null);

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
  const [choiceIncludeToday, setChoiceIncludeToday] = useState(true);
  const [includeTodayWithMissed, setIncludeTodayWithMissed] = useState(false);
  const [showLockedDates, setShowLockedDates] = useState(false);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});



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
    return isMaturedOnOrBeforeToday(maturityDateStr);
  }, [params.maturityDate, inversement]);

  // Explicit status check from API
  const isExplicitlyMatured = useMemo(() => {
    const status = (inversement?.status || params.status || "").toUpperCase();
    return isTerminalSchemeStatus(status);
  }, [inversement?.status, params.status]);

  // True scheme maturity when date has expired or status is explicitly matured
  const isSchemeMatured = useMemo(() => {
    return isExplicitlyMatured || isDateExpired;
  }, [isExplicitlyMatured, isDateExpired]);

  const schemeClosureState = useMemo<"matured" | "deactivated" | "purchased">(() => {
    const status = String(inversement?.status || params.status || "").toUpperCase();
    if (["DEACTIVE", "DEACTIVATED", "DROPPED", "CANCELLED"].includes(status)) return "deactivated";
    if (["CLOSED", "COMPLETED", "CLAIMED"].includes(status)) return "purchased";
    return "matured";
  }, [inversement?.status, params.status]);

  const openRedemptionOptions = useCallback(async () => {
    setShowRedemptionOptions(true);
    setIsLoadingRedemptionBranches(true);
    try {
      const response = await fetchBranchesWithCache();
      const branches = Array.isArray(response) ? response : [];
      const assignedBranchId = inversement?.associated_branch ?? inversement?.associatedBranch ?? params.associatedBranch ?? user?.branch_id;
      const assignedBranch = branches.filter((branch: any) => String(branch.id) === String(assignedBranchId));
      setRedemptionBranches(assignedBranch.length > 0 ? assignedBranch : branches);
    } catch (error) {
      logger.warn("Unable to load redemption branch details", error);
      setRedemptionBranches([]);
    } finally {
      setIsLoadingRedemptionBranches(false);
    }
  }, [inversement, params.associatedBranch, user?.branch_id]);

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

  const ensureKycCompletedForPayment = async (): Promise<boolean> => {
    if (!user?.id) return false;
    try {
      const kycResponse = await api.get(`/kyc/status/${user.id}`);
      const isKycCompleted = Boolean(
        kycResponse?.data &&
        (kycResponse.data.kyc_status === "Completed" || kycResponse.data.data)
      );
      if (!isKycCompleted) {
        Alert.alert(
          t("kycRequired", { defaultValue: "KYC Required" }),
          t("kycRequiredForPaymentMessage", {
            defaultValue: "Please complete your KYC verification before proceeding to payment.",
          }),
          [
            { text: t("cancel", { defaultValue: "Cancel" }), style: "cancel" },
            {
              text: t("completeKyc", { defaultValue: "Complete KYC" }),
              onPress: () => router.push("/home/kyc" as any),
            },
          ]
        );
        return false;
      }
      return true;
    } catch {
      Alert.alert(
        t("kycRequired", { defaultValue: "KYC Required" }),
        t("kycRequiredForPaymentMessage", {
          defaultValue: "Please complete your KYC verification before proceeding to payment.",
        }),
        [
          { text: t("cancel", { defaultValue: "Cancel" }), style: "cancel" },
          {
            text: t("completeKyc", { defaultValue: "Complete KYC" }),
            onPress: () => router.push("/home/kyc" as any),
          },
        ]
      );
      return false;
    }
  };

  const PaymentNow = async () => {
    const kycOk = await ensureKycCompletedForPayment();
    if (!kycOk) return;

    if (isFixed && !isSchemeMatured && missedPaymentSummary.allowedCount > 0) {
      const currentPaid = paymentJourney.some((u) => u.isCurrentPeriod && u.status === "paid");
      setChoiceIncludeToday(!currentPaid);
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
      isAdvance: false,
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
          paidPaymentCount: String(installmentInfo.paid),
          maturityDate: params.maturityDate,
          joiningDate: params.joiningDate || inversement?.joiningDate || (inversement as any)?.created_at || (inversement as any)?.joiningdate,
          totalPaid: params.totalPaid,
          scheduleTotal: String(installmentInfo.total || apiResponseMeta?.schedule?.totalSlots || (Array.isArray(apiResponseMeta?.schedule?.slots) ? apiResponseMeta.schedule.slots.length : 0) || (Array.isArray(apiResponseMeta?.paymentStatus) ? apiResponseMeta.paymentStatus.length : 0) || 0),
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
      setIsScheduleLoading(false);
      return;
    }
    setIsScheduleLoading(true);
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

      // A recurring scheme must never invent a receipt from joining/created
      // dates. That fabricated record was the source of start-date and first
      // payment-date mismatches. A one-time deposit remains the sole safe case.
      if (historyList.length === 0 && isOneTime) {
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
      // From here onward, the progress UI can use the server schedule instead
      // of briefly presenting the cached generic installment count.
      setIsScheduleLoading(false);
      if (response?.data?.data?.paymentStatus) {
        setAdvancePayments(response.data.data.paymentStatus);
      } else {
        setAdvancePayments([]);
      }
      setSelectedPayments([]);
      if (response?.data?.data?.investmentList) {
        setInversement({
          ...response.data.data.investmentList,
          hybridStatus: response.data.data.hybridStatus || response.data.data.investmentList.hybridStatus || null,
          interest_slabs: response.data.data.interest_slabs || response.data.data.investmentList.interest_slabs || [],
          is_interest_enabled: response.data.data.is_interest_enabled ?? response.data.data.investmentList.is_interest_enabled,
        });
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
      setIsScheduleLoading(false);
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
    const isDailyOrWeekly = /daily|weekly|தினசரி|வார/i.test(freqText) || freqId === 1 || freqId === 2;
    const serverSchedule = Array.isArray(apiResponseMeta?.schedule?.slots)
      ? apiResponseMeta.schedule.slots
      : Array.isArray(apiResponseMeta?.paymentStatus)
        ? apiResponseMeta.paymentStatus
      : [];
    // Daily/weekly counts must come from the API-generated schedule, never
    // from the generic 11-month chit value carried by a scheme.
    const rawTotal = Number(apiResponseMeta?.schedule?.totalSlots || 0) ||
      (serverSchedule.length > 0
        ? serverSchedule.length
        : (params.noOfIns ?? inversement?.chits?.noOfInstallments ?? inversement?.noOfInstallments ?? 0));
    const configuredTotal = resolveConfiguredScheduleTotal({
      rawFrequency: freqText,
      apiTotal: rawTotal,
      tenureMonths: schemesData?.duration_months ?? inversement?.scheme?.duration_months,
      cyclesPerMonth: schemesData?.frequency_duration ?? inversement?.scheme?.frequency_duration,
      intervalCount: schemesData?.interval_count ?? inversement?.scheme?.interval_count,
    });
    const rawPaid = serverSchedule.length > 0
      ? serverSchedule.filter((entry: any) => String(entry.status || "").toUpperCase() === "PAID").length
      : (params.monthsPaid ?? inversement?.lastInstallment ?? inversement?.monthsPaid ?? 0);
    return resolveInstallmentInfo(freqText, configuredTotal, rawPaid, translations.months || "Months");
  }, [params.monthsPaid, params.noOfIns, params.paymentFrequency, params.schemeName, inversement, schemesData?.paymentFrequencyName, schemesData?.paymentFrequencyId, schemesData?.duration_months, schemesData?.frequency_duration, schemesData?.interval_count, apiResponseMeta?.schedule, apiResponseMeta?.paymentStatus, translations.months]);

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

      const slotByDueDate = new Map<string, number>();
      (Array.isArray(advancePayments) ? advancePayments : []).forEach((s: any) => {
        const key = getCalendarDateKey(s?.dueDate || s?.due_date || s?.date);
        const slotNum = Number(s?.installmentNumber ?? s?.monthNumber);
        if (key && Number.isFinite(slotNum) && slotNum > 0 && !slotByDueDate.has(key)) {
          slotByDueDate.set(key, slotNum);
        }
      });

      const resolveSlotNumber = (item: any, fallbackNum: number) => {
        const key = getCalendarDateKey(item?.missedDate);
        const matched = key ? slotByDueDate.get(key) : undefined;
        const explicit = Number(item?.installmentNumber ?? item?.monthNumber);
        if (matched && matched > 0) return matched;
        if (Number.isFinite(explicit) && explicit > 0) return explicit;
        return fallbackNum;
      };

      const lockedMapped = (missedApiData.lockedInstallments || []).map((item: any, idx: number) => {
        const slotNum = resolveSlotNumber(item, idx + 1);
        return {
          monthNumber: slotNum,
          installmentNumber: slotNum,
          dueDate: item.missedDate,
          amount: Number(item.amount ?? missedApiData.installmentAmount ?? defaultEmiAmount) || 0,
          status: "LOCKED",
          isAllowed: false,
          missedPaymentId: item.missedPaymentId,
          lockReason: item.lockReason,
        };
      });

      const payableOffset = lockedMapped.length;
      const payableMapped = (missedApiData.payableInstallments || []).map((item: any, idx: number) => {
        const slotNum = resolveSlotNumber(item, payableOffset + idx + 1);
        return {
          monthNumber: slotNum,
          installmentNumber: slotNum,
          dueDate: item.missedDate,
          amount: Number(item.amount ?? missedApiData.installmentAmount ?? defaultEmiAmount) || 0,
          status: "PENDING",
          isAllowed: true,
          missedPaymentId: item.missedPaymentId,
          stepIndex: item.stepIndex ?? idx + 1,
        };
      });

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
    const includeCurrentCount =
      includeTodayWithMissed && selectedPayments.length === missedPaymentSummary.allowedCount ? 1 : 0;
    return missedSum + includeCurrentCount * emi;
  }, [selectedPayments, includeTodayWithMissed, missedPaymentSummary.allowedCount, missedApiData?.installmentAmount, params.emiAmount, inversement]);

  const getProgressPercentage = () => {
    const total = installmentInfo.total || 1;
    return Math.min(Math.max((installmentInfo.paid / total) * 100, 0), 100);
  };

  const bonusSlabs = useMemo<BonusSlab[]>(() => {
    const rawSlabs =
      inversement?.interest_slabs ||
      inversement?.scheme?.interest_slabs ||
      schemesData?.interest_slabs ||
      params.interestSlabs ||
      [];
    let parsed = rawSlabs;
    if (typeof rawSlabs === "string") {
      try {
        parsed = JSON.parse(rawSlabs);
      } catch {
        parsed = [];
      }
    }
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((slab: any) => ({
        from_day: Number(slab.from_day ?? slab.fromDay),
        to_day: Number(slab.to_day ?? slab.toDay),
        percentage: Number(slab.percentage ?? slab.rate),
      }))
      .filter((slab) => slab.from_day > 0 && slab.to_day >= slab.from_day && slab.percentage > 0)
      .sort((a, b) => a.from_day - b.from_day);
  }, [inversement, schemesData, params.interestSlabs]);

  const paymentJourney = useMemo<JourneyUnit[]>(() => {
    const start = getLocalCalendarDate(
      inversement?.start_date || inversement?.joiningDate || params.joiningDate || inversement?.createdAt
    );
    if (!start) return [];

    const maturity = getLocalCalendarDate(
      inversement?.end_date || inversement?.maturityDate || params.maturityDate
    );
    const today = getLocalCalendarDate(new Date())!;
    const hybridStatus = inversement?.hybridStatus || apiResponseMeta?.hybridStatus || null;
    const byDate = new Map<string, Transaction[]>();
    chronologicalPayments.forEach((payment) => {
      const key = getCalendarDateKey(payment.paymentDate);
      if (!key) return;
      const existing = byDate.get(key) || [];
      existing.push(payment);
      byDate.set(key, existing);
    });
    const serverSchedule = Array.isArray(apiResponseMeta?.schedule?.slots)
      ? apiResponseMeta.schedule.slots
      : Array.isArray(apiResponseMeta?.paymentStatus)
        ? apiResponseMeta.paymentStatus
      : [];
    const paymentById = new Map(
      chronologicalPayments.map((payment: any) => [Number(payment.paymentId || payment.id), payment])
    );

    const getStatus = (date: Date, phase: "flexi" | "fixed", payments: Transaction[]): JourneyUnit["status"] => {
      if (payments.length > 0) return "paid";
      if (date > today) return "future";
      if (phase === "fixed") {
        return date < today ? "missed" : "pending";
      }
      return "open";
    };

    const getScheduledStatus = (scheduled: any, date: Date, payments: Transaction[]): JourneyUnit["status"] => {
      const backendStatus = String(scheduled?.status || "").toUpperCase();
      if (backendStatus === "PAID" || payments.length > 0) return "paid";
      if (backendStatus === "MISSED") return "missed";
      if (date > today) return "future";
      if (date < today && !scheduled?.isCurrentPeriod) return "missed";
      return "pending";
    };

    const buildDailyUnits = (endExclusive: Date, phase: "flexi" | "fixed", offset = 0) => {
      const units: JourneyUnit[] = [];
      const cursor = new Date(start);
      cursor.setDate(cursor.getDate() + offset);
      let index = offset;
      while (cursor < endExclusive && units.length < 366) {
        const date = new Date(cursor);
        const payments = byDate.get(getCalendarDateKey(date) || "") || [];
        units.push({
          key: `${phase}-${index + 1}`,
          label: `D${index + 1}`,
          date,
          phase,
          status: getStatus(date, phase, payments),
          payments,
        });
        cursor.setDate(cursor.getDate() + 1);
        index += 1;
      }
      return units;
    };

    if (isFlexi) {
      // Flexi has a calendar tenure, not a compulsory installment target.
      // Group its real ledger payments by month and leave unpaid months open.
      if (!maturity || maturity <= start) return [];
      const units: JourneyUnit[] = [];
      let monthStart = new Date(start);
      let index = 0;
      while (monthStart < maturity) {
        const nextMonthStart = addCalendarMonths(start, index + 1);
        const payments = chronologicalPayments.filter((payment) => {
          const paymentDate = getLocalCalendarDate(payment.paymentDate);
          return Boolean(paymentDate && paymentDate >= monthStart && paymentDate < nextMonthStart);
        });
        units.push({
          key: `flexi-month-${index + 1}`,
          label: `M${index + 1}`,
          date: new Date(monthStart),
          phase: "flexi",
          status: payments.length > 0 ? "paid" : (monthStart > today ? "future" : "open"),
          payments,
        });
        monthStart = nextMonthStart;
        index += 1;
      }
      return units;
    }

    if (isHybrid) {
      const flexiMonths = Math.max(1, Number(hybridStatus?.flexiMonths ?? inversement?.hybrid_config?.flexi_phase_duration_months ?? 5));
      const flexiEnd = addCalendarMonths(start, flexiMonths);
      const flexiDays = buildDailyUnits(flexiEnd, "flexi");
      const fixedEnd = maturity && maturity > flexiEnd ? maturity : addCalendarMonths(flexiEnd, Math.max(1, installmentInfo.total - flexiMonths));
      const fixedMonths = Math.max(1, Math.min(12, Math.round((fixedEnd.getTime() - flexiEnd.getTime()) / (30 * 24 * 60 * 60 * 1000))));
      const fixedUnits: JourneyUnit[] = Array.from({ length: fixedMonths }, (_, index) => {
        const date = addCalendarMonths(flexiEnd, index);
        const nextDate = addCalendarMonths(flexiEnd, index + 1);
        const payments = chronologicalPayments.filter((payment) => {
          const paymentDate = getLocalCalendarDate(payment.paymentDate);
          return Boolean(paymentDate && paymentDate >= date && paymentDate < nextDate);
        });
        return {
          key: `fixed-${index + 1}`,
          label: `M${flexiMonths + index + 1}`,
          date,
          phase: "fixed",
          status: getStatus(date, "fixed", payments),
          payments,
        };
      });
      return [...flexiDays, ...fixedUnits];
    }

    const applyLockedMissedMarkers = (units: JourneyUnit[]): JourneyUnit[] => {
      const unallowedCount = missedPaymentSummary?.unallowedCount || 0;
      if (unallowedCount <= 0) return units;

      const lockedDateKeys = new Set(
        (missedPaymentSummary.items || [])
          .filter((item) => !item.isAllowed && item.dueDate)
          .map((item) => getCalendarDateKey(item.dueDate))
          .filter(Boolean) as string[]
      );

      let marked = 0;
      const withDateMatches = units.map((unit) => {
        if (unit.status !== "missed") return unit;
        const unitKey = getCalendarDateKey(unit.date);
        if (unitKey && lockedDateKeys.has(unitKey)) {
          marked += 1;
          return { ...unit, status: "locked" as const };
        }
        return unit;
      });

      if (marked >= unallowedCount) return withDateMatches;

      let remainingToMark = unallowedCount - marked;
      return withDateMatches.map((unit) => {
        if (remainingToMark > 0 && unit.status === "missed") {
          remainingToMark -= 1;
          return { ...unit, status: "locked" as const };
        }
        return unit;
      });
    };

    if (serverSchedule.length > 0) {
      const todayKey = getCalendarDateKey(today);
      return applyLockedMissedMarkers(serverSchedule.map((scheduled: any, index: number) => {
        const date = getLocalCalendarDate(scheduled?.dueDate) || addCalendarMonths(start, index);
        const nextDue = serverSchedule[index + 1]?.dueDate
          ? getLocalCalendarDate(serverSchedule[index + 1].dueDate)
          : (installmentInfo.frequencyType === "daily"
              ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)
              : installmentInfo.frequencyType === "weekly"
                ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7)
                : addCalendarMonths(start, index + 1));
        const hasServerPaymentIds = Array.isArray(scheduled?.paymentIds);
        const slotPaymentIds = hasServerPaymentIds ? scheduled.paymentIds : [];
        const mappedPayments = slotPaymentIds
          .map((id: any) => paymentById.get(Number(id)))
          .filter(Boolean) as Transaction[];
        const payments = hasServerPaymentIds
          ? mappedPayments
          : (byDate.get(getCalendarDateKey(date) || "") || []);
        const isCurrentPeriod = typeof scheduled?.isCurrentPeriod === "boolean"
          ? scheduled.isCurrentPeriod
          : Boolean(today >= date && nextDue && today < nextDue);
        const paidOnDate = scheduled?.paidOnDate || (payments[0]?.paymentDate ? getCalendarDateKey(payments[0].paymentDate) : null);
        const isLatePayment = typeof scheduled?.isLatePayment === "boolean"
          ? scheduled.isLatePayment
          : Boolean(payments.length > 0 && paidOnDate && nextDue && paidOnDate >= (getCalendarDateKey(nextDue) || ""));
        const delayDays = typeof scheduled?.delayDays === "number"
          ? scheduled.delayDays
          : (isLatePayment && paidOnDate ? Math.max(0, Math.round((new Date(paidOnDate).getTime() - date.getTime()) / 86400000)) : 0);
        return {
          key: `server-schedule-${index + 1}`,
          label: `${installmentInfo.frequencyType === "daily" ? "D" : installmentInfo.frequencyType === "weekly" ? "W" : "M"}${index + 1}`,
          date,
          phase: "fixed" as const,
          status: getScheduledStatus(scheduled, date, payments),
          payments,
          isCurrentPeriod,
          paidOnDate,
          isLatePayment,
          delayDays,
          sameDayPaidCount: typeof scheduled?.sameDayPaidCount === "number" ? scheduled.sameDayPaidCount : undefined,
          todayIncluded: typeof scheduled?.todayIncluded === "boolean" ? scheduled.todayIncluded : undefined,
          amountPaid: typeof scheduled?.amountPaid === "number" ? scheduled.amountPaid : undefined,
        };
      }));
    }

    const stepDays = installmentInfo.frequencyType === "daily" ? 1 : installmentInfo.frequencyType === "weekly" ? 7 : 0;
    const unitPrefix = installmentInfo.frequencyType === "daily" ? "D" : installmentInfo.frequencyType === "weekly" ? "W" : "M";

    const fallbackUnits = Array.from({ length: Math.max(1, installmentInfo.total) }, (_, index) => {
      const date = stepDays > 0
        ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + index * stepDays)
        : addCalendarMonths(start, index);
      const nextDate = stepDays > 0
        ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + (index + 1) * stepDays)
        : addCalendarMonths(start, index + 1);
      const payments = chronologicalPayments.filter((payment) => {
        const paymentDate = getLocalCalendarDate(payment.paymentDate);
        return Boolean(paymentDate && paymentDate >= date && paymentDate < nextDate);
      });
      const paidOnDate = payments[0]?.paymentDate ? getCalendarDateKey(payments[0].paymentDate) : null;
      return {
        key: `fixed-${index + 1}`,
        label: `${unitPrefix}${index + 1}`,
        date,
        phase: "fixed" as const,
        status: getStatus(date, "fixed", payments),
        payments,
        isCurrentPeriod: Boolean(today >= date && today < nextDate),
        paidOnDate,
        isLatePayment: false,
        delayDays: 0,
      };
    });
    return applyLockedMissedMarkers(fallbackUnits);
  }, [apiResponseMeta?.hybridStatus, apiResponseMeta?.schedule, apiResponseMeta?.paymentStatus, chronologicalPayments, installmentInfo.frequencyType, installmentInfo.total, inversement, isFlexi, isHybrid, missedPaymentSummary.items, missedPaymentSummary.unallowedCount, params.joiningDate, params.maturityDate]);

  const scrollJourneyToCurrent = useCallback(
    (viewportW: number, animated = true) => {
      if (viewportW <= 0 || paymentJourney.length === 0 || !journeyScrollRef.current) return;
      const currentIdx = paymentJourney.findIndex((u) => u.isCurrentPeriod);
      const todayKey = getCalendarDateKey(new Date());
      const todayIdx = todayKey ? paymentJourney.findIndex((u) => getCalendarDateKey(u.date) === todayKey) : -1;
      const fallbackIdx = paymentJourney.reduce(
        (last, u, i) => (u.status === "paid" || u.status === "missed" ? i : last),
        0
      );
      const targetIdx = currentIdx >= 0 ? currentIdx : todayIdx >= 0 ? todayIdx : fallbackIdx;
      if (targetIdx < 0) return;
      let offsetBefore = 0;
      for (let i = 0; i < targetIdx; i++) {
        offsetBefore += (paymentJourney[i]?.phase === "fixed" ? 48 : 12) + 3;
      }
      const unitW = paymentJourney[targetIdx]?.phase === "fixed" ? 48 : 12;
      const offsetX = Math.max(0, offsetBefore - (viewportW - unitW) / 2);
      journeyScrollRef.current.scrollTo({ x: offsetX, animated });
    },
    [paymentJourney]
  );

  useEffect(() => {
    if (journeyViewportWidth <= 0 || paymentJourney.length === 0) return;
    const timer = setTimeout(() => scrollJourneyToCurrent(journeyViewportWidth, true), 60);
    return () => clearTimeout(timer);
  }, [journeyViewportWidth, paymentJourney, scrollJourneyToCurrent]);

  const journeyShortDates = useMemo(() => {
    return paymentJourney.map((unit) => {
      if (unit.label.startsWith("M")) {
        const mon = unit.date.toLocaleDateString("en-US", { month: "short" });
        const yr = String(unit.date.getFullYear()).slice(-2);
        return `${mon} '${yr}`;
      }
      return unit.date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
    });
  }, [paymentJourney]);

  const activeBonusSlab = useMemo(() => {
    if (bonusSlabs.length === 0 || paymentJourney.length === 0) return null;
    const elapsedDays = Math.max(1, Math.floor((Date.now() - paymentJourney[0].date.getTime()) / 86400000) + 1);
    return bonusSlabs.find((slab) => elapsedDays >= slab.from_day && elapsedDays <= slab.to_day) || null;
  }, [bonusSlabs, paymentJourney]);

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

  const handleBulkPayment = async (overridePayments?: MissedInstallmentItem[], includeTodayOverride?: boolean) => {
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
    const effectiveIncludeToday =
      typeof includeTodayOverride === "boolean"
        ? includeTodayOverride &&
          paymentsToProcess.length > 0 &&
          paymentsToProcess.length === missedPaymentSummary.allowedCount
        : Boolean(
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
          paidPaymentCount: String(installmentInfo.paid),
          maturityDate: params.maturityDate,
          joiningDate: params.joiningDate || inversement?.joiningDate || (inversement as any)?.created_at || (inversement as any)?.joiningdate,
          totalPaid: params.totalPaid,
          scheduleTotal: String(installmentInfo.total || apiResponseMeta?.schedule?.totalSlots || (Array.isArray(apiResponseMeta?.schedule?.slots) ? apiResponseMeta.schedule.slots.length : 0) || (Array.isArray(apiResponseMeta?.paymentStatus) ? apiResponseMeta.paymentStatus.length : 0) || 0),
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
    const isCurrentAlreadyPaid = paymentJourney.some((u) => u.isCurrentPeriod && u.status === "paid");
    setSelectedPayments(allowedPayments);
    setIncludeTodayWithMissed(!isCurrentAlreadyPaid && allowedPayments.length > 0);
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
                {isScheduleLoading ? (
                  <View style={{ width: size, height: size - 10, alignItems: "center", justifyContent: "center" }}>
                    <ActivityIndicator color="#FFFFFF" />
                  </View>
                ) : (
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
                )}
              </View>
            ) : (
              <View style={{ flex: 0.85, alignItems: "center", justifyContent: "center" }}>
                <View style={{
                  width: "100%",
                  backgroundColor: "rgba(255, 255, 255, 0.12)",
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "rgba(255, 215, 0, 0.32)",
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <Text style={{ color: "#FFD700", fontSize: 9.5, fontWeight: "700", textTransform: "uppercase" }}>
                      Savings Trend
                    </Text>
                    <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 9.5, fontWeight: "700" }}>
                      {chronologicalPayments.length} txns
                    </Text>
                  </View>
                  {(() => {
                    const recentUnits = paymentJourney.filter((u) => u.payments.length > 0).slice(-6);
                    const bars = recentUnits.length > 0 ? recentUnits : paymentJourney.slice(0, 6);
                    const totals = bars.map((u) => u.payments.reduce((s, p) => s + (Number(p.amountPaid) || 0), 0));
                    const maxAmt = Math.max(1, ...totals);
                    return (
                      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 42, gap: 4 }}>
                        {bars.map((u, idx) => {
                          const amt = totals[idx] || 0;
                          const barH = amt > 0 ? Math.max(8, Math.round((amt / maxAmt) * 30)) : 5;
                          return (
                            <View key={`mini-${u.key}`} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end" }}>
                              <View style={{
                                width: "100%",
                                maxWidth: 14,
                                height: barH,
                                borderRadius: 3,
                                backgroundColor: amt > 0 ? "#FFD700" : "rgba(255,255,255,0.22)",
                              }} />
                              <Text style={{ color: "rgba(255,255,255,0.75)", fontSize: 8, marginTop: 2 }} numberOfLines={1}>
                                {u.label}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    );
                  })()}
                </View>
              </View>
            )}
          </View>
        </LinearGradient>
      </View>
    );
  };

  const renderPaymentJourney = () => {
    if (isDeposit) return null;
    if (isScheduleLoading) {
      return (
        <View style={styles.sectionContainer}>
          <View style={[styles.journeyCard, { minHeight: 126, justifyContent: "center", alignItems: "center" }]}>
            <ActivityIndicator color={theme.colors.primary} />
          </View>
        </View>
      );
    }
    if (paymentJourney.length === 0) return null;

    const paidCount = paymentJourney.filter((unit) => unit.status === "paid").length;
    const currentUnit = paymentJourney.find((unit) => unit.isCurrentPeriod);
    const hasLateOrBulk = paymentJourney.some((unit) => unit.status === "paid" && (unit.isLatePayment || (unit.sameDayPaidCount || 0) > 1));
    const journeyTitle = isHybrid
      ? "Flexi to Fixed Payment Journey"
      : isFlexi
        ? "Flexi Payment Journey"
        : "Installment Progress";
    const unitColor = (unit: JourneyUnit) => {
      if (unit.status === "paid") {
        if (unit.isLatePayment) return "#14B8A6";
        return "#15803D";
      }
      if (unit.isCurrentPeriod) return "#2563EB";
      if (unit.status === "locked") return "#7C3AED";
      if (unit.status === "missed") return "#DC2626";
      if (unit.status === "pending") return "#C2410C";
      if (unit.status === "open") return "#CA8A04";
      return "#D1D5DB";
    };

    return (
      <View style={styles.sectionContainer}>
        <View style={styles.journeyCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>{journeyTitle}</Text>
              <Text style={styles.journeySubtitle}>
                {currentUnit
                  ? `Current: ${currentUnit.label.startsWith("D") ? `Day ${currentUnit.label.slice(1)}` : currentUnit.label.startsWith("W") ? `Week ${currentUnit.label.slice(1)}` : `Month ${currentUnit.label.slice(1)}`} (${currentUnit.status === "paid" ? "Paid ✓" : "Due Now"})`
                  : "Tap a day or month to view its payment details."}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <TouchableOpacity
                onPress={() => {
                  setCalendarDetail(null);
                  setCalendarMonthDate(new Date());
                  setShowCalendarModal(true);
                }}
                activeOpacity={0.75}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#EFF6FF", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16, borderWidth: 1, borderColor: "#BFDBFE" }}
              >
                <Ionicons name="calendar-outline" size={14} color="#1D4ED8" />
                <Text style={{ fontSize: 11, fontWeight: "700", color: "#1D4ED8" }}>Calendar</Text>
              </TouchableOpacity>
              <View style={styles.journeyCountPill}>
                <Text style={styles.journeyCountText}>{paidCount} paid</Text>
              </View>
            </View>
          </View>

          {isHybrid && (
            <View style={styles.journeyPhaseRow}>
              <View style={[styles.journeyPhasePill, styles.journeyFlexiPill]}>
                <Text style={styles.journeyFlexiText}>{t("schemeFlexiPhase")}</Text>
              </View>
              <Ionicons name="arrow-forward" size={15} color="#64748B" />
              <View style={[styles.journeyPhasePill, styles.journeyFixedPill]}>
                <Text style={styles.journeyFixedText}>{t("schemeFixedPhase")}</Text>
              </View>
            </View>
          )}

          {isFlexi && !isHybrid ? (
            <View style={styles.flexiJourneyRow}>
              {paymentJourney.map((unit) => {
                const payCount = unit.payments.length;
                const monthNum = unit.label.replace("M", "");
                const isSelected = selectedJourneyUnit?.key === unit.key;
                return (
                  <TouchableOpacity
                    key={unit.key}
                    activeOpacity={0.75}
                    onPress={() => setSelectedJourneyUnit(unit)}
                    style={styles.flexiMonthNode}
                    accessibilityLabel={`Month ${monthNum}, ${payCount} payments`}
                  >
                    <Text style={[styles.flexiCountBadge, payCount > 0 ? styles.flexiCountBadgeActive : styles.flexiCountBadgeEmpty]}>
                      {payCount}
                    </Text>
                    <View
                      style={[
                        styles.flexiDot,
                        { backgroundColor: unitColor(unit) },
                        isSelected && styles.flexiDotSelected,
                      ]}
                    />
                    <Text style={[styles.flexiMonthLabel, isSelected && styles.flexiMonthLabelSelected]}>
                      {monthNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <ScrollView
              ref={journeyScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.journeyTrackContent}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && w !== journeyViewportWidth) setJourneyViewportWidth(w);
              }}
              onContentSizeChange={() => {
                if (typeof scrollJourneyToCurrent === "function") {
                  scrollJourneyToCurrent(journeyViewportWidth, false);
                }
              }}
            >
              <View style={styles.journeyTrack}>
                {paymentJourney.map((unit, idx) => {
                  const shortDate = journeyShortDates[idx] || "";
                  return (
                    <TouchableOpacity
                      key={unit.key}
                      activeOpacity={0.75}
                      onPress={() => setSelectedJourneyUnit(unit)}
                      style={[
                        styles.journeyUnit,
                        unit.phase === "fixed" && styles.journeyFixedUnit,
                        { backgroundColor: unitColor(unit) },
                        unit.isCurrentPeriod && { borderWidth: 2, borderColor: "#1E3A8A" },
                      ]}
                      accessibilityLabel={`${unit.label}, ${shortDate}, ${unit.status}`}
                    >
                      {unit.phase === "fixed" && (
                        <>
                          <Text style={styles.journeyFixedUnitText}>{unit.label.replace(/^[MDW]/, "")}</Text>
                          <Text style={styles.journeyFixedUnitDateText} numberOfLines={1}>{shortDate}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}

          <View style={styles.journeyDatesRow}>
            <Text style={styles.journeyDateText}>{formatDate(paymentJourney[0].date)}</Text>
            <Text style={styles.journeyDateText}>{formatDate(paymentJourney[paymentJourney.length - 1].date)}</Text>
          </View>

          <View style={styles.journeyLegendRow}>
            <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#15803D" }]} /><Text style={styles.journeyLegendText}>Paid</Text></View>
            {hasLateOrBulk && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#0D9488" }]} /><Text style={styles.journeyLegendText}>Late / Bulk</Text></View>}
            {currentUnit && currentUnit.status !== "paid" && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#2563EB" }]} /><Text style={styles.journeyLegendText}>Current</Text></View>}
            {isFlexi || isHybrid ? <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#CA8A04" }]} /><Text style={styles.journeyLegendText}>Pay anytime</Text></View> : null}
            {!isFlexi && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#DC2626" }]} /><Text style={styles.journeyLegendText}>Missed</Text></View>}
            {!isFlexi && missedPaymentSummary.unallowedCount > 0 && (
              <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#7C3AED" }]} /><Text style={styles.journeyLegendText}>Unallowed</Text></View>
            )}
            <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#D1D5DB" }]} /><Text style={styles.journeyLegendText}>Upcoming</Text></View>
          </View>

          {bonusSlabs.length > 0 && (
            <View style={styles.bonusJourneyCard}>
              <View style={styles.bonusJourneyHeader}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Ionicons name="gift-outline" size={17} color="#A16207" />
                  <Text style={styles.bonusJourneyTitle}>Day-wise Bonus</Text>
                </View>
                {activeBonusSlab && (
                  <Text style={styles.bonusJourneyCurrent}>{activeBonusSlab.percentage}% active</Text>
                )}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bonusSlabRow}>
                {bonusSlabs.map((slab) => (
                  <View key={`${slab.from_day}-${slab.to_day}`} style={styles.bonusSlabChip}>
                    <Text style={styles.bonusSlabRange}>Day {slab.from_day}–{slab.to_day}</Text>
                    <Text style={styles.bonusSlabRate}>{slab.percentage}% bonus</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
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
                <Text style={styles.gridLabel}>{isDeposit ? (translations.depositAmount || "Deposit Amount") : (t("paymentAmount") || t("installmentAmount") || translations.monthlyEMI)}</Text>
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

        {/* Include Today's Payment Checkbox (auto-selects all allowed missed installments above when checked) */}
        {missedPaymentSummary.allowedCount > 0 && (
          <TouchableOpacity
            style={styles.includeTodayBox}
            onPress={() => {
              setIncludeTodayWithMissed((prev) => {
                const next = !prev;
                if (next) {
                  setSelectedPayments(enabledItems);
                  setMissedSelectionHint(null);
                }
                return next;
              });
            }}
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
              {(() => {
                const currentUnit = paymentJourney.find((u) => u.isCurrentPeriod);
                const currentSlotNum = currentUnit ? currentUnit.label.replace(/^[DWM]/, "") : "";
                const currentTag =
                  installmentInfo.frequencyType === "daily"
                    ? "Current Day"
                    : installmentInfo.frequencyType === "weekly"
                      ? "Current Week"
                      : "Current Month";
                const titleLabel = currentSlotNum
                  ? `${unitSingular} ${currentSlotNum} (${currentTag})`
                  : `${installmentInfo.frequencyType === "daily" ? "Today's" : installmentInfo.frequencyType === "weekly" ? "This Week's" : "This Month's"} Payment`;
                return (
                  <Text style={styles.includeTodayTitle}>{titleLabel}</Text>
                );
              })()}
              <Text style={styles.includeTodaySub}>
                {selectedPayments.length < missedPaymentSummary.allowedCount
                  ? `Select all ${missedPaymentSummary.allowedCount} allowed missed installments above to include ${installmentInfo.frequencyType === "daily" ? "the current day" : installmentInfo.frequencyType === "weekly" ? "the current week" : "the current month"}.`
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
              <View style={{ gap: 8, marginTop: 8 }}>
                <View style={styles.missedHintBanner}>
                  <Ionicons name="information-circle-outline" size={16} color="#991B1B" />
                  <Text style={[styles.missedHintText, { color: "#991B1B" }]}>
                    This scheme allows up to {missedPaymentSummary.allowedLimit} missed {installmentInfo.frequencyType === "daily" ? "days" : installmentInfo.frequencyType === "weekly" ? "weeks" : "months"}. Older overdue installments beyond this limit are locked. Tap any item below for details or Customer Care.
                  </Text>
                </View>
                {missedPaymentSummary.items
                  .filter((item) => !item.isAllowed)
                  .map((item) => (
                    <TouchableOpacity
                      key={`locked-${item.monthNumber}`}
                      activeOpacity={0.75}
                      onPress={() =>
                        setSelectedJourneyUnit({
                          key: `locked-${item.monthNumber}`,
                          label: `${installmentInfo.frequencyType === "daily" ? "D" : installmentInfo.frequencyType === "weekly" ? "W" : "M"}${item.labelNumber}`,
                          date: getLocalCalendarDate(item.dueDate) || new Date(),
                          phase: "fixed",
                          status: "locked",
                          payments: [],
                        })
                      }
                      style={[styles.missedRow, styles.missedRowDisabled]}
                    >
                      <View style={styles.missedCheckboxWrap}>
                        <View style={[styles.missedCheckbox, styles.missedCheckboxDisabled]}>
                          <Ionicons name="lock-closed" size={12} color="#7C3AED" />
                        </View>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.missedRowTitle, styles.missedRowTextDisabled]}>
                          {unitSingular} {item.labelNumber}
                        </Text>
                        {item.dueDate ? (
                          <Text style={styles.missedRowDate}>
                            {t("due")}: {formatDate(item.dueDate)} · Tap for reason
                          </Text>
                        ) : (
                          <Text style={styles.missedRowDate}>Tap for reason</Text>
                        )}
                      </View>
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        <Text style={[styles.missedRowAmount, styles.missedRowTextDisabled]}>
                          ₹{Number(item.amount).toLocaleString("en-IN")}
                        </Text>
                        <View style={[styles.missedStatusBadge, { backgroundColor: "#EDE9FE" }]}>
                          <Text style={[styles.missedStatusBadgeText, { color: "#6D28D9" }]}>
                            {t("notAllowed")}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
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
                            key={`${grp.key}-${idx}-${txn.transactionId ?? ""}`}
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
                key={`${txn.transactionId ?? "tx"}-${index}`}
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
      <StatusBar barStyle="dark-content" />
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
            {renderPaymentJourney()}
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
                  <Ionicons name={schemeClosureState === "deactivated" ? "close-circle" : schemeClosureState === "purchased" ? "checkmark-done-circle" : "ribbon"} size={16} color="#B8860B" />
                  <Text style={styles.maturedBadgeText}>
                    {schemeClosureState === "deactivated"
                      ? "Scheme Deactivated"
                      : schemeClosureState === "purchased"
                        ? "Scheme Purchased"
                        : (translations.schemeMatured || "Scheme Matured")}
                  </Text>
                </View>
              </View>
              <Text style={styles.maturedSubText} numberOfLines={2}>
                {schemeClosureState === "deactivated"
                  ? "This scheme has been deactivated. Contact your branch to understand the available settlement options."
                  : schemeClosureState === "purchased"
                    ? "This scheme has been settled for jewellery purchase. Visit your branch if you need any assistance."
                    : (translations.maturedCongratulations || "Congratulations! Your scheme has successfully matured. Visit our nearest branch showroom to purchase your favourite jewellery.")}
              </Text>
              {schemeClosureState !== "purchased" && (
                <TouchableOpacity
                  style={styles.redeemStoreBtn}
                  activeOpacity={0.85}
                  onPress={openRedemptionOptions}
                >
                  <Ionicons name="storefront" size={18} color="#FFF" />
                  <Text style={styles.redeemStoreBtnText}>
                    {schemeClosureState === "deactivated" ? "View Settlement Options" : (translations.redeemAtStore || "Redeem Jewellery at Showroom")}
                  </Text>
                </TouchableOpacity>
              )}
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
                    {translations.paySelected || "Pay Selected"} (
                    {selectedPayments.length +
                      (includeTodayWithMissed && selectedPayments.length === missedPaymentSummary.allowedCount ? 1 : 0)}
                    ) • ₹{totalSelectedAmount.toLocaleString("en-IN")}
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
              {(() => {
                const emiVal = Number(
                  missedApiData?.installmentAmount ??
                    params.emiAmount ??
                    inversement?.chits?.monthlyInstallment ??
                    inversement?.installmentAmount ??
                    0
                );
                const isCurrentAlreadyPaid = paymentJourney.some((u) => u.isCurrentPeriod && u.status === "paid");
                const canIncludeCurrent = !isCurrentAlreadyPaid && emiVal > 0;
                const currentUnit = paymentJourney.find((u) => u.isCurrentPeriod);
                const currentSlotNum = currentUnit ? currentUnit.label.replace(/^[DWM]/, "") : "";
                const currentPeriodLabel =
                  installmentInfo.frequencyType === "daily"
                    ? (currentSlotNum ? `Day ${currentSlotNum} (Current Day)` : "Current Day")
                    : installmentInfo.frequencyType === "weekly"
                      ? (currentSlotNum ? `Week ${currentSlotNum} (Current Week)` : "Current Week")
                      : (currentSlotNum ? `Month ${currentSlotNum} (Current Month)` : "Current Month");
                const payAllTotal = missedPaymentSummary.allowedTotalAmount + (canIncludeCurrent ? emiVal : 0);

                return (
                  <>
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
                        {missedPaymentSummary.allowedCount} (₹{missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN")})
                      </Text>
                    </View>
                    {canIncludeCurrent && (
                      <View style={styles.receiptRow}>
                        <Text style={[styles.receiptLabel, { color: "#15803D", fontWeight: "600" }]}>
                          {currentPeriodLabel}
                        </Text>
                        <Text style={[styles.receiptValue, { color: "#15803D" }]}>
                          ₹{emiVal.toLocaleString("en-IN")}
                        </Text>
                      </View>
                    )}
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptLabel}>{t("unallowedExpired")}</Text>
                      <Text style={[styles.receiptValue, { color: "#991B1B" }]}>
                        {missedPaymentSummary.unallowedCount}
                      </Text>
                    </View>
                    <View style={[styles.receiptRow, { borderTopWidth: 1, borderTopColor: "#EEE", paddingTop: 12, marginTop: 4 }]}>
                      <Text style={[styles.receiptLabel, { fontWeight: "700", color: "#111827" }]}>{t("totalPayable")}</Text>
                      <Text style={[styles.receiptValue, { fontSize: 16, fontWeight: "700", color: theme.colors.primary }]}>
                        ₹{payAllTotal.toLocaleString("en-IN")}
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
                          setSelectedPayments(allowed);
                          if (canIncludeCurrent) setIncludeTodayWithMissed(true);
                          setShowPayAllModal(false);
                          handleBulkPayment(allowed, canIncludeCurrent);
                        }}
                      >
                        <Text style={[styles.payAllBtnText, { fontSize: 14 }]}>
                          {t("proceedToPayAmount", {
                            amount: payAllTotal.toLocaleString("en-IN"),
                          })}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                );
              })()}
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
              {(() => {
                const emiVal = Number(
                  missedApiData?.installmentAmount ??
                    params.emiAmount ??
                    inversement?.chits?.monthlyInstallment ??
                    inversement?.installmentAmount ??
                    0
                );
                const isCurrentAlreadyPaid = paymentJourney.some((u) => u.isCurrentPeriod && u.status === "paid");
                const canIncludeCurrent = !isCurrentAlreadyPaid && emiVal > 0;
                const combinedTotal = missedPaymentSummary.allowedTotalAmount + (canIncludeCurrent ? emiVal : 0);
                const totalWithCurrentCount = missedPaymentSummary.allowedCount + (canIncludeCurrent ? 1 : 0);
                const currentUnit = paymentJourney.find((u) => u.isCurrentPeriod);
                const currentSlotNum = currentUnit ? currentUnit.label.replace(/^[DWM]/, "") : "";
                const currentPeriodLabel =
                  installmentInfo.frequencyType === "daily"
                    ? (currentSlotNum ? `Day ${currentSlotNum} (Current Day)` : "Today's Payment")
                    : installmentInfo.frequencyType === "weekly"
                      ? (currentSlotNum ? `Week ${currentSlotNum} (Current Week)` : "This Week's Payment")
                      : (currentSlotNum ? `Month ${currentSlotNum} (Current Month)` : "This Month's Payment");

                return (
                  <>
                    <View
                      style={{
                        backgroundColor: "#F8FAFC",
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: "#E2E8F0",
                        padding: 12,
                        marginBottom: 14,
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                        <Text style={{ fontSize: 13, color: "#475569", fontWeight: "600" }}>
                          {`Missed (${missedPaymentSummary.allowedCount} ${
                            installmentInfo.frequencyType === "daily"
                              ? missedPaymentSummary.allowedCount === 1 ? "day" : "days"
                              : installmentInfo.frequencyType === "weekly"
                              ? missedPaymentSummary.allowedCount === 1 ? "week" : "weeks"
                              : missedPaymentSummary.allowedCount === 1 ? "month" : "months"
                          })`}
                        </Text>
                        <Text style={{ fontSize: 13, color: "#1E293B", fontWeight: "700" }}>
                          ₹{missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN")}
                        </Text>
                      </View>
                      {canIncludeCurrent && (
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Text style={{ fontSize: 13, color: "#15803D", fontWeight: "600" }}>
                            {currentPeriodLabel}
                          </Text>
                          <Text style={{ fontSize: 13, color: "#15803D", fontWeight: "700" }}>
                            ₹{emiVal.toLocaleString("en-IN")}
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* Primary Button: Missed + Current (when unpaid) or Full Missed */}
                    <TouchableOpacity
                      style={[styles.payAllBtn, { paddingVertical: 13, alignItems: "center", marginBottom: 8 }]}
                      onPress={() => {
                        const allowed = missedPaymentSummary.items.filter((i) => i.isAllowed);
                        setShowPayChoiceModal(false);
                        handleBulkPayment(allowed, canIncludeCurrent);
                      }}
                    >
                      <Text style={[styles.payAllBtnText, { fontSize: 14 }]}>
                        {canIncludeCurrent
                          ? `Pay Missed + ${currentSlotNum ? `${installmentInfo.frequencyType === "daily" ? "Day" : installmentInfo.frequencyType === "weekly" ? "Week" : "Month"} ${currentSlotNum}` : "Current"} (${totalWithCurrentCount}) • ₹${combinedTotal.toLocaleString("en-IN")}`
                          : t("payFullMissed", {
                              count: missedPaymentSummary.allowedCount,
                              amount: missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN"),
                            })}
                      </Text>
                    </TouchableOpacity>

                    {/* Secondary Button: Missed Only */}
                    {canIncludeCurrent && (
                      <TouchableOpacity
                        style={{
                          paddingVertical: 11,
                          alignItems: "center",
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: "#CBD5E1",
                          backgroundColor: "#F8FAFC",
                          marginBottom: 8,
                        }}
                        onPress={() => {
                          const allowed = missedPaymentSummary.items.filter((i) => i.isAllowed);
                          setShowPayChoiceModal(false);
                          handleBulkPayment(allowed, false);
                        }}
                      >
                        <Text style={{ fontSize: 13, color: "#1E293B", fontWeight: "700" }}>
                          {`Pay Missed Only (${missedPaymentSummary.allowedCount}) • ₹${missedPaymentSummary.allowedTotalAmount.toLocaleString("en-IN")}`}
                        </Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={{ paddingVertical: 10, alignItems: "center" }}
                      onPress={() => setShowPayChoiceModal(false)}
                    >
                      <Text style={{ fontSize: 13, color: theme.colors.primary, fontWeight: "700" }}>
                        {t("cancelSelectManually")}
                      </Text>
                    </TouchableOpacity>
                  </>
                );
              })()}
            </View>
          </View>
        </View>
      </Modal>

      {/* Branch-aware redemption / settlement options */}
      <Modal
        visible={showRedemptionOptions}
        transparent
        animationType="slide"
        onRequestClose={() => setShowRedemptionOptions(false)}
      >
        <View style={styles.redemptionOverlay}>
          <View style={styles.redemptionModal}>
            <View style={styles.redemptionHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.redemptionTitle}>
                  {schemeClosureState === "deactivated" ? "Settlement Options" : "Showroom Redemption"}
                </Text>
                <Text style={styles.redemptionSubtitle}>
                  {schemeClosureState === "deactivated"
                    ? "Contact your assigned branch to confirm the available settlement option."
                    : "Visit your assigned branch to complete jewellery redemption."}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowRedemptionOptions(false)} style={styles.redemptionCloseButton}>
                <Ionicons name="close" size={22} color="#334155" />
              </TouchableOpacity>
            </View>

            {isLoadingRedemptionBranches ? (
              <View style={styles.redemptionLoading}>
                <ActivityIndicator color={theme.colors.primary} />
              </View>
            ) : redemptionBranches.length > 0 ? (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.redemptionList}>
                {redemptionBranches.map((branch: any) => {
                  const branchName = branch.branch_name || branch.branchName || branch.name || "Branch";
                  const address = branch.address || branch.branchAddress || [branch.city, branch.state].filter(Boolean).join(", ");
                  const phone = String(branch.phone || branch.branchPhone || branch.mobile || "").replace(/[^0-9+]/g, "");
                  const whatsappNumber = phone.replace(/\D/g, "");
                  const whatsappPhone = whatsappNumber.length === 10 ? `91${whatsappNumber}` : whatsappNumber;
                  const mapUrl = branch.location || branch.location_url || branch.map_url || "";

                  return (
                    <View key={String(branch.id || branchName)} style={styles.redemptionBranchCard}>
                      <View style={styles.redemptionBranchHeading}>
                        <Ionicons name="business" size={20} color={theme.colors.primary} />
                        <Text style={styles.redemptionBranchName}>{branchName}</Text>
                      </View>
                      {!!address && <Text style={styles.redemptionAddress}>{address}</Text>}
                      <View style={styles.redemptionActions}>
                        {!!phone && (
                          <TouchableOpacity style={[styles.redemptionAction, styles.redemptionCallAction]} onPress={() => Linking.openURL(`tel:${phone}`)}>
                            <Ionicons name="call" size={15} color="#FFF" />
                            <Text style={styles.redemptionActionText}>Call</Text>
                          </TouchableOpacity>
                        )}
                        {!!whatsappPhone && (
                          <TouchableOpacity
                            style={[styles.redemptionAction, styles.redemptionWhatsAppAction]}
                            onPress={() => Linking.openURL(`https://api.whatsapp.com/send?phone=${whatsappPhone}&text=${encodeURIComponent("Hello, I need help with my jewellery scheme settlement.")}`)}
                          >
                            <Ionicons name="logo-whatsapp" size={15} color="#FFF" />
                            <Text style={styles.redemptionActionText}>WhatsApp</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={[styles.redemptionAction, styles.redemptionDirectionsAction]}
                          onPress={() => mapUrl ? Linking.openURL(mapUrl) : router.push("/(app)/(tabs)/home/our_stores" as any)}
                        >
                          <Ionicons name="navigate" size={15} color="#1E293B" />
                          <Text style={styles.redemptionDirectionsText}>Directions</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.redemptionEmptyState}>
                <Ionicons name="storefront-outline" size={30} color="#64748B" />
                <Text style={styles.redemptionEmptyText}>Your branch details are unavailable right now. Please try again later.</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Calendar Schedule Pop-up Modal (Smooth Horizontal Paging Calendar with Start/End Bounds) */}
      {showCalendarModal && (() => {
        const minCalDateRaw = paymentJourney[0]?.date || getLocalCalendarDate(params.joiningDate || inversement?.joiningDate) || new Date();
        const maxCalDateRaw = paymentJourney[paymentJourney.length - 1]?.date || getLocalCalendarDate(params.maturityDate || inversement?.end_date) || minCalDateRaw;
        const startKey = getCalendarDateKey(minCalDateRaw) || "";
        const endKey = getCalendarDateKey(maxCalDateRaw) || "";
        const minCalYm = minCalDateRaw.getFullYear() * 12 + minCalDateRaw.getMonth();
        const maxCalYm = Math.max(minCalYm, maxCalDateRaw.getFullYear() * 12 + maxCalDateRaw.getMonth());
        const monthYms = Array.from({ length: maxCalYm - minCalYm + 1 }, (_, i) => minCalYm + i);

        const rawYm = calendarMonthDate.getFullYear() * 12 + calendarMonthDate.getMonth();
        const clampedYm = Math.min(maxCalYm, Math.max(minCalYm, rawYm));
        const activeMonthIndex = clampedYm - minCalYm;
        const calYear = Math.floor(clampedYm / 12);
        const calMonth = clampedYm % 12;
        const canGoPrevMonth = activeMonthIndex > 0;
        const canGoNextMonth = activeMonthIndex < monthYms.length - 1;
        const monthLabel = new Date(calYear, calMonth, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

        const goToMonthIndex = (targetIdx: number) => {
          const safeIdx = Math.min(monthYms.length - 1, Math.max(0, targetIdx));
          const ym = monthYms[safeIdx];
          setCalendarMonthDate(new Date(Math.floor(ym / 12), ym % 12, 1));
          if (calendarPagerWidth > 0) {
            calendarPagerRef.current?.scrollToIndex({ index: safeIdx, animated: true });
          }
        };

        const goPrevMonth = () => {
          if (canGoPrevMonth) goToMonthIndex(activeMonthIndex - 1);
        };
        const goNextMonth = () => {
          if (canGoNextMonth) goToMonthIndex(activeMonthIndex + 1);
        };
        const todayKey = getCalendarDateKey(new Date()) || "";
        const goToToday = () => {
          const now = new Date();
          const targetYm = now.getFullYear() * 12 + now.getMonth();
          let targetIdx = monthYms.indexOf(targetYm);
          if (targetIdx < 0) {
            targetIdx = targetYm <= monthYms[0] ? 0 : monthYms.length - 1;
          }
          goToMonthIndex(targetIdx);
        };

        const unitByDueDate = new Map<string, JourneyUnit>();
        paymentJourney.forEach((u) => {
          const k = getCalendarDateKey(u.date);
          if (k && !unitByDueDate.has(k)) unitByDueDate.set(k, u);
        });

        const paidByActualDate = new Map<string, { amount: number; count: number; payments: Transaction[]; unit: JourneyUnit | null; isLate: boolean; todayIncluded: boolean }>();
        chronologicalPayments.forEach((p) => {
          const pKey = getCalendarDateKey(p.paymentDate);
          if (!pKey) return;
          const matchingUnit = paymentJourney.find((u) =>
            u.payments.some((up) => String(up.paymentId || up.transactionId) === String(p.paymentId || p.transactionId))
          ) || null;
          const prev = paidByActualDate.get(pKey);
          paidByActualDate.set(pKey, {
            amount: (prev?.amount || 0) + (Number(p.amountPaid) || 0),
            count: (prev?.count || 0) + 1,
            payments: [...(prev?.payments || []), p],
            unit: prev?.unit || matchingUnit,
            isLate: Boolean(prev?.isLate || matchingUnit?.isLatePayment),
            todayIncluded: Boolean(prev?.todayIncluded || matchingUnit?.todayIncluded || (isFlexi && matchingUnit?.isCurrentPeriod)),
          });
        });

        const formatShortAmt = (amt: number) => {
          if (!amt || amt <= 0) return "";
          if (amt >= 100000) return `₹${(amt / 100000).toFixed(1)}L`;
          if (amt >= 10000) return `₹${Math.round(amt / 1000)}k`;
          return `₹${amt.toLocaleString("en-IN")}`;
        };

        const defaultEmiAmt = Number(params.emiAmount || inversement?.installmentAmount || 0);
        const pageW = calendarPagerWidth > 0 ? calendarPagerWidth : Math.max(260, Math.min(width - 48, 360));

        const renderMonthPage = ({ item: pageYm }: { item: number }) => {
          const pYear = Math.floor(pageYm / 12);
          const pMonth = pageYm % 12;
          const pStart = new Date(pYear, pMonth, 1);
          const daysInMonth = new Date(pYear, pMonth + 1, 0).getDate();
          const leadingBlanks = pStart.getDay();
          const totalCells = Math.ceil((leadingBlanks + daysInMonth) / 7) * 7;
          const cells = Array.from({ length: totalCells }, (_, idx) => {
            const dayNum = idx - leadingBlanks + 1;
            if (dayNum < 1 || dayNum > daysInMonth) return null;
            const d = new Date(pYear, pMonth, dayNum);
            const key = getCalendarDateKey(d) || "";
            return { dayNum, key, dueUnit: unitByDueDate.get(key) || null, actualPaid: paidByActualDate.get(key) || null };
          });

          return (
            <View style={{ width: pageW }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {cells.map((cell, idx) => {
                  if (!cell) {
                    return <View key={`blank-${pageYm}-${idx}`} style={{ width: "14.285%", padding: 2, height: 54 }} />;
                  }
                  const { dayNum, dueUnit, actualPaid } = cell;
                  const isStartDay = Boolean(startKey && cell.key === startKey);
                  const isEndDay = Boolean(endKey && cell.key === endKey);
                  const isTodayCell = Boolean(todayKey && cell.key === todayKey);
                  const isOutsideScheme = Boolean((startKey && cell.key < startKey) || (endKey && cell.key > endKey));

                  let bgColor = isOutsideScheme ? "#F8FAFC" : "#FFFBEB";
                  let borderColor = isOutsideScheme ? "#E2E8F0" : "#FDE68A";
                  let textColor = isOutsideScheme ? "#94A3B8" : "#334155";
                  let amtText = "";
                  let badgeText = "";
                  const useDueUnit = Boolean(!isFlexi && dueUnit);
                  const tapUnit = useDueUnit ? dueUnit : (actualPaid?.unit || dueUnit);
                  const effectiveActualPaid = !useDueUnit ? actualPaid : null;

                  if (useDueUnit && dueUnit) {
                    if (dueUnit.status === "paid") {
                      const isLate = Boolean(dueUnit.isLatePayment);
                      const paidOnDiffDay = Boolean(dueUnit.paidOnDate && dueUnit.paidOnDate !== cell.key);
                      if (paidOnDiffDay) {
                        // Due date covered by a payment made on another day: use light tint + "Pd <day>" (no duplicate ₹ amount)
                        bgColor = isLate ? "#F0FDFA" : "#ECFDF5";
                        borderColor = isLate ? "#5EEAD4" : "#6EE7B7";
                        textColor = isLate ? "#0F766E" : "#047857";
                        const paidDayNum = Number(String(dueUnit.paidOnDate).split("-")[2]);
                        amtText = Number.isFinite(paidDayNum) && paidDayNum > 0 ? `Pd ${paidDayNum}` : "Paid";
                      } else {
                        bgColor = isLate ? "#CCFBF1" : "#DCFCE7";
                        borderColor = isLate ? "#14B8A6" : "#15803D";
                        textColor = isLate ? "#0F766E" : "#166534";
                        const duePaidAmt =
                          typeof dueUnit.amountPaid === "number" && dueUnit.amountPaid > 0
                            ? dueUnit.amountPaid
                            : dueUnit.payments.reduce((s, p) => s + (Number(p.amountPaid) || 0), 0);
                        amtText = formatShortAmt(duePaidAmt);
                      }
                    } else if (dueUnit.isCurrentPeriod) {
                      bgColor = "#DBEAFE";
                      borderColor = "#2563EB";
                      textColor = "#1E40AF";
                      amtText = formatShortAmt(defaultEmiAmt);
                    } else if (dueUnit.status === "locked") {
                      bgColor = "#EDE9FE";
                      borderColor = "#7C3AED";
                      textColor = "#5B21B6";
                      amtText = formatShortAmt(defaultEmiAmt);
                    } else if (dueUnit.status === "missed") {
                      bgColor = "#FEE2E2";
                      borderColor = "#DC2626";
                      textColor = "#991B1B";
                      amtText = formatShortAmt(defaultEmiAmt);
                    } else {
                      bgColor = "#FEF3C7";
                      borderColor = "#F59E0B";
                      textColor = "#92400E";
                      amtText = formatShortAmt(defaultEmiAmt);
                    }
                  } else if (effectiveActualPaid) {
                    // Actual payment date: Dark Green for single/current payment, Teal if multiple/bulk payments on that day
                    const isBulkOrLate = effectiveActualPaid.count > 1;
                    bgColor = isBulkOrLate ? "#CCFBF1" : "#DCFCE7";
                    borderColor = isBulkOrLate ? "#0D9488" : "#15803D";
                    textColor = isBulkOrLate ? "#0F766E" : "#166534";
                    amtText = formatShortAmt(effectiveActualPaid.amount);
                    if (effectiveActualPaid.count > 1) badgeText = `×${effectiveActualPaid.count}`;
                  }

                  const canTapCell = Boolean(effectiveActualPaid || useDueUnit);
                  return (
                    <View key={cell.key} style={{ width: "14.285%", padding: 2 }}>
                      <TouchableOpacity
                        activeOpacity={canTapCell ? 0.7 : 1}
                        disabled={!canTapCell}
                        onPress={() => {
                          if (canTapCell) {
                            setCalendarDetail({
                              dateKey: cell.key,
                              dateObj: new Date(pYear, pMonth, dayNum),
                              payments: useDueUnit ? (dueUnit?.payments || []) : (effectiveActualPaid?.payments || []),
                              unit: tapUnit,
                            });
                          }
                        }}
                        style={{
                          height: 54,
                          borderRadius: 8,
                          backgroundColor: bgColor,
                          borderWidth: isStartDay || isEndDay || isTodayCell || dueUnit?.isCurrentPeriod || effectiveActualPaid ? 1.5 : 1,
                          borderColor: isTodayCell ? "#1D4ED8" : isStartDay ? "#0F766E" : isEndDay ? "#B45309" : borderColor,
                          alignItems: "center",
                          justifyContent: "center",
                          paddingHorizontal: 2,
                          opacity: isOutsideScheme && !effectiveActualPaid ? 0.5 : 1,
                        }}
                      >
                        {(isStartDay || isEndDay || (isTodayCell && amtText)) && (
                          <Text style={{ fontSize: 7, fontWeight: "800", color: isStartDay ? "#0F766E" : isEndDay ? "#B45309" : "#1D4ED8", letterSpacing: 0.3 }}>
                            {isStartDay ? "START" : isEndDay ? "END" : "TODAY"}
                          </Text>
                        )}
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: "700",
                              color: textColor,
                              textDecorationLine: isOutsideScheme && !effectiveActualPaid ? "line-through" : "none",
                            }}
                          >
                            {dayNum}
                          </Text>
                          {badgeText ? (
                            <Text style={{ fontSize: 8, fontWeight: "800", color: textColor }}>{badgeText}</Text>
                          ) : null}
                        </View>
                        {amtText ? (
                          <Text numberOfLines={1} style={{ fontSize: 9, fontWeight: "700", color: textColor, marginTop: 1 }}>
                            {amtText}
                          </Text>
                        ) : isTodayCell ? (
                          <Text numberOfLines={1} style={{ fontSize: 7.5, fontWeight: "800", color: "#1D4ED8", marginTop: 1 }}>
                            TODAY
                          </Text>
                        ) : null}
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        };

        return (
          <Modal
            visible={showCalendarModal}
            transparent
            animationType="fade"
            onRequestClose={() => setShowCalendarModal(false)}
          >
            <View style={styles.modalOverlay}>
              <View style={[styles.modalContent, { maxHeight: "88%", paddingHorizontal: 12 }]}>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>Payment Calendar</Text>
                    <Text style={styles.journeyModalDate}>
                      {`${installmentInfo.frequencyType.toUpperCase()} · ${formatDate(minCalDateRaw)} → ${formatDate(maxCalDateRaw)}`}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <TouchableOpacity
                      onPress={goToToday}
                      activeOpacity={0.75}
                      style={{
                        backgroundColor: "#EFF6FF",
                        borderWidth: 1,
                        borderColor: "#BFDBFE",
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 14,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "700", color: "#1D4ED8" }}>Today</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowCalendarModal(false)}>
                      <Ionicons name="close" size={24} color="#334155" />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Month Navigation */}
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, backgroundColor: "#F8FAFC", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }}>
                  <TouchableOpacity
                    onPress={goPrevMonth}
                    disabled={!canGoPrevMonth}
                    style={{ padding: 6, opacity: canGoPrevMonth ? 1 : 0.3 }}
                  >
                    <Ionicons name="chevron-back" size={20} color="#1E293B" />
                  </TouchableOpacity>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#0F172A" }}>{monthLabel}</Text>
                  <TouchableOpacity
                    onPress={goNextMonth}
                    disabled={!canGoNextMonth}
                    style={{ padding: 6, opacity: canGoNextMonth ? 1 : 0.3 }}
                  >
                    <Ionicons name="chevron-forward" size={20} color="#1E293B" />
                  </TouchableOpacity>
                </View>

                {/* Weekday Header */}
                <View style={{ flexDirection: "row", marginBottom: 4 }}>
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                    <Text key={d} style={{ flex: 1, textAlign: "center", fontSize: 11, fontWeight: "700", color: "#64748B" }}>
                      {d}
                    </Text>
                  ))}
                </View>

                {/* Smooth Horizontal Paging Calendar Grid */}
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 10 }}>
                  <View
                    onLayout={(e) => {
                      const w = Math.floor(e.nativeEvent.layout.width);
                      if (w > 0 && w !== calendarPagerWidth) {
                        setCalendarPagerWidth(w);
                      }
                    }}
                  >
                    <FlatList
                      ref={calendarPagerRef}
                      data={monthYms}
                      keyExtractor={(item) => String(item)}
                      horizontal
                      pagingEnabled
                      showsHorizontalScrollIndicator={false}
                      bounces={false}
                      initialScrollIndex={activeMonthIndex}
                      getItemLayout={(_data, index) => ({ length: pageW, offset: pageW * index, index })}
                      onMomentumScrollEnd={(e) => {
                        const offsetX = e.nativeEvent.contentOffset.x;
                        const newIdx = Math.min(monthYms.length - 1, Math.max(0, Math.round(offsetX / pageW)));
                        const ym = monthYms[newIdx];
                        if (ym !== undefined) {
                          setCalendarMonthDate(new Date(Math.floor(ym / 12), ym % 12, 1));
                        }
                      }}
                      renderItem={renderMonthPage}
                    />
                  </View>

                  {/* 6-Color Legend inside Calendar Pop-up */}
                  <View style={[styles.journeyLegendRow, { marginTop: 12 }]}>
                    <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#15803D" }]} /><Text style={styles.journeyLegendText}>Paid</Text></View>
                    <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#14B8A6" }]} /><Text style={styles.journeyLegendText}>Late / Bulk</Text></View>
                    {!isFlexi && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#2563EB" }]} /><Text style={styles.journeyLegendText}>Current</Text></View>}
                    {!isFlexi && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#DC2626" }]} /><Text style={styles.journeyLegendText}>Missed</Text></View>}
                    {!isFlexi && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#7C3AED" }]} /><Text style={styles.journeyLegendText}>Unallowed</Text></View>}
                    {!isFlexi && <View style={styles.journeyLegendItem}><View style={[styles.journeyLegendDot, { backgroundColor: "#CBD5E1" }]} /><Text style={styles.journeyLegendText}>Upcoming</Text></View>}
                  </View>
                </ScrollView>

                {/* Stacked Date Detail Sheet OVER Calendar (keeps Calendar open) */}
                {calendarDetail && (
                  <View style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    top: 0,
                    backgroundColor: "rgba(15, 23, 42, 0.55)",
                    justifyContent: "flex-end",
                    borderRadius: 16,
                  }}>
                    <View style={{
                      backgroundColor: "#FFF",
                      borderTopLeftRadius: 18,
                      borderTopRightRadius: 18,
                      padding: 16,
                      maxHeight: "78%",
                    }}>
                      <View style={styles.modalHeader}>
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.modalTitle}>
                            {formatDate(calendarDetail.dateObj)}
                            {!isFlexi && calendarDetail.unit?.paidOnDate && calendarDetail.unit.paidOnDate !== calendarDetail.dateKey
                              ? " (Due Date)"
                              : calendarDetail.payments.length > 0
                                ? " (Paid Date)"
                                : ""}
                          </Text>
                          <Text style={styles.journeyModalDate}>
                            {calendarDetail.payments.length > 0
                              ? (!isFlexi && calendarDetail.unit?.paidOnDate && calendarDetail.unit.paidOnDate !== calendarDetail.dateKey
                                  ? `Paid on ${formatDate(calendarDetail.unit.paidOnDate)} · Share: ₹${(calendarDetail.unit.amountPaid || defaultEmiAmt).toLocaleString("en-IN")}`
                                  : `Total Paid: ₹${calendarDetail.payments.reduce((s, p) => s + (Number(p.amountPaid) || 0), 0).toLocaleString("en-IN")} (${calendarDetail.payments.length} payment${calendarDetail.payments.length > 1 ? "s" : ""})`)
                              : `${calendarDetail.unit?.status === "locked"
                                  ? "Unallowed Missed"
                                  : calendarDetail.unit?.status === "missed"
                                    ? "Missed Installment"
                                    : calendarDetail.unit?.isCurrentPeriod
                                      ? "Current Due"
                                      : "Scheduled"} · ₹${defaultEmiAmt.toLocaleString("en-IN")}`}
                          </Text>
                        </View>
                        <TouchableOpacity onPress={() => setCalendarDetail(null)}>
                          <Ionicons name="close" size={22} color="#334155" />
                        </TouchableOpacity>
                      </View>
                      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
                        {calendarDetail.payments.length > 0 ? (
                          calendarDetail.payments.map((p, idx) => (
                            <TouchableOpacity
                              key={String(p.paymentId || p.transactionId || idx)}
                              style={styles.flexiDropdownRow}
                              onPress={() => {
                                setCalendarDetail(null);
                                setShowCalendarModal(false);
                                setSelectedTransaction(p);
                              }}
                            >
                              <View>
                                <Text style={styles.flexiDropdownDate}>
                                  ₹{(Number(p.amountPaid) || 0).toLocaleString("en-IN")}
                                </Text>
                                <Text style={styles.flexiDropdownMode}>{p.paymentMode || "Online"}</Text>
                              </View>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.primary }}>Receipt</Text>
                                <Ionicons name="chevron-forward" size={14} color={theme.colors.primary} />
                              </View>
                            </TouchableOpacity>
                          ))
                        ) : calendarDetail.unit?.status === "locked" ? (
                          <View style={{ gap: 10 }}>
                            <Text style={styles.journeyModalDescription}>
                              {`Allowed Missed Limit: ${missedPaymentSummary.allowedLimit} ${installmentInfo.frequencyType === "daily" ? "Days" : installmentInfo.frequencyType === "weekly" ? "Weeks" : "Months"}. Please contact Customer Care for assistance.`}
                            </Text>
                            <SupportContactCard />
                          </View>
                        ) : (
                          <View style={{ gap: 10 }}>
                            <Text style={styles.journeyModalDescription}>
                              {calendarDetail.unit?.status === "missed"
                                ? "This installment was missed. You can clear pending missed payments directly below."
                                : calendarDetail.unit?.isCurrentPeriod
                                  ? "This installment is currently due."
                                  : "Scheduled for a future date."}
                            </Text>
                            {(calendarDetail.unit?.status === "missed" || calendarDetail.unit?.isCurrentPeriod) && (
                              <TouchableOpacity
                                style={[styles.payAllBtn, { paddingVertical: 11, alignItems: "center" }]}
                                onPress={() => {
                                  setCalendarDetail(null);
                                  setShowCalendarModal(false);
                                  if (missedPaymentSummary.allowedCount > 0) {
                                    setShowPayChoiceModal(true);
                                  } else {
                                    PaymentNow();
                                  }
                                }}
                              >
                                <Text style={[styles.payAllBtnText, { fontSize: 13 }]}>
                                  {calendarDetail.unit?.status === "missed" ? "Pay Missed Payments" : "Pay Now"}
                                </Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        )}
                      </ScrollView>
                    </View>
                  </View>
                )}
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* Day / installment detail from the payment journey */}
      {selectedJourneyUnit && (
        <Modal
          visible={!!selectedJourneyUnit}
          transparent
          animationType="fade"
          onRequestClose={() => setSelectedJourneyUnit(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>
                    {selectedJourneyUnit.label.startsWith("M")
                      ? (selectedJourneyUnit.phase === "flexi" ? `Month ${selectedJourneyUnit.label.replace("M", "")}` : `Installment ${selectedJourneyUnit.label.replace("M", "")}`)
                      : selectedJourneyUnit.label.startsWith("W")
                        ? `Week ${selectedJourneyUnit.label.replace("W", "")}`
                        : `Day ${selectedJourneyUnit.label.replace("D", "")}`}
                  </Text>
                  <Text style={styles.journeyModalDate}>{formatDate(selectedJourneyUnit.date)}</Text>
                </View>
                <TouchableOpacity onPress={() => setSelectedJourneyUnit(null)}>
                  <Ionicons name="close" size={24} color="#334155" />
                </TouchableOpacity>
              </View>
              <View style={styles.modalBody}>
                {selectedJourneyUnit.payments.length > 0 ? (
                  <>
                    <Text style={styles.journeyModalStatus}>
                      {selectedJourneyUnit.isLatePayment
                        ? `Paid Late (${selectedJourneyUnit.delayDays || 0} day${selectedJourneyUnit.delayDays === 1 ? "" : "s"} delayed)`
                        : selectedJourneyUnit.isCurrentPeriod
                          ? "Current Period Paid ✓"
                          : "Payment successful"}
                    </Text>
                    <Text style={styles.journeyModalAmount}>
                      ₹{selectedJourneyUnit.payments.reduce((total, payment) => total + (Number(payment.amountPaid) || 0), 0).toLocaleString("en-IN")}
                    </Text>
                    {selectedJourneyUnit.paidOnDate && (
                      <Text style={[styles.journeyModalDate, { marginBottom: 8 }]}>
                        Paid on: {formatDate(selectedJourneyUnit.paidOnDate)}
                        {(selectedJourneyUnit.sameDayPaidCount || 0) > 1
                          ? ` · ${selectedJourneyUnit.sameDayPaidCount} installments paid on this date${selectedJourneyUnit.todayIncluded ? " (Today's payment included ✓)" : ""}`
                          : ""}
                      </Text>
                    )}
                    {Array.from(
                      new Map(
                        selectedJourneyUnit.payments.map((p, i) => [
                          String(p.paymentId || p.transactionId || `idx-${i}`),
                          p,
                        ])
                      ).values()
                    ).map((payment, index, uniqueList) => (
                      <TouchableOpacity
                        key={String(payment.paymentId || payment.transactionId || index)}
                        style={styles.journeyViewPaymentButton}
                        onPress={() => {
                          setSelectedJourneyUnit(null);
                          setSelectedTransaction(payment);
                        }}
                      >
                        <Text style={styles.journeyViewPaymentText}>
                          {uniqueList.length > 1
                            ? `View payment receipt #${index + 1}`
                            : "View payment receipt"}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : selectedJourneyUnit.phase === "flexi" ? (
                  <Text style={styles.journeyModalDescription}>No payment was made on this day. Flexi payments can be made on any available day in this phase.</Text>
                ) : selectedJourneyUnit.status === "locked" ? (
                  <View style={{ gap: 12 }}>
                    <View style={{ backgroundColor: "#F5F3FF", borderRadius: 10, padding: 12, borderWidth: 1, borderColor: "#DDD6FE" }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
                        <Ionicons name="lock-closed" size={16} color="#6D28D9" />
                        <Text style={{ fontSize: 13, fontWeight: "700", color: "#5B21B6" }}>
                          Unallowed Missed Installment
                        </Text>
                      </View>
                      <Text style={styles.journeyModalDescription}>
                        {`Scheme: ${schemesData?.SCHEMENAME || params.schemeName || "Fixed Scheme"} (${installmentInfo.frequencyType.toUpperCase()})\nAllowed Missed Limit: ${missedPaymentSummary.allowedLimit} ${installmentInfo.frequencyType === "daily" ? "Days" : installmentInfo.frequencyType === "weekly" ? "Weeks" : "Months"}\nTotal Missed: ${missedPaymentSummary.totalPendingCount}\n\nThis installment exceeds the scheme's allowed missed-payment limit, so it cannot be paid directly in the app. Please contact Customer Care for assistance.`}
                      </Text>
                    </View>
                    <SupportContactCard />
                  </View>
                ) : selectedJourneyUnit.status === "missed" ? (
                  <Text style={styles.journeyModalDescription}>This scheduled payment was missed. Use the eligible missed-payment options on this screen to clear it.</Text>
                ) : selectedJourneyUnit.status === "pending" ? (
                  <Text style={styles.journeyModalDescription}>This fixed installment is pending. Use the payment options on this screen to clear eligible installments.</Text>
                ) : (
                  <Text style={styles.journeyModalDescription}>This fixed installment is scheduled for a future date.</Text>
                )}
              </View>
            </View>
          </View>
        </Modal>
      )}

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

  journeyCard: {
    backgroundColor: theme.colors.surface || "#FFFFFF",
    borderWidth: 1,
    borderColor: theme.colors.border || "#E5E7EB",
    borderRadius: 16,
    padding: 14,
  },
  journeySubtitle: {
    color: theme.colors.textSecondary || "#64748B",
    fontSize: 12,
    marginTop: 3,
  },
  journeyCountPill: {
    backgroundColor: "#ECFDF3",
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  journeyCountText: {
    color: "#15803D",
    fontSize: 12,
    fontWeight: "700",
  },
  journeyPhaseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  journeyPhasePill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  journeyFlexiPill: { backgroundColor: "#FEF3C7" },
  journeyFixedPill: { backgroundColor: "#E0E7FF" },
  journeyFlexiText: { color: "#A16207", fontSize: 11, fontWeight: "700" },
  journeyFixedText: { color: "#4338CA", fontSize: 11, fontWeight: "700" },
  journeyTrackContent: { paddingVertical: 16, paddingRight: 8 },
  journeyTrack: { flexDirection: "row", alignItems: "center", gap: 3 },
  journeyUnit: {
    width: 12,
    height: 28,
    borderRadius: 4,
  },
  journeyFixedUnit: {
    width: 48,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    paddingHorizontal: 3,
  },
  journeyFixedUnitText: { color: "#FFFFFF", fontSize: 10.5, fontWeight: "800", lineHeight: 13 },
  journeyFixedUnitDateText: { color: "rgba(255,255,255,0.92)", fontSize: 8.5, fontWeight: "600", marginTop: 1 },
  flexiJourneyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    gap: 2,
  },
  flexiMonthNode: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  flexiCountBadge: {
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 4,
  },
  flexiCountBadgeActive: { color: "#15803D" },
  flexiCountBadgeEmpty: { color: "#94A3B8" },
  flexiDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  flexiDotSelected: {
    borderWidth: 2,
    borderColor: "#0F172A",
    transform: [{ scale: 1.2 }],
  },
  flexiMonthLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
    marginTop: 4,
  },
  flexiMonthLabelSelected: {
    color: "#0F172A",
    fontWeight: "800",
  },
  flexiDropdownCard: {
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    marginBottom: 10,
  },
  flexiDropdownHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  flexiDropdownTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
  },
  flexiDropdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  flexiDropdownDate: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#1E293B",
  },
  flexiDropdownMode: {
    fontSize: 11,
    color: "#64748B",
  },
  flexiDropdownAmt: {
    fontSize: 13,
    fontWeight: "700",
    color: "#15803D",
  },
  flexiDropdownEmpty: {
    fontSize: 12,
    color: "#64748B",
    paddingVertical: 4,
  },
  journeyDatesRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  journeyDateText: { color: theme.colors.textSecondary || "#64748B", fontSize: 11 },
  journeyLegendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 12,
  },
  journeyLegendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  journeyLegendDot: { width: 8, height: 8, borderRadius: 4 },
  journeyLegendText: { color: theme.colors.textSecondary || "#64748B", fontSize: 11 },
  bonusJourneyCard: {
    backgroundColor: "#FFFBEB",
    borderRadius: 12,
    padding: 10,
    marginTop: 14,
  },
  bonusJourneyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bonusJourneyTitle: { color: "#92400E", fontSize: 13, fontWeight: "700" },
  bonusJourneyCurrent: { color: "#15803D", fontSize: 12, fontWeight: "700" },
  bonusSlabRow: { gap: 8, paddingTop: 10, paddingRight: 4 },
  bonusSlabChip: {
    backgroundColor: "#FFFFFF",
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  bonusSlabRange: { color: "#6B7280", fontSize: 10 },
  bonusSlabRate: { color: "#92400E", fontSize: 12, fontWeight: "700", marginTop: 2 },
  journeyModalDate: { color: "#64748B", fontSize: 12, marginTop: 2 },
  journeyModalStatus: { color: "#15803D", fontSize: 14, fontWeight: "700" },
  journeyModalAmount: { color: theme.colors.textDark || "#111827", fontSize: 24, fontWeight: "800", marginTop: 6 },
  journeyModalDescription: { color: "#475569", fontSize: 14, lineHeight: 21 },
  journeyViewPaymentButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: 10,
    alignItems: "center",
    paddingVertical: 11,
    marginTop: 16,
  },
  journeyViewPaymentText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },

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
  redemptionOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'flex-end',
  },
  redemptionModal: {
    backgroundColor: '#F8FAFC',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    maxHeight: '78%',
  },
  redemptionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 14,
  },
  redemptionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  redemptionSubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: '#475569',
  },
  redemptionCloseButton: {
    padding: 6,
    borderRadius: 18,
    backgroundColor: '#E2E8F0',
  },
  redemptionLoading: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
  },
  redemptionList: {
    gap: 10,
    paddingBottom: 8,
  },
  redemptionBranchCard: {
    backgroundColor: '#FFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  redemptionBranchHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  redemptionBranchName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  redemptionAddress: {
    marginTop: 7,
    fontSize: 12,
    lineHeight: 17,
    color: '#64748B',
  },
  redemptionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  redemptionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 18,
  },
  redemptionCallAction: {
    backgroundColor: theme.colors.primary || '#850111',
  },
  redemptionWhatsAppAction: {
    backgroundColor: '#25D366',
  },
  redemptionDirectionsAction: {
    backgroundColor: '#E2E8F0',
  },
  redemptionActionText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  redemptionDirectionsText: {
    color: '#1E293B',
    fontSize: 12,
    fontWeight: '700',
  },
  redemptionEmptyState: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  redemptionEmptyText: {
    color: '#64748B',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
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
