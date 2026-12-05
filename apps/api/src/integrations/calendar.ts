/** Minimal RFC 5545 iCalendar export (subscribe/import into Google Calendar, Outlook, Apple Calendar). */
export interface CalEvent { uid: string; title: string; date: Date; description?: string; url?: string }

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const day = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildIcs(calName: string, events: CalEvent[]): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WorkSphere//Calendar Export//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${esc(calName)}`];
  const now = stamp(new Date());
  for (const e of events) {
    const next = new Date(e.date.getTime() + 86400000);
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@worksphere`, `DTSTAMP:${now}`, `DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(next)}`, `SUMMARY:${esc(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
