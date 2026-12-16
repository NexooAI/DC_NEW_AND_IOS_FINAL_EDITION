export interface InstallmentInfo {
  frequencyType: "daily" | "weekly" | "monthly";
  total: number;
  paid: number;
  pending: number;
  unitLabel: string;
}

/**
 * Read the schedule from API configuration.  Old responses may carry the
 * scheme tenure (for example 11 months) in `NOINS`; that value must never be
 * presented as 11 daily payments when the frequency table says 30 cycles per
 * month. No tenant-specific total is hard-coded here.
 */
export function resolveConfiguredScheduleTotal({
  rawFrequency,
  apiTotal,
  tenureMonths,
  cyclesPerMonth,
  intervalCount,
}: {
  rawFrequency?: string | null;
  apiTotal?: number | string | null;
  tenureMonths?: number | string | null;
  cyclesPerMonth?: number | string | null;
  intervalCount?: number | string | null;
}): number {
  const frequency = String(rawFrequency || "").toLowerCase();
  const reportedTotal = Number(apiTotal) || 0;
  const months = Number(tenureMonths) || 0;
  const cycles = Number(cyclesPerMonth) || 0;
  const every = Math.max(1, Number(intervalCount) || 1);

  if ((frequency.includes("daily") || frequency.includes("தினசரி")) && months > 0 && cycles > 0) {
    const configuredTotal = Math.ceil((months * cycles) / every);
    // An explicit day total such as 330 remains authoritative. A value no
    // larger than the month tenure is the old NOINS representation.
    return reportedTotal > months ? reportedTotal : configuredTotal;
  }

  return reportedTotal;
}

/**
 * Resolves installment totals, pending counts, and unit labels (Days / Weeks / Months)
 * consistently across My Schemes cards and Scheme Details speedometer gauges.
 */
export function resolveInstallmentInfo(
  rawFrequency?: string | null,
  rawTotal?: number | string | null,
  rawPaid?: number | string | null,
  monthlyLabel: string = "Months"
): InstallmentInfo {
  const freq = String(rawFrequency || "").toLowerCase();
  const paid = Math.max(0, Number(rawPaid) || 0);
  const parsedTotal = Number(rawTotal) || 0;

  if (freq.includes("daily") || freq.includes("தினசரி")) {
    // The API provides the schedule duration for each scheme.  Do not invent a
    // default number of days on the customer card: a tenant may configure a
    // different tenure for the same payment frequency.
    const total = parsedTotal;
    return {
      frequencyType: "daily",
      total,
      paid,
      pending: Math.max(0, total - paid),
      unitLabel: "Days",
    };
  }

  if (freq.includes("week") || freq.includes("வார")) {
    const total = parsedTotal;
    return {
      frequencyType: "weekly",
      total,
      paid,
      pending: Math.max(0, total - paid),
      unitLabel: "Weeks",
    };
  }

  const total = parsedTotal;
  return {
    frequencyType: "monthly",
    total,
    paid,
    pending: Math.max(0, total - paid),
    unitLabel: monthlyLabel,
  };
}
