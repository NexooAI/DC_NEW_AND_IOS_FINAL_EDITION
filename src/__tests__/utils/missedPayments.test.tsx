import {
  resolveAllowedMissedLimit,
  buildMissedPaymentSummary,
  toggleSequentialPayment,
} from "@/utils/missedPayments";

describe("missedPayments utility", () => {
  it("resolves API allowed missed limits per frequency", () => {
    expect(resolveAllowedMissedLimit("daily", { allowed_missed_days: 5 })).toBe(5);
    expect(resolveAllowedMissedLimit("weekly", { allowedMissedWeeks: 2 })).toBe(2);
    expect(resolveAllowedMissedLimit("monthly", { allowed_months: 3 })).toBe(3);
    expect(resolveAllowedMissedLimit("daily", {})).toBeNull();
  });

  it("removes paid items and enables only allowed window items", () => {
    const paymentStatus = [
      { monthNumber: 1, status: "PAID", amount: 1000 },
      { monthNumber: 2, status: "PENDING", amount: 1000 },
      { monthNumber: 3, status: "PENDING", amount: 1000 },
      { monthNumber: 4, status: "PENDING", amount: 1000 },
    ];

    const summary = buildMissedPaymentSummary(paymentStatus, {
      defaultEmiAmount: 1000,
      allowedLimit: 2,
    });

    expect(summary.totalPendingCount).toBe(3);
    expect(summary.allowedCount).toBe(2);
    expect(summary.unallowedCount).toBe(1);
    expect(summary.allowedTotalAmount).toBe(2000);
    expect(summary.items[0].monthNumber).toBe(2);
    expect(summary.items[0].isAllowed).toBe(false);
    expect(summary.items[1].isAllowed).toBe(true);
    expect(summary.items[2].isAllowed).toBe(true);
  });

  it("respects explicit per-item API flags", () => {
    const paymentStatus = [
      { monthNumber: 1, status: "MISSED", isAllowed: false, amount: 500 },
      { monthNumber: 2, status: "PENDING", isAllowed: true, amount: 500 },
    ];

    const summary = buildMissedPaymentSummary(paymentStatus, {
      defaultEmiAmount: 500,
      allowedLimit: null,
    });

    expect(summary.items[0].isAllowed).toBe(false);
    expect(summary.items[1].isAllowed).toBe(true);
    expect(summary.allowedCount).toBe(1);
    expect(summary.unallowedCount).toBe(1);
  });

  it("enforces sequential checkbox selection and blocks random ticking", () => {
    const summary = buildMissedPaymentSummary(
      [
        { monthNumber: 1, status: "PENDING", isAllowed: false, amount: 1000 },
        { monthNumber: 2, status: "PENDING", isAllowed: true, amount: 1000 },
        { monthNumber: 3, status: "PENDING", isAllowed: true, amount: 1000 },
      ],
      { defaultEmiAmount: 1000, allowedLimit: null }
    );

    const [disabledItem, firstAllowed, secondAllowed] = summary.items;

    // Cannot tick disabled item
    const disabledAttempt = toggleSequentialPayment([], disabledItem, summary.items);
    expect(disabledAttempt.blockedReason).toBe("disabled");
    expect(disabledAttempt.nextSelected).toHaveLength(0);

    // Tapping second allowed directly auto-selects 1..2 (contiguous range)
    const rangeTick = toggleSequentialPayment([], secondAllowed, summary.items);
    expect(rangeTick.blockedReason).toBeUndefined();
    expect(rangeTick.nextSelected.map((i) => i.monthNumber)).toEqual([2, 3]);

    // Can tick sequentially: first then second
    const step1 = toggleSequentialPayment([], firstAllowed, summary.items);
    expect(step1.nextSelected.map((i) => i.monthNumber)).toEqual([2]);

    const step2 = toggleSequentialPayment(step1.nextSelected, secondAllowed, summary.items);
    expect(step2.nextSelected.map((i) => i.monthNumber)).toEqual([2, 3]);

    // Unchecking first also unchecks second (no gaps)
    const uncheckFirst = toggleSequentialPayment(step2.nextSelected, firstAllowed, summary.items);
    expect(uncheckFirst.nextSelected).toHaveLength(0);
  });
});
