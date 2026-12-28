import { resolveConfiguredScheduleTotal, resolveInstallmentInfo } from "@/utils/schemeInstallments";

describe("configured installment totals", () => {
  it("converts a legacy 11-month Daily response using frequency configuration", () => {
    const total = resolveConfiguredScheduleTotal({
      rawFrequency: "Daily",
      apiTotal: 11,
      tenureMonths: 11,
      cyclesPerMonth: 30,
      intervalCount: 1,
    });

    expect(total).toBe(330);
    expect(resolveInstallmentInfo("Daily", total, 1).unitLabel).toBe("Days");
  });

  it("does not convert a Monthly 11-month scheme into days", () => {
    const total = resolveConfiguredScheduleTotal({
      rawFrequency: "Monthly",
      apiTotal: 11,
      tenureMonths: 11,
      cyclesPerMonth: 1,
      intervalCount: 1,
    });

    expect(resolveInstallmentInfo("Monthly", total, 1)).toMatchObject({
      total: 11,
      unitLabel: "Months",
    });
  });
});
