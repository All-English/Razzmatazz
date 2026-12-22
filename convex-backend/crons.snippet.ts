import { cronJobs } from "convex/server"
import { internal } from "./_generated/api"

/**
 * Daily cleanup cron for expired soft-deleted Razzmatazz quizzes (30+ days).
 *
 * If your project already has `convex/crons.ts`, copy the `crons.daily(...)`
 * call into your existing `cronJobs()` instance instead of replacing the file.
 */
const crons = cronJobs()

crons.daily(
  "purge expired razzmatazz trash",
  { hourUTC: 3, minuteUTC: 0 },
  internal.razzmatazz.purgeExpiredTrash,
  {},
)

export default crons
