import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  Modal,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  SectionList,
  Platform,
  StatusBar,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { moderateScale } from "react-native-size-matters";
import { theme } from "@/constants/theme";
import api, { userAPI } from "@/services/api";
import useGlobalStore, { useAppTheme, getAppConfig } from "@/store/global.store";
import { useTranslation } from "@/hooks/useTranslation";
import { useAppVisibility } from "@/hooks/useAppVisibility";
import { logger } from '@/utils/logger';
import FocusAwareStatusBar from "@/common/components/FocusAwareStatusBar";

// Utility function to format date
const formatDate = (dateString: string, t: (key: string) => string) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return dateString;

  const now = new Date();
  // Normalize both dates to midnight local time to compare calendar days accurately
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const diffTime = today.getTime() - itemDate.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays <= 0) {
    return t("today");
  } else if (diffDays === 1) {
    return t("notificationYesterday");
  } else {
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
};

// Regex rates parser
const parseRates = (message: string) => {
  const getMatch = (regexes: RegExp[]) => {
    for (const regex of regexes) {
      const match = message.match(regex);
      if (match) return match[1];
    }
    return null;
  };

  const k22 = getMatch([
    /22\s*[kK]\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/,
    /22\s*Carat\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
    /22\s*ct\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
  ]);

  const k18 = getMatch([
    /18\s*[kK]\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/,
    /18\s*Carat\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
    /18\s*ct\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
  ]);

  const k14 = getMatch([
    /14\s*[kK]\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/,
    /14\s*Carat\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
    /14\s*ct\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
  ]);

  const silver = getMatch([
    /silver\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
    /வெள்ளி\s*:?\s*(?:₹|Rs\.?)?\s*([\d,]+)/i,
  ]);

  return { k22, k18, k14, silver };
};

// Colors mapping helper for notifications category (Royal Maroon & Gold V2 palette)
const getCategoryColors = (type: string) => {
  switch (normalizeNotificationType(type)) {
    case "offer":
    case "offers":
    case "new_offer":
      return {
        border: "#7B0D3E",
        bg: "#FFF1F2",
        iconColor: "#7B0D3E",
      };
    case "transaction":
    case "transactions":
    case "payment_success":
      return {
        border: "#047857",
        bg: "#ECFDF5",
        iconColor: "#047857",
      };
    case "reminder":
    case "reminders":
    case "due_reminder":
    case "installment_reminder":
    case "missed_payment":
      return {
        border: "#B45309",
        bg: "#FFF7ED",
        iconColor: "#B45309",
      };
    case "reward":
    case "rewards":
    case "referral_reward":
    case "customer_referral_reward":
      return {
        border: "#D4AF37",
        bg: "#FEF3C7",
        iconColor: "#92400E",
      };
    case "rate":
    case "rates":
    case "rate_update":
      return {
        border: "#D4AF37",
        bg: "#FFF9E8",
        iconColor: "#B45309",
      };
    default:
      return {
        border: "#7B0D3E",
        bg: "rgba(133, 1, 17, 0.08)",
        iconColor: "#7B0D3E",
      };
  }
};

const normalizeNotificationType = (type?: string) =>
  String(type || "general")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_") || "general";

const notificationTypePresentation = (type: string, t: (key: string) => string) => {
  switch (normalizeNotificationType(type)) {
    case "rate":
    case "rates":
    case "rate_update":
      return { label: t("notificationTypeRates"), icon: "trending-up-outline" };
    case "offer":
    case "offers":
    case "new_offer":
      return { label: t("offers"), icon: "gift-outline" };
    case "reward":
    case "rewards":
    case "referral_reward":
    case "customer_referral_reward":
      return { label: t("rewards"), icon: "trophy-outline" };
    case "payment_success":
    case "transaction":
    case "transactions":
      return { label: t("notificationTypePayments"), icon: "wallet-outline" };
    case "missed_payment":
      return { label: t("notificationTypeMissedPayments"), icon: "alert-circle-outline" };
    case "due_reminder":
    case "installment_reminder":
    case "reminder":
    case "reminders":
      return { label: t("notificationTypePaymentReminders"), icon: "calendar-outline" };
    case "scheme_matured":
      return { label: t("notificationTypeMaturedSchemes"), icon: "ribbon-outline" };
    case "collection":
    case "new_collection":
      return { label: t("notificationTypeCollections"), icon: "albums-outline" };
    default:
      return { label: t("notificationTypeGeneral"), icon: "notifications-outline" };
  }
};

