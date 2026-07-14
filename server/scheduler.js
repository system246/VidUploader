// v1: a static, research-backed default for US audiences. No history to
// learn from yet — this function is the one place to upgrade later into a
// real "best time" engine once there's upload/view data to train on.
function pickUploadTime() {
  const now = new Date();
  const target = new Date(now);
  target.setHours(19, 30, 0, 0); // 7:30 PM

  // Convert "7:30 PM" intent to US Eastern time regardless of server's local tz.
  const easternOffsetMinutes = -4 * 60; // EDT; adjust to -5*60 for EST if needed
  const utcTarget = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 19, 30)
  );
  utcTarget.setMinutes(utcTarget.getMinutes() - easternOffsetMinutes);

  if (utcTarget < now) utcTarget.setDate(utcTarget.getDate() + 1); // push to tomorrow if already past

  return utcTarget.toISOString();
}

module.exports = { pickUploadTime };
