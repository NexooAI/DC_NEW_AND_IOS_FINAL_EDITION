const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Treat a scheme's end date as a calendar date on the device, not as a UTC
 * timestamp. This prevents a date-only API value from shifting by a day.
 */
export const parseSchemeDate = (value: unknown): Date | null => {
  if (!value) return null;
  const text = String(value).trim();
  const match = text.match(DATE_ONLY);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(text);

  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

export const isMaturedOnOrBeforeToday = (maturityDate: unknown): boolean => {
  const date = parseSchemeDate(maturityDate);
  if (!date) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getTime() <= today.getTime();
};

export const isTerminalSchemeStatus = (status: unknown): boolean =>
  ["MATURED", "COMPLETED", "CLOSED", "CLAIMED", "SETTLEMENT-PENDING", "DEACTIVE", "DEACTIVATED", "DROPPED", "CANCELLED"].includes(
    String(status || "").toUpperCase()
  );

export const isSchemeMatured = (status: unknown, maturityDate: unknown): boolean =>
  isTerminalSchemeStatus(status) || isMaturedOnOrBeforeToday(maturityDate);