// Types
interface Notification {
  id: number;
  title: string;
  message: string;
  type: string;
  created_at: string;
  updated_at: string;
  status: "read" | "unread";
}

// API Response type - object with categorized notifications
type NotificationResponse = {
  [key: string]: Notification[];
};

// Redesigned Standalone Notification Card Component
const NotificationItem = React.memo(
  ({
    item,
    index,
    onPress,
    onDelete,
    showSilver,
    liveRates,
    unreadLabel,
  }: {
    item: Notification;
    index: number;
    onPress: (id: string) => void;
    onDelete: (id: string) => void;
    showSilver: boolean;
    liveRates: any;
    unreadLabel: string;
  }) => {
    const { t } = useTranslation();
    const isUnread = item.status === "unread";
    const categoryColors = getCategoryColors(item.type);
    const normalizedType = normalizeNotificationType(item.type);
    const isRateType = ["rate", "rates", "rate_update"].includes(normalizedType);

    const getCategoryIcon = (type: string) => {
      switch (normalizeNotificationType(type)) {
        case "offer":
        case "offers":
          return "gift-outline";
        case "transaction":
        case "transactions":
        case "payment_success":
          return "wallet-outline";
        case "reminder":
        case "reminders":
        case "due_reminder":
        case "installment_reminder":
          return "calendar-outline";
        case "alert":
        case "alerts":
          return "alert-circle-outline";
        case "rate":
        case "rates":
        case "rate_update":
          return "trending-up-outline";
        case "blog":
        case "blogs":
          return "document-text-outline";
        default:
          return "notifications-outline";
      }
    };

    const renderRightActions = () => {
      return (
        <TouchableOpacity
          style={{
            backgroundColor: '#FF4B4B',
            justifyContent: 'center',
            alignItems: 'center',
            width: 80,
            height: '85%',
            alignSelf: 'center',
            borderRadius: 16,
            marginRight: 4,
          }}
          onPress={() => onDelete(item.id.toString())}
        >
          <Ionicons name="trash-outline" size={24} color="white" />
        </TouchableOpacity>
      );
    };

    // Layout for Rate Notifications
    const renderRateLayout = () => {
      const parsed = parseRates(item.message);
      // Fallback hierarchy: parsed from text -> live API -> standard placeholders
      const k22 = parsed.k22 || liveRates?.gold_rate || "14,650";
      const k18 = parsed.k18 || liveRates?.gold_rate_18 || "12,224";
      const k14 = parsed.k14 || liveRates?.gold_rate_14 || "9,372";
      const silver = parsed.silver || liveRates?.silver_rate || "95";

      return (
        <View style={{ width: '100%' }}>
          {/* Header Row */}
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
            <View style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              backgroundColor: '#FFF9E8',
              borderWidth: 1,
              borderColor: 'rgba(212, 175, 55, 0.35)',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 10
            }}>
              <Ionicons name="trending-up" size={18} color="#B45309" />
            </View>
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#1A1A1A", flex: 1 }}>
              {item.title}
            </Text>
          </View>

          {/* Subtitle */}
          <Text style={{ fontSize: 13, color: "#6B7280", marginBottom: 12 }}>
            {item.message}
          </Text>

          {/* Gold and silver rates are deliberately separated for quick scanning. */}
          <View style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 14,
            borderWidth: 1,
            borderColor: '#E5E7EB',
            padding: 8,
            flexDirection: 'row',
            marginBottom: 12,
          }}>
            <View style={{ flex: 1, backgroundColor: '#FFF9E8', borderRadius: 10, padding: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#854D0E', marginBottom: 8 }}>{t("gold").toUpperCase()}</Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                {[
                  ['22K', k22],
                  ['18K', k18],
                  ['14K', k14],
                ].map(([label, rate]) => (
                  <View key={label} style={{ alignItems: 'center', flex: 1 }}>
                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#8A6420' }}>{label}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#1A1A1A', marginTop: 2 }}>₹{rate}/g</Text>
                  </View>
                ))}
              </View>
            </View>
            {showSilver && (
              <View style={{ width: 92, marginLeft: 8, backgroundColor: '#F8FAFC', borderRadius: 10, padding: 10, justifyContent: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#475569', marginBottom: 5 }}>{t("silver").toUpperCase()}</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#1A1A1A' }}>₹{silver}/g</Text>
              </View>
            )}
          </View>

          {/* Footer Actions */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Ionicons name="time-outline" size={13} color="#9CA3AF" />
              <Text style={{ fontSize: 11, color: "#9CA3AF", marginLeft: 4 }}>
                {formatDate(item.created_at, t)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#7B0D3E', marginRight: 4 }}>
                {t("notificationViewRates")}
              </Text>
              <Ionicons name="arrow-forward" size={14} color="#7B0D3E" />
            </View>
          </View>
        </View>
      );
    };

    // Layout for general notifications (Offers, Reminders, Transactions, Rewards)
    const renderGeneralLayout = () => {
      return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", width: '100%' }}>
          {/* Left Category Squircle Icon */}
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: categoryColors.bg,
              borderWidth: 1,
              borderColor: 'rgba(212, 175, 55, 0.22)',
              alignItems: "center",
              justifyContent: "center",
              marginRight: 12,
              marginTop: 2,
            }}
          >
            <Ionicons
              name={getCategoryIcon(item.type) as any}
              size={20}
              color={categoryColors.iconColor}
            />
          </View>

          {/* Card Body */}
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: moderateScale(14),
                fontWeight: "700",
                color: "#1A1A1A",
                marginBottom: 4,
                lineHeight: 20,
              }}
              numberOfLines={2}
            >
              {item.title}
            </Text>
            <Text
              style={{
                fontSize: moderateScale(12),
                color: "#57534E",
                lineHeight: 18,
                marginBottom: 8,
              }}
              numberOfLines={3}
            >
              {item.message}
            </Text>

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Ionicons name="time-outline" size={13} color="#9CA3AF" />
                <Text style={{ fontSize: 11, color: "#9CA3AF", marginLeft: 4 }}>
                  {formatDate(item.created_at, t)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={14} color="#C4B5A0" />
            </View>
          </View>
        </View>
      );
    };

    return (
      <View style={{ marginBottom: 10 }}>
        <Pressable
          onPress={() => onPress(item.id.toString())}
          style={({ pressed }) => ({
            backgroundColor: isUnread ? '#FFFDF8' : '#FFFFFF',
            padding: 14,
            borderRadius: 16,
            shadowColor: "#7B0D3E",
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: isUnread ? 0.06 : 0.03,
            shadowRadius: 5,
            elevation: 2,
            borderWidth: 1,
            borderColor: isUnread ? 'rgba(212, 175, 55, 0.5)' : '#EFECE6',
            borderLeftWidth: isUnread ? 3.5 : 1,
            borderLeftColor: isUnread ? '#7B0D3E' : '#EFECE6',
            transform: [{ scale: pressed ? 0.99 : 1 }],
          })}
        >
          {isUnread && (
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: 'rgba(133, 1, 17, 0.08)',
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 10,
              alignSelf: "flex-start",
              marginBottom: 8,
            }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: '#7B0D3E', marginRight: 5 }} />
              <Text style={{ fontSize: 9.5, color: '#7B0D3E', fontWeight: "800", letterSpacing: 0.3 }}>{unreadLabel}</Text>
            </View>
          )}

          {isRateType ? renderRateLayout() : renderGeneralLayout()}
        </Pressable>
      </View>
    );
  }
);

