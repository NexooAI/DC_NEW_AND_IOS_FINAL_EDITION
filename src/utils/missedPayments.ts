export interface MissedInstallmentItem {
  monthNumber: number;
  labelNumber: number;
  status: string;
  dueDate?: string;
  amount: number;
  isAllowed: boolean;
  raw: any;
}

export interface MissedPaymentSummary {
  items: MissedInstallmentItem[];
  totalPendingCount: number;
  allowedCount: number;
  unallowedCount: number;
  allowedLimit: number | null;
  allowedTotalAmount: number;
}

const PAID_STATUSES = new Set([
  "PAID",
  "SUCCESS",
  "COMPLETED",
  "CHARGED",
  "SETTLED",
]);

const DISABLED_STATUSES = new Set([
  "EXPIRED",
  "LOCKED",
  "UNALLOWED",
  "NOT_ALLOWED",
  "BLOCKED",
  "DISABLED",
  "LAPSED",
]);

/**
 * Extracts the API-configured allowed missed-payment window (in days, weeks, or months)
 * from any of the standard response objects without assuming a fixed hard-coded limit.
 */
export function resolveAllowedMissedLimit(
  frequencyType: "daily" | "weekly" | "monthly",
  ...sources: any[]
): number | null {
  const freqKeys =
    frequencyType === "daily"
      ? [
          "allowed_missed_days",
          "allowedMissedDays",
          "allowed_days",
          "allowedDays",
          "missed_days_limit",
          "missedDaysLimit",
          "grace_days",
          "graceDays",
        ]
      : frequencyType === "weekly"
      ? [
          "allowed_missed_weeks",
          "allowedMissedWeeks",
          "allowed_weeks",
          "allowedWeeks",
          "missed_weeks_limit",
          "missedWeeksLimit",
          "grace_weeks",
          "graceWeeks",
        ]
      : [
          "allowed_missed_months",
          "allowedMissedMonths",
          "allowed_months",
          "allowedMonths",
          "missed_months_limit",
          "missedMonthsLimit",
          "grace_months",
          "graceMonths",
        ];

  const genericKeys = [
    "allowed_missed_count",
    "allowedMissedCount",
    "allowed_missed",
    "allowedMissed",
    "missed_limit",
    "missedLimit",
  ];

  const allKeys = [...freqKeys, ...genericKeys];

  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of allKeys) {
      const val = src[key];
      if (val !== undefined && val !== null && val !== "" && !isNaN(Number(val))) {
        return Math.max(0, Number(val));
      }
    }
  }

  return null;
}

/**
 * Builds the missed/pending installment list with allowed vs unallowed (expired) flags.
 * Paid installments are excluded so once paid, their checkbox is removed automatically.
 */
export function buildMissedPaymentSummary(
  paymentStatus: any[],
  options: {
    defaultEmiAmount: number;
    allowedLimit: number | null;
  }
): MissedPaymentSummary {
  if (!Array.isArray(paymentStatus) || paymentStatus.length === 0) {
    return {
      items: [],
      totalPendingCount: 0,
      allowedCount: 0,
      unallowedCount: 0,
      allowedLimit: options.allowedLimit,
      allowedTotalAmount: 0,
    };
  }

  const unpaidRaw = paymentStatus
    .filter((item) => {
      if (!item || typeof item !== "object") return false;
      const status = String(item.status || "PENDING").toUpperCase().trim();
      return !PAID_STATUSES.has(status);
    })
    .map((item, idx) => {
      const monthNumber = Number(
        item.monthNumber ?? item.installmentNumber ?? item.installment ?? idx + 1
      );
      const status = String(item.status || "PENDING").toUpperCase().trim();
      const amount = Number(item.amount ?? item.emiAmount ?? options.defaultEmiAmount) || 0;
      const dueDate = item.dueDate || item.due_date || item.date || "";
      return { item, monthNumber, status, amount, dueDate };
    })
    .sort((a, b) => a.monthNumber - b.monthNumber);

  const totalCount = unpaidRaw.length;

  const items: MissedInstallmentItem[] = unpaidRaw.map((entry, idx) => {
    const { item, monthNumber, status, amount, dueDate } = entry;

    let isAllowed = true;
    const explicitFlag =
      item.isAllowed ??
      item.allowed ??
      item.is_allowed ??
      item.canPay ??
      item.can_pay ??
      item.payable ??
      item.is_payable;

    if (explicitFlag !== undefined && explicitFlag !== null) {
      isAllowed = explicitFlag === true || explicitFlag === 1 || explicitFlag === "1" || explicitFlag === "true";
    } else if (DISABLED_STATUSES.has(status)) {
      isAllowed = false;
    } else if (options.allowedLimit !== null) {
      // Only the most recent `allowedLimit` missed installments are enabled
      const cutoffIndex = Math.max(0, totalCount - options.allowedLimit);
      isAllowed = idx >= cutoffIndex;
    }

    return {
      monthNumber,
      labelNumber: monthNumber,
      status,
      dueDate,
      amount,
      isAllowed,
      raw: item,
    };
  });

  const allowedItems = items.filter((i) => i.isAllowed);
  const allowedTotalAmount = allowedItems.reduce((sum, i) => sum + i.amount, 0);

  return {
    items,
    totalPendingCount: items.length,
    allowedCount: allowedItems.length,
    unallowedCount: items.length - allowedItems.length,
    allowedLimit: options.allowedLimit,
    allowedTotalAmount,
  };
}

/**
 * Contiguous sequential checkbox selection on enabled missed installments:
 * - Tapping any enabled item selects from the first enabled item up to that item (e.g. Day 5 -> 1..5).
 * - Tapping an earlier checked item (e.g. Day 3 while 1..5 are checked) shrinks selection to 1..3.
 * - Tapping the last checked item unchecks it (e.g. Day 3 while 1..3 are checked -> 1..2).
 */
export function toggleSequentialPayment(
  currentSelected: MissedInstallmentItem[],
  targetItem: MissedInstallmentItem,
  allMissedItems: MissedInstallmentItem[]
): { nextSelected: MissedInstallmentItem[]; blockedReason?: "disabled" | "sequential" } {
  if (!targetItem.isAllowed) {
    return { nextSelected: currentSelected, blockedReason: "disabled" };
  }

  const enabledItems = allMissedItems.filter((i) => i.isAllowed);
  const targetIndex = enabledItems.findIndex((i) => i.monthNumber === targetItem.monthNumber);
  if (targetIndex === -1) {
    return { nextSelected: currentSelected, blockedReason: "disabled" };
  }

  const selectedSet = new Set(currentSelected.map((p) => p.monthNumber));
  const isCurrentlySelected = selectedSet.has(targetItem.monthNumber);
  // A customer must start at the first eligible missed period and continue
  // without gaps.  Selecting a later checkbox first would otherwise create a
  // misleading catch-up request for the payment gateway.
  if (!isCurrentlySelected && targetIndex !== currentSelected.length) {
    return { nextSelected: currentSelected, blockedReason: "sequential" };
  }

  // Tapping an already selected period clears that period and everything after
  // it, preserving a contiguous selection with no gaps.
  const nextSelected = isCurrentlySelected
    ? enabledItems.slice(0, targetIndex)
    : enabledItems.slice(0, targetIndex + 1);

  return { nextSelected };
}
