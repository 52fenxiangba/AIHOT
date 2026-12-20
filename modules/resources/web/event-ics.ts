import { addDays } from "@aihot/contracts/time";

type CalendarEvent = { id: string; name: string; startDate: string; endDate: string; location: string; officialUrl?: string | null };

export function downloadCalendar(events: CalendarEvent[], filename: string, deadlineAt?: string) {
  const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/[;,]/g, "\\$&");
  const utc = (at: Date) => at.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const stamp = utc(new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AIHOT//Events//ZH"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", "UID:" + (deadlineAt ? "deadline-" : "event-") + encodeURIComponent(event.id) + "@" + window.location.hostname, "DTSTAMP:" + stamp);
    if (deadlineAt) lines.push("DTSTART:" + utc(new Date(deadlineAt)));
    else lines.push("DTSTART;VALUE=DATE:" + event.startDate.replaceAll("-", ""),
      "DTEND;VALUE=DATE:" + addDays(event.endDate, 1).replaceAll("-", ""));
    lines.push("SUMMARY:" + escape(event.name + (deadlineAt ? " · 完整论文截止" : "")));
    if (!deadlineAt && event.location) lines.push("LOCATION:" + escape(event.location));
    if (event.officialUrl) lines.push("DESCRIPTION:" + escape(event.officialUrl));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  const encoder = new TextEncoder();
  const folded = lines.map(line => {
    let result = "", bytes = 0;
    for (const char of line) {
      const size = encoder.encode(char).length;
      if (bytes + size > 75) { result += "\r\n "; bytes = 1; }
      result += char;
      bytes += size;
    }
    return result;
  });
  const url = URL.createObjectURL(new Blob([folded.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

