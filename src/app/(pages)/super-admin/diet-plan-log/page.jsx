"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchDietPlanLogService } from "@/services/superAdminDietPlanLogService";
import { formatLocalDateTime } from "@/lib/localTime";

// Super Admin › Client › Diet plan log.
// The meal-plan generator runs every Thursday and makes a plan for the next
// Friday → Thursday week for every client who tested in the 72 hours before.
// This page shows, per run, who got a plan, who did not, and why.

const RUN_STATUS = {
  ok: { label: "OK", cls: "bg-[#EAF7ED] text-[#3FAF58]" },
  partial: { label: "Partly failed", cls: "bg-[#FFF8E1] text-[#E48326]" },
  failed: { label: "Failed", cls: "bg-[#FDEEEE] text-[#E74C3C]" },
  running: { label: "Running", cls: "bg-[#EEF5FF] text-[#308BF9]" },
  empty: { label: "No clients", cls: "bg-[#F0F2F5] text-[#535359]" },
  no_run: { label: "Did not run", cls: "bg-[#FDEEEE] text-[#E74C3C]" },
};

const CLIENT_STATUS = {
  generated: { label: "Generated", cls: "bg-[#EAF7ED] text-[#3FAF58]" },
  failed: { label: "Failed", cls: "bg-[#FDEEEE] text-[#E74C3C]" },
  pending: { label: "Waiting", cls: "bg-[#EEF5FF] text-[#308BF9]" },
  skipped: { label: "Not sent", cls: "bg-[#F0F2F5] text-[#535359]" },
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "failed", label: "Failed" },
  { key: "generated", label: "Generated" },
  { key: "pending", label: "Waiting" },
  { key: "skipped", label: "Not sent" },
];

const PAGE_SIZE = 20;

const SOURCE_LABEL = {
  generator: "Reported by the generator",
  backend: "Rejected by our backend",
  run: "Whole run failed",
  check: "Found by the after-run check",
};

function fmtDay(ymd, withYear = true) {
  if (!ymd) return "—";
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function Pill({ map, value }) {
  const s = map[value] || { label: value, cls: "bg-[#F0F2F5] text-[#535359]" };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${s.cls}`}>
      {s.label}
    </span>
  );
}

function Card({ label, value, hint, tone = "#252525", active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left bg-white rounded-[12px] border p-4 min-w-0 transition-colors cursor-pointer ${
        active ? "border-[#308BF9] ring-1 ring-[#308BF9]" : "border-[#E1E6ED] hover:border-[#C7D0DB]"
      }`}
    >
      <div className="text-[#535359] text-[12px] font-medium">{label}</div>
      <div className="text-[24px] font-semibold leading-tight mt-1" style={{ color: tone }}>
        {value}
      </div>
      {hint ? <div className="text-[#A1A1A1] text-[11px] mt-1">{hint}</div> : null}
    </button>
  );
}

