export function dueGroup(date: string | undefined, today: string) {
  if (!date) return "none";
  return date < today ? "late" : date === today ? "today" : "upcoming";
}

export function daysLate(date: string, today: string) {
  return Math.max(0, Math.round((Date.parse(today) - Date.parse(date)) / 86400000));
}
