/**
 * Records that the logged-in student joined a live class or watched a recording.
 * Fire-and-forget: never blocks or breaks the Join / Watch click.
 *   itemKind: "class"  (Class Management)  | "session" (Live Session / webinar)
 *   mode:     "live" | "recorded"
 */
export function markAttendance(itemId, mode, itemKind = "class") {
  try {
    if (!itemId || !mode || typeof window === "undefined") return;
    const base = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/+$/, "").replace(/\/api$/i, "");
    fetch(`${base}/api/attendance/mark`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: String(itemId), mode, itemKind }),
      keepalive: true,
    }).catch(() => {});
  } catch (_) {
    /* attendance must never interrupt the class */
  }
}
