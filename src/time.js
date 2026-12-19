// All times are stored as Cairo local time strings ("2026-12-17 22:06:34"),
// so the daily summary matches Ziad's day, not UTC.

function cairoTime(date = new Date()) {
  // "sv-SE" formats as YYYY-MM-DD HH:MM:SS
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Africa/Cairo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).format(date);
}

// Just the date part: "2026-12-17"
function cairoDate(date = new Date()) {
  return cairoTime(date).slice(0, 10);
}

module.exports = { cairoTime, cairoDate };