export default function DietPlanLogPage() {
  const router = useRouter();
  const [runDate, setRunDate] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError("");
    fetchDietPlanLogService({ runDate })
      .then((res) => {
        if (stale) return;
        if (res?.status === false) throw new Error(res.message);
        setData(res);
      })
      .catch((err) => {
        if (stale) return;
        setError(err?.message || "Could not load the diet plan log");
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [runDate, reloadKey]);

  useEffect(() => {
    setFilter("all");
    setQ("");
  }, [runDate]);

  // Back to the first page whenever the list being paged changes.
  useEffect(() => {
    setPage(1);
  }, [runDate, filter, q, reloadKey]);

  const runs = data?.runs ?? [];
  const report = data?.report ?? null;
  const selected = report?.run_date || runDate;
  const s = report?.summary;

  const clients = useMemo(() => {
    const list = report?.clients ?? [];
    const term = q.trim().toLowerCase();
    return list.filter((c) => {
      if (filter !== "all" && c.status !== filter) return false;
      if (!term) return true;
      return [c.name, c.profile_id, c.dietitian_id].some((v) => v && String(v).toLowerCase().includes(term));
    });
  }, [report, filter, q]);

  const totalPages = Math.max(1, Math.ceil(clients.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageClients = clients.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const openProfile = (c) => {
    if (!c.profile_id) return;
    const params = new URLSearchParams({ profile_id: c.profile_id });
    if (c.dietitian_id) params.set("partner_code", c.dietitian_id);
    router.push(`/superadmin-trainer/clients-profile?${params.toString()}`);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[#252525] text-[20px] font-semibold leading-tight tracking-[-0.4px]">Diet plan log</h1>
          <p className="text-[#535359] text-[13px] mt-1 tracking-[-0.26px] max-w-[760px]">
            The diet plan generator runs every Thursday. It makes a plan for the next Friday → Thursday week for every
            client who took a reading in the 72 hours before the run. See who got a plan, who did not, and why.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          disabled={loading}
          className="rounded-full border border-[#E1E6ED] bg-white text-[#535359] text-[12px] font-semibold px-4 py-1.5 disabled:opacity-50 cursor-pointer"
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {error ? (
        <div className="rounded-[12px] border border-[#F5C2C0] bg-[#FDEEEE] text-[#C0392B] text-[13px] px-4 py-3">{error}</div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 items-start">
        {/* Runs */}
        <section className="bg-white rounded-[15px] border border-[#E1E6ED] p-4 min-w-0">
          <h2 className="text-[#252525] text-[14px] font-semibold mb-3">Weekly runs</h2>
          {loading && !data ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-[52px] rounded-[10px] bg-[#F0F2F5] animate-pulse" />
              ))}
            </div>
          ) : runs.length === 0 ? (
            <p className="text-[#A1A1A1] text-[12px]">No runs in the last 12 weeks.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 max-h-[640px] overflow-y-auto pr-1">
              {runs.map((r) => {
                const active = r.run_date === selected;
                return (
                  <li key={r.run_date}>
                    <button
                      type="button"
                      onClick={() => setRunDate(r.run_date)}
                      className={`w-full text-left rounded-[10px] border px-3 py-2 cursor-pointer transition-colors ${
                        active ? "border-[#308BF9] bg-[#F5F9FF]" : "border-transparent hover:bg-[#F7F8FA]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#252525] text-[13px] font-semibold">{fmtDay(r.run_date, false)}</span>
                        <Pill map={RUN_STATUS} value={r.status} />
                      </div>
                      <div className="text-[#A1A1A1] text-[11px] mt-0.5">
                        {r.no_run
                          ? "Generator did not run"
                          : `${r.clients_sent} sent · ${r.plans_saved} plan${r.plans_saved === 1 ? "" : "s"} saved`}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Selected run */}
        <section className="bg-white rounded-[15px] border border-[#E1E6ED] p-6 min-w-0 flex flex-col gap-5">
          {!report ? (
            <p className="text-[#A1A1A1] text-[13px]">{loading ? "Loading…" : "Pick a run on the left."}</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[#252525] text-[16px] font-semibold">Run on {fmtDay(report.run_date)}</h2>
                    <Pill map={RUN_STATUS} value={report.status} />
                  </div>
                  <p className="text-[#535359] text-[12px] mt-1">
                    {report.no_run
                      ? report.is_thursday
                        ? `The generator never asked for the client list, so no plans were made for ${fmtDay(report.week_start_date, false)} → ${fmtDay(report.week_end_date)}.`
                        : "The generator did not run on this day."
                      : `Started ${formatLocalDateTime(report.started_at)} · plan week ${fmtDay(report.week_start_date, false)} → ${fmtDay(report.week_end_date)}`}
                  </p>
                </div>
              </div>

              {report.no_run ? (
                <div className="rounded-[12px] border border-[#F5C2C0] bg-[#FDEEEE] text-[#C0392B] text-[13px] px-4 py-3">
                  Likely reason: the generator&apos;s weekly schedule is off, or the server it runs on is down.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Card
                      label="Sent to generator"
                      value={s.clients_sent}
                      hint={`${s.eligible} client${s.eligible === 1 ? "" : "s"} matched`}
                      active={filter === "all"}
                      onClick={() => setFilter("all")}
                    />
                    <Card
                      label="Plans generated"
                      value={s.generated}
                      tone="#3FAF58"
                      hint={s.extra_generated ? `+${s.extra_generated} saved outside the list` : null}
                      active={filter === "generated"}
                      onClick={() => setFilter("generated")}
                    />
                    <Card
                      label={s.pending ? "Failed / waiting" : "Failed"}
                      value={s.pending ? `${s.failed} / ${s.pending}` : s.failed}
                      tone="#E74C3C"
                      active={filter === "failed"}
                      onClick={() => setFilter("failed")}
                    />
                    <Card
                      label="Tested, not sent"
                      value={s.skipped}
                      hint="Level 1 or no macro summary"
                      active={filter === "skipped"}
                      onClick={() => setFilter("skipped")}
                    />
                  </div>

                  {report.run_problems?.length ? (
                    <div className="rounded-[12px] border border-[#F5C2C0] bg-[#FDEEEE] px-4 py-3">
                      <div className="text-[#C0392B] text-[13px] font-semibold mb-1">Problems with the whole run</div>
                      <ul className="list-disc pl-5 text-[#C0392B] text-[12px] space-y-0.5">
                        {report.run_problems.map((p, i) => (
                          <li key={i}>
                            {formatLocalDateTime(p.at)}: {p.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {FILTERS.map((f) => {
                        const n = f.key === "all" ? report.clients.length : report.clients.filter((c) => c.status === f.key).length;
                        if (f.key !== "all" && n === 0) return null;
                        return (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => setFilter(f.key)}
                            className={`rounded-full px-3 py-1 text-[12px] font-semibold cursor-pointer border ${
                              filter === f.key
                                ? "bg-[#308BF9] border-[#308BF9] text-white"
                                : "bg-white border-[#E1E6ED] text-[#535359]"
                            }`}
                          >
                            {f.label} ({n})
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="search"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search name, profile or trainer"
                      className="w-full sm:w-[260px] rounded-full border border-[#E1E6ED] px-4 py-1.5 text-[12px] outline-none focus:border-[#308BF9]"
                    />
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="text-[#A1A1A1] border-b border-[#E1E6ED]">
                          <th className="py-2 pr-3 font-medium">Client</th>
                          <th className="py-2 pr-3 font-medium">Trainer</th>
                          <th className="py-2 pr-3 font-medium">Latest test</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 font-medium">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clients.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-[#A1A1A1]">
                              {report.clients.length ? "No clients match." : "No client tested in the 72 hours before this run."}
                            </td>
                          </tr>
                        ) : (
                          pageClients.map((c) => (
                            <tr key={`${c.profile_id}|${c.dietitian_id}`} className="border-b border-[#F0F2F5] align-top">
                              <td className="py-2.5 pr-3">
                                <button
                                  type="button"
                                  onClick={() => openProfile(c)}
                                  className="text-left cursor-pointer hover:underline"
                                >
                                  <div className="text-[#252525] font-semibold">{c.name || "—"}</div>
                                  <div className="text-[#A1A1A1] text-[11px]">{c.profile_id}</div>
                                </button>
                              </td>
                              <td className="py-2.5 pr-3 text-[#535359] font-mono text-[11px]">{c.dietitian_id}</td>
                              <td className="py-2.5 pr-3 text-[#535359] whitespace-nowrap">
                                {c.test_time ? (
                                  <>
                                    {c.test_time.slice(0, 16)}
                                    {c.level_type ? <span className="text-[#A1A1A1]"> · L{c.level_type}</span> : null}
                                  </>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="py-2.5 pr-3">
                                <Pill map={CLIENT_STATUS} value={c.status} />
                              </td>
                              <td className="py-2.5 text-[#535359] min-w-[240px]">
                                {c.status === "generated" ? (
                                  <>
                                    Saved {formatLocalDateTime(c.generated_at)}
                                    {c.reason ? <div className="text-[#A1A1A1] text-[11px]">{c.reason}</div> : null}
                                  </>
                                ) : (
                                  <>
                                    {c.reason}
                                    {c.failure_source ? (
                                      <div className="text-[#A1A1A1] text-[11px]">{SOURCE_LABEL[c.failure_source] || c.failure_source}</div>
                                    ) : null}
                                  </>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {clients.length > PAGE_SIZE ? (
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-[#535359] text-[11px]">
                        Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, clients.length)} of{" "}
                        {clients.length}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={currentPage <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          className="rounded-full border border-[#E1E6ED] text-[#535359] text-[11px] font-semibold px-3 py-1 disabled:opacity-40 cursor-pointer"
                        >
                          Prev
                        </button>
                        <span className="text-[#535359] text-[11px]">
                          Page {currentPage} of {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={currentPage >= totalPages}
                          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                          className="rounded-full border border-[#E1E6ED] text-[#535359] text-[11px] font-semibold px-3 py-1 disabled:opacity-40 cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <p className="text-[#A1A1A1] text-[11px]">
                    Test times are shown as stored on the test. &ldquo;Not sent&rdquo; clients tested in the window but the
                    generator is never given them (level 1, or the test has no macro summary).
                  </p>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
