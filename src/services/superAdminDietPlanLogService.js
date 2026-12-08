// Super Admin › Client › Diet plan log — for each weekly run of the meal-plan
// generator: who was sent, who got a plan, who did not and why. Read-only.
//
// POST /v1/dietitian/api/web/super-admin-diet-plan-log (super_admin only),
// backend controller super-admin-diet-plan-log.js, service dietPlanRunLog.js.
//
// → { status, today,
//     runs: [ { run_date, started_at (UTC ISO) | null, week_start_date, week_end_date,
//               feed_calls, clients_sent, plans_saved, problems, no_run,
//               status: ok | partial | failed | empty | no_run } ],
//     report: { run_date, no_run, status: ok | partial | failed | running | empty | no_run,
//               started_at, week_start_date, week_end_date,
//               summary: { clients_sent, eligible, generated, failed, pending, skipped, extra_generated },
//               run_problems: [ { at, reason } ],
//               clients: [ { profile_id, dietitian_id, name, test_id, test_time, level_type,
//                            in_feed, status: generated | failed | pending | skipped,
//                            reason, failure_source, generated_at } ] } | null }

import { apiFetcher } from "@/config/fetcher";
import { API_ENDPOINTS } from "@/config/apiConfig";

export const fetchDietPlanLogService = async ({ runDate = "", days = 84 } = {}) =>
  apiFetcher(API_ENDPOINTS.SALES.SUPERADMINDIETPLANLOG, {
    method: "POST",
    body: JSON.stringify({ ...(runDate ? { run_date: runDate } : {}), days }),
    timeoutMs: 29000,
  });

// Newest run only, for the error label in the Super Admin header.
// → { status, today, latest: { run_date, status, has_error, clients_sent,
//                              plans_saved, week_start_date } | null }
export const fetchDietPlanStatusService = async () =>
  apiFetcher(API_ENDPOINTS.SALES.SUPERADMINDIETPLANLOG, {
    method: "POST",
    body: JSON.stringify({ status_only: true }),
    timeoutMs: 15000,
  });
