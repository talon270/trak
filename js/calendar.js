/* TRAK · CALENDAR — a closed web page cannot ring, so your calendar does.
   · file({time, url, now})       one repeating event as .ics text
   · googleLink({time, url, now}) the same event as a prefilled Google Calendar page
   Folding, escaping and floating local time are from Helth/js/calendar.js. */
(function () {
  "use strict";
  const TITLE = "trak: tick today's habits";
  const pad = n => String(n).padStart(2, "0");
  const esc = t => String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  function fold(line) {   // RFC 5545: at most 75 octets a line
    const out = [line.slice(0, 74)];
    for (let i = 74; i < line.length; i += 73) out.push(" " + line.slice(i, i + 73));
    return out.join("\r\n");
  }
  function next(time, now) {   // the next time the clock shows it
    const [h, m] = time.split(":").map(Number), d = new Date(now);
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d;
  }
  const local = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const utc = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

  function file({ time, url, now = Date.now() }) {
    return [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//trak//Reminder//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:daily@trak.local",   // fixed, so a new time replaces the old event
      "DTSTAMP:" + utc(new Date(now)),
      "DTSTART:" + local(next(time, now)),
      "DURATION:PT10M", "RRULE:FREQ=DAILY",
      fold("SUMMARY:" + esc(TITLE)), fold("DESCRIPTION:" + esc(url)), fold("URL:" + url),
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", fold("DESCRIPTION:" + esc(TITLE)), "TRIGGER:PT0M", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR", ""
    ].join("\r\n");
  }
  function googleLink({ time, url, now = Date.now() }) {
    const from = next(time, now), to = new Date(from.getTime() + 10 * 60000);
    return "https://calendar.google.com/calendar/render?" + new URLSearchParams({
      action: "TEMPLATE", text: TITLE, details: url, dates: local(from) + "/" + local(to),
      recur: "RRULE:FREQ=DAILY", ctz: Intl.DateTimeFormat().resolvedOptions().timeZone
    });
  }
  window.Trak.calendar = { file, googleLink };
})();
