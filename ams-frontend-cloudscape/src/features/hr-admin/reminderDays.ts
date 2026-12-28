export function parseReminderDays(value: string): number[] {
  return value.split(",").map((part) => part.trim()).filter(Boolean).map(Number);
}

export function reminderDaysError(days: readonly number[]): string {
  return days.some((day) => !Number.isInteger(day) || day < 0 || day > 3650)
    ? "Reminder days must be whole numbers between 0 and 3650."
    : "";
}
