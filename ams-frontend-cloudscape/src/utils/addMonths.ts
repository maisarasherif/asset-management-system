export function addMonths(dateValue: string, months?: number | null) {
  if (!months || months < 0 || !Number.isFinite(months)) return "";
  const nextDate = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(nextDate.getTime())) {
    return "";
  }

  const targetYear = nextDate.getUTCFullYear();
  const targetMonth = nextDate.getUTCMonth() + months;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  nextDate.setUTCMonth(
    targetMonth,
    Math.min(nextDate.getUTCDate(), lastDayOfTargetMonth),
  );
  return nextDate.toISOString().slice(0, 10);
}
