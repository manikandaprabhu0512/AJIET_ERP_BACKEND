const START_MINUTES = [540, 595, 670, 725, 840, 905, 960];

function attendanceClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

function attendanceWindowError(date, period, now = new Date()) {
  const clock = attendanceClock(now);
  if (date > clock.date) return 'Attendance cannot be entered for a future date.';
  if (!Number.isInteger(period) || period < 1 || period > START_MINUTES.length) return 'Select a valid attendance period.';
  if (date === clock.date && START_MINUTES[period - 1] > clock.minutes) return 'Attendance cannot be entered before the selected period starts.';
  return '';
}

module.exports = { attendanceClock, attendanceWindowError };