// Main Notifications Screen Redesign
export default function NotificationsScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const { notificationId: openedNotificationId } = useLocalSearchParams<{ notificationId?: string }>();
  const { user, setUnreadNotificationsCount } = useGlobalStore();
  const { isVisible } = useAppVisibility();
  const { t, locale } = useTranslation();
  
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [categorizedNotifications, setCategorizedNotifications] = useState<NotificationResponse>({});
  const [selectedNotification, setSelectedNotification] = useState<Notification | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [liveRates, setLiveRates] = useState<any>(null);

  const showSilver = isVisible("showSilverRate");
  const unreadCount = notifications.filter((n) => n.status === "unread").length;

  const filterOptions = useMemo(() => {
    const types = Array.from(new Set(notifications.map((item) => normalizeNotificationType(item.type))));
    const typeOptions = types.map((type) => ({ value: type, ...notificationTypePresentation(type, t) }));

    return typeOptions.length > 1
      ? [{ label: t("notificationFilterAll"), value: "all", icon: "grid-outline" }, ...typeOptions]
      : typeOptions;
  }, [notifications, t, locale]);

  useEffect(() => {
    if (filterOptions.length > 0 && !filterOptions.some((option) => option.value === activeFilter)) {
      setActiveFilter(filterOptions[0].value);
    }
  }, [filterOptions, activeFilter]);

  // Fetch lightweight fallback Gold & Silver Rates from /rates only (avoid heavy /home call)
  const fetchLiveRates = async () => {
    try {
      const ratesResponse = await api.get('/rates', { skipLoading: true } as any);
      if (ratesResponse.data?.data && ratesResponse.data.data.length > 0) {
        const sortedRates = [...ratesResponse.data.data].sort((a: any, b: any) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        const latestRate = sortedRates[0];
        if (latestRate) {
          setLiveRates({
            gold_rate: latestRate.gold_rate,
            silver_rate: latestRate.silver_rate,
          });
        }
      }
    } catch (ratesError) {
      logger.error("Error fetching live rates from /rates:", ratesError);
    }
  };

  // Fetch notifications from API
  const fetchNotifications = async (isRefresh = false) => {
    try {
      setError(null);
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      if (!user?.id) {
        logger.error("❌ No user ID available for fetching notifications");
        setError(t("notificationNotAuthenticated"));
        return;
      }

      logger.log("🔔 Fetching notifications from API for user:", user.id);
      const response = await api.get(`/notifications/${user.id}`, { params: { format: 'all' }, skipLoading: true } as any);
      logger.log("✅ Notifications API response:", response.data);

      const responseData = response.data;
      let notificationsList: Notification[] = [];
      let categorizedData: NotificationResponse = {};

      if (responseData) {
        let rawNotifications: any = null;

        if (Array.isArray(responseData)) {
          rawNotifications = responseData;
        } else if (responseData.success && Array.isArray(responseData.data)) {
          rawNotifications = responseData.data;
        } else if (responseData.data && typeof responseData.data === 'object') {
          rawNotifications = responseData.data;
        } else if (typeof responseData === 'object') {
          rawNotifications = responseData;
        }

        if (Array.isArray(rawNotifications)) {
          notificationsList = rawNotifications;
          rawNotifications.forEach((n: Notification) => {
            const cat = n.type || "general";
            if (!categorizedData[cat]) {
              categorizedData[cat] = [];
            }
            categorizedData[cat].push(n);
          });
        } else if (rawNotifications && typeof rawNotifications === 'object' && !Array.isArray(rawNotifications)) {
          categorizedData = rawNotifications;
          Object.entries(rawNotifications).forEach(([category, list]) => {
            if (Array.isArray(list)) {
              notificationsList.push(...list);
            }
          });
        }
      }

      setCategorizedNotifications(categorizedData);
      setNotifications(notificationsList);
      setUnreadNotificationsCount(notificationsList.filter((n) => n.status === "unread").length);
    } catch (error: any) {
      logger.error("Error fetching notifications:", error);
      setError(error.response?.data?.message || t("notificationLoadFailed"));
      setNotifications([]);
      setCategorizedNotifications({});
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    fetchLiveRates();
  }, [user?.id]);

  const markAsRead = async (id: string) => {
    try {
      const notificationId = parseInt(id);
      let updatedUnreadCount: number | null = null;
      setNotifications((prev) => {
        const next = prev.map((notification) =>
          notification.id === notificationId ? { ...notification, status: "read" as const } : notification
        );
        updatedUnreadCount = next.filter((n) => n.status === "unread").length;
        return next;
      });
      if (updatedUnreadCount !== null) {
        setUnreadNotificationsCount(updatedUnreadCount);
      }

      await userAPI.markNotificationAsRead(id);
    } catch (error) {
      logger.error(`Error marking notification ${id} as read:`, error);
      fetchNotifications();
    }
  };

  const deleteNotification = async (id: string) => {
    try {
      setNotifications((prev) => prev.filter((n) => n.id !== parseInt(id)));
      await userAPI.deleteNotification(id);
    } catch (error) {
      logger.error("Error deleting notification:", error);
      fetchNotifications();
    }
  };

  const handleMarkAllRead = async () => {
    try {
      setNotifications((prev) => prev.map((n) => ({ ...n, status: "read" as const })));
      setUnreadNotificationsCount(0);
      await userAPI.markAllNotificationsAsRead();
    } catch (error) {
      logger.error("Error marking all notifications as read:", error);
      fetchNotifications(true);
    }
  };

  const handleNotificationPress = (id: string) => {
    const notification = notifications.find((n) => n.id === parseInt(id));
    if (notification) {
      setSelectedNotification(notification);
      setModalVisible(true);
      markAsRead(id);
    }
  };

  useEffect(() => {
    if (!openedNotificationId || loading || selectedNotification?.id === Number(openedNotificationId)) {
      return;
    }

    const notification = notifications.find((item) => String(item.id) === String(openedNotificationId));
    if (notification) {
      setSelectedNotification(notification);
      setModalVisible(true);
      markAsRead(String(notification.id));
    }
  }, [openedNotificationId, loading, notifications, selectedNotification?.id]);

  const closeModal = () => {
    setModalVisible(false);
    setSelectedNotification(null);
    if (openedNotificationId) router.setParams({ notificationId: undefined });
  };

  // Filter notifications by Active Chip
  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      const type = normalizeNotificationType(item.type);
      if (activeFilter === "all") return true;
      return type === activeFilter;
    });
  }, [notifications, activeFilter]);

  // Group filtered notifications by Date for virtualized SectionList
  const sections = useMemo(() => {
    const grouped = filteredNotifications.reduce((acc: { [date: string]: Notification[] }, n) => {
      const date = formatDate(n.created_at, t);
      if (!acc[date]) {
        acc[date] = [];
      }
      acc[date].push(n);
      return acc;
    }, {});
    return Object.entries(grouped).map(([title, data]) => ({ title, data }));
  }, [filteredNotifications, t, locale]);

  return (
    <View style={{ flex: 1 }}>
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#FFFFFF',
        }}
        edges={['top', 'left', 'right']}
      >
        <FocusAwareStatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

        {/* App-Matched V2 Header */}
        <View style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingHorizontal: 16,
          paddingTop: Platform.OS === 'android' ? 10 : 6,
          paddingBottom: 12,
          backgroundColor: '#FFFFFF',
          borderBottomWidth: 1,
          borderBottomColor: 'rgba(212, 175, 55, 0.25)',
        }}>
          <TouchableOpacity
            onPress={() => router.replace("/(app)/(tabs)/home")}
            style={{ width: 40, height: 40, justifyContent: 'center', alignItems: 'flex-start' }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="arrow-back" size={24} color="#1A1A1A" />
          </TouchableOpacity>

          <Text style={{
            flex: 1,
            fontSize: 18,
            fontWeight: "700",
            color: "#1A1A1A",
            textAlign: "center",
          }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
            {t("notifications")}
          </Text>

          {unreadCount > 0 ? (
            <TouchableOpacity
              onPress={handleMarkAllRead}
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#FFF8E1',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: 'rgba(212, 175, 55, 0.45)',
              }}
            >
              <Ionicons name="checkmark-done-outline" size={14} color="#7B0D3E" style={{ marginRight: 4 }} />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#7B0D3E' }}>
                {t("markAllRead") || "Read All"}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40, height: 40 }} />
          )}
        </View>

        {/* Filter Chips Scrollbar */}
        <View style={{ paddingVertical: 10, backgroundColor: '#FAF9F6' }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: 16,
              gap: 8,
            }}
          >
            {filterOptions.map((option) => {
              const isSelected = activeFilter === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  onPress={() => setActiveFilter(option.value)}
                  activeOpacity={0.8}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 20,
                    borderWidth: 1,
                    borderColor: isSelected ? '#7B0D3E' : 'rgba(212, 175, 55, 0.35)',
                    backgroundColor: isSelected ? '#7B0D3E' : '#FFFFFF',
                  }}
                >
                  <Ionicons
                    name={option.icon as any}
                    size={14}
                    color={isSelected ? '#FFDF00' : '#7B0D3E'}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: isSelected ? '700' : '600',
                      color: isSelected ? '#FFFFFF' : '#4A4A4A',
                    }}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Main List */}
        <View style={{ flex: 1, backgroundColor: '#FAF9F6' }}>
          {loading && !refreshing ? (
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center", paddingVertical: 80 }}>
              <ActivityIndicator size="large" color="#D4AF37" />
              <Text style={{ marginTop: 16, fontSize: 14, color: "#666" }}>
                {t("loading")}
              </Text>
            </View>
          ) : error ? (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => fetchNotifications(true)}
                  colors={['#D4AF37']}
                  tintColor="#D4AF37"
                />
              }
            >
              <View style={{ paddingVertical: 40, alignItems: "center" }}>
                <Ionicons name="cloud-offline-outline" size={48} color="#FF4B4B" />
                <Text style={{ marginTop: 16, fontSize: 14, color: "#666" }}>{error}</Text>
                <TouchableOpacity
                  onPress={() => fetchNotifications()}
                  style={{
                    marginTop: 20,
                    backgroundColor: '#D4AF37',
                    paddingHorizontal: 24,
                    paddingVertical: 12,
                    borderRadius: 12,
                  }}
                >
                  <Text style={{ color: "white", fontWeight: "700" }}>{t("tryAgain")}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          ) : sections.length > 0 ? (
            <SectionList
              sections={sections}
              keyExtractor={(item) => String(item.id)}
              renderSectionHeader={({ section: { title } }) => (
                <Text style={{
                  fontSize: 11,
                  fontWeight: "800",
                  color: "#9CA3AF",
                  marginTop: 8,
                  marginBottom: 12,
                  textTransform: "uppercase",
                  letterSpacing: 1,
                }}>
                  {title}
                </Text>
              )}
              renderItem={({ item, index }) => (
                <NotificationItem
                  index={index}
                  item={item}
                  onPress={handleNotificationPress}
                  onDelete={deleteNotification}
                  showSilver={showSilver}
                  liveRates={liveRates}
                  unreadLabel={t("notificationUnread")}
                />
              )}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              stickySectionHeadersEnabled={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 16,
                paddingTop: 12,
                paddingBottom: 110,
              }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => fetchNotifications(true)}
                  colors={['#D4AF37']}
                  tintColor="#D4AF37"
                />
              }
            />
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 20 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => fetchNotifications(true)}
                  colors={['#D4AF37']}
                  tintColor="#D4AF37"
                />
              }
            >
              <View style={{ justifyContent: "center", alignItems: "center" }}>
                <View style={{
                  width: 90,
                  height: 90,
                  borderRadius: 45,
                  backgroundColor: 'rgba(212, 175, 55, 0.06)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 16,
                }}>
                  <Ionicons name="notifications-off-outline" size={44} color="#D4AF37" />
                </View>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1A1A1A", marginBottom: 6 }}>
                  {t("notificationEmpty")}
                </Text>
                <Text style={{ fontSize: 13, color: "#6B7280", textAlign: "center", maxWidth: "80%", lineHeight: 20 }}>
                  {t("notificationEmptyDescription")}
                </Text>
              </View>
            </ScrollView>
          )}
        </View>

        {/* Bottom-Sheet Style Detail Modal */}
        <Modal
          visible={modalVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={closeModal}
        >
          <Pressable
            onPress={closeModal}
            style={{
              flex: 1,
              backgroundColor: "rgba(0, 0, 0, 0.5)",
              justifyContent: "flex-end",
            }}
          >
            <Pressable
              onPress={() => {}}
              style={{
                backgroundColor: "#FFFFFF",
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
                paddingTop: 10,
                paddingBottom: Platform.OS === "ios" ? 34 : 24,
                paddingHorizontal: 20,
                borderTopWidth: 2,
                borderTopColor: "#D4AF37",
                shadowColor: "#000",
                shadowOffset: { width: 0, height: -4 },
                shadowOpacity: 0.15,
                shadowRadius: 12,
                elevation: 16,
              }}
            >
              {/* Drag Handle */}
              <View style={{
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: "#E2D9C8",
                alignSelf: "center",
                marginBottom: 16,
              }} />

              {/* Header Row */}
              {(() => {
                const normType = normalizeNotificationType(selectedNotification?.type);
                const catColors = getCategoryColors(selectedNotification?.type || "");
                const pres = notificationTypePresentation(selectedNotification?.type || "", t);
                return (
                  <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
                    <View style={{
                      width: 46,
                      height: 46,
                      borderRadius: 14,
                      backgroundColor: catColors.bg,
                      borderWidth: 1,
                      borderColor: "rgba(212, 175, 55, 0.35)",
                      justifyContent: "center",
                      alignItems: "center",
                      marginRight: 12,
                    }}>
                      <Ionicons name={pres.icon as any} size={22} color={catColors.iconColor} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: "#7B0D3E", textTransform: "uppercase", letterSpacing: 0.5 }}>
                        {pres.label}
                      </Text>
                      <Text style={{ fontSize: 17, fontWeight: "800", color: "#1A1A1A", marginTop: 2 }} numberOfLines={2}>
                        {selectedNotification?.title}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: "#9CA3AF", marginTop: 3 }}>
                        {selectedNotification && formatDate(selectedNotification.created_at, t)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={closeModal}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        backgroundColor: "#F5F3EE",
                        justifyContent: "center",
                        alignItems: "center",
                        marginLeft: 8,
                      }}
                    >
                      <Ionicons name="close" size={20} color="#57534E" />
                    </TouchableOpacity>
                  </View>
                );
              })()}

              {/* Divider */}
              <View style={{ height: 1, backgroundColor: "#F1ECE1", marginBottom: 16 }} />

              {/* Body */}
              <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
                <Text style={{ fontSize: 14.5, lineHeight: 22, color: "#374151" }}>
                  {selectedNotification?.message}
                </Text>
              </ScrollView>

              {/* Contextual Action Buttons */}
              {selectedNotification && (() => {
                const normType = normalizeNotificationType(selectedNotification.type);
                let actionLabel: string | null = null;
                let actionRoute: string | null = null;

                if (normType === "rate" || normType === "rates" || normType === "rate_update") {
                  actionLabel = t("notificationViewChart") || "View Rate Chart";
                  actionRoute = "/(app)/(tabs)/home/ratechart";
                } else if (normType === "offer" || normType === "offers" || normType === "new_offer") {
                  actionLabel = t("viewOffers") || "View Offers";
                  actionRoute = "/(app)/(tabs)/home/offers";
                } else if (
                  normType === "reward" ||
                  normType === "rewards" ||
                  normType === "referral_reward" ||
                  normType === "customer_referral_reward"
                ) {
                  actionLabel = t("notificationViewRewards") || "View Rewards";
                  actionRoute = "/(app)/(tabs)/rewards";
                } else if (
                  normType === "payment_success" ||
                  normType === "transaction" ||
                  normType === "transactions" ||
                  normType === "due_reminder" ||
                  normType === "installment_reminder" ||
                  normType === "missed_payment" ||
                  normType === "reminder" ||
                  normType === "reminders"
                ) {
                  actionLabel = t("mySchemes") || "View My Savings";
                  actionRoute = "/(app)/(tabs)/savings";
                }

                return (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 22 }}>
                    <TouchableOpacity
                      onPress={() => {
                        const idToDelete = String(selectedNotification.id);
                        closeModal();
                        deleteNotification(idToDelete);
                      }}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 14,
                        backgroundColor: "#FEF2F2",
                        borderWidth: 1,
                        borderColor: "#FECACA",
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <Ionicons name="trash-outline" size={20} color="#DC2626" />
                    </TouchableOpacity>

                    {actionLabel && actionRoute ? (
                      <TouchableOpacity
                        onPress={() => {
                          closeModal();
                          router.push(actionRoute as any);
                        }}
                        style={{
                          flex: 1,
                          backgroundColor: "#7B0D3E",
                          height: 48,
                          borderRadius: 14,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                        }}
                      >
                        <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>{actionLabel}</Text>
                        <Ionicons name="arrow-forward" size={16} color="#FFDF00" />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        onPress={closeModal}
                        style={{
                          flex: 1,
                          backgroundColor: "#7B0D3E",
                          height: 48,
                          borderRadius: 14,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                          {t("ok") || "Close"}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })()}
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </View>
  );
}
