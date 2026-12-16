import {
  parseSchemeDate,
  isMaturedOnOrBeforeToday,
  isTerminalSchemeStatus,
  isSchemeMatured,
} from "@/utils/maturity";

describe("maturity utility", () => {
  describe("parseSchemeDate", () => {
    it("parses YYYY-MM-DD as a local calendar date at midnight", () => {
      const parsed = parseSchemeDate("2026-05-15");
      expect(parsed).not.toBeNull();
      expect(parsed!.getFullYear()).toBe(2026);
      expect(parsed!.getMonth()).toBe(4);
      expect(parsed!.getDate()).toBe(15);
      expect(parsed!.getHours()).toBe(0);
    });

    it("parses ISO timestamps using their calendar date prefix", () => {
      const parsed = parseSchemeDate("2026-05-15T23:59:59.000Z");
      expect(parsed).not.toBeNull();
      expect(parsed!.getFullYear()).toBe(2026);
      expect(parsed!.getMonth()).toBe(4);
      expect(parsed!.getDate()).toBe(15);
    });

    it("returns null for empty or invalid date values", () => {
      expect(parseSchemeDate(null)).toBeNull();
      expect(parseSchemeDate(undefined)).toBeNull();
      expect(parseSchemeDate("")).toBeNull();
      expect(parseSchemeDate("not-a-date")).toBeNull();
    });
  });

  describe("isMaturedOnOrBeforeToday", () => {
    it("returns true for past dates and today, false for future dates", () => {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, "0");
      const dd = String(today.getDate()).padStart(2, "0");

      expect(isMaturedOnOrBeforeToday(`${yyyy}-${mm}-${dd}`)).toBe(true);
      expect(isMaturedOnOrBeforeToday("2020-01-01")).toBe(true);
      expect(isMaturedOnOrBeforeToday("2099-12-31")).toBe(false);
      expect(isMaturedOnOrBeforeToday(null)).toBe(false);
    });
  });

  describe("isTerminalSchemeStatus", () => {
    it("recognizes terminal statuses case-insensitively", () => {
      expect(isTerminalSchemeStatus("MATURED")).toBe(true);
      expect(isTerminalSchemeStatus("completed")).toBe(true);
      expect(isTerminalSchemeStatus("closed")).toBe(true);
      expect(isTerminalSchemeStatus("SETTLEMENT-PENDING")).toBe(true);
      expect(isTerminalSchemeStatus("CANCELLED")).toBe(true);
      expect(isTerminalSchemeStatus("ACTIVE")).toBe(false);
      expect(isTerminalSchemeStatus(undefined)).toBe(false);
    });
  });

  describe("isSchemeMatured", () => {
    it("returns true if either status is terminal or maturity date has passed", () => {
      expect(isSchemeMatured("MATURED", "2099-12-31")).toBe(true);
      expect(isSchemeMatured("ACTIVE", "2020-01-01")).toBe(true);
      expect(isSchemeMatured("ACTIVE", "2099-12-31")).toBe(false);
      expect(isSchemeMatured("ACTIVE", null)).toBe(false);
    });
  });
});
