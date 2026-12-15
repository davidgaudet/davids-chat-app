const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateAndTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const full = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "medium" });

/** "2:05 PM" for today, "Dec 14, 2:05 PM" for anything older. In the viewer's own time zone. */
export function formatMessageTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return date.toDateString() === now.toDateString()
    ? timeOnly.format(date)
    : dateAndTime.format(date);
}

/** The full date and time, for a tooltip. */
export function formatFullTime(iso: string): string {
  return full.format(new Date(iso));
}
