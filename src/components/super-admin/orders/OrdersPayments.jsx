"use client";

// Website (/order) purchases as the Stripe webhook records them:
//   Shipping    one row per purchase: who to ship the device to, and the
//               FedEx tracking number / delivery status once it has shipped
//   Payments    one row per Stripe invoice: first payment, renewals, failures, refunds
//   Renewals    renewals that went through (paid; refunds still shown), with
//               which renewal each is and where the plan stands now
//   Upcoming    plans still set to renew within the next 10 days, soonest first
//   Cancellations  members who cancelled, newest first: still inside their paid
//               period (won't renew) or already ended, with what they paid and
//               Stripe's cancellation reason
//   Failed renewals  renewal payments that failed (or are still unpaid a day
//               later), with the reason from Stripe, the card and the next retry
//   Test codes  super admin only (showTestCodes), behind its own Google
//               Authenticator unlock (same authenticator as Settings)
//
// Rendered by /super-admin/orders and, read-only, by /trainer-admin/orders for
// the trainer admins in src/lib/ordersAccess.js. The table helpers exported
// here are also used by Facility admin › Payments (FacilityPaymentsPanel.jsx).

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, QrCode, RefreshCw } from "lucide-react";
import {
  ORDERS_SEARCH_MIN_LENGTH,
  fetchPaymentTransactionsService,
  fetchShippingAddressesService,
  fetchTestCodesService,
  fetchUpcomingRenewalsService,
  fetchCancellationsService,
  fetchFailedRenewalsService,
  fetchOrdersFacilityOptionsService,
  generateTestCodesService,
  restoreSubscriptionDiscountService,
  refreshTrackingService,
} from "@/services/superAdminOrdersService";
import TrackingCell from "@/components/super-admin/orders/ShipmentTracking";

// UAT-only features, hidden on production (admin.rysflo.com) and shown only on
// UAT / local hosts for testing. Decided after mount so server and client
// render alike.
// - FedEx tracking on the Shipping tab (status + Add tracking under the
//   address, Refresh tracking button, subtitle line): since 24 Nov 2026.
// - Facility / Facility admin filter above the cards: since 25 Nov 2026.
const UAT_ONLY_HOSTS = ["uat-frontend.d2jln4krjgobeh.amplifyapp.com", "localhost", "127.0.0.1"];
function useUatOnlyFeature() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const host = window.location.hostname;
    setShow(UAT_ONLY_HOSTS.includes(host) || host.startsWith("192.168."));
  }, []);
  return show;
}
const useShowFedexTracking = useUatOnlyFeature;
import { formatDate, formatMoney, humanizeStatus } from "@/components/super-admin/sales/salesFormat";
import { SalesCard, UpdatingPill, Skeleton, EmptyState, SectionError, StatusBadge } from "@/components/super-admin/sales/SalesUi";
import { SalesPagination } from "@/components/super-admin/sales/PurchaseTable";
import SettingsLockGate, { isTestCodesLocked } from "@/components/super-admin/SettingsLockGate";
import { trackEvent } from "@/lib/analytics";

const PAGE_LIMIT = 20;
const DEFAULT_PAYMENT_STATUSES = ["paid", "failed", "refunded", "partially_refunded", "open"];
const RENEWED_STATUSES = ["paid", "partially_refunded", "refunded"];
const UPCOMING_DAYS = 10;
const CANCEL_STATE_LABEL = { scheduled: "Still active, won't renew", ended: "Ended" };

const TABS = [
  { value: "shipping", label: "Shipping" },
  { value: "payments", label: "Payments" },
  { value: "renewals", label: "Renewals" },
  { value: "upcoming", label: "Upcoming renewals" },
  { value: "cancellations", label: "Cancellations" },
  { value: "failed", label: "Failed renewals" },
  { value: "codes", label: "Test codes" },
];

const PAYMENT_TYPE_LABEL = { first_payment: "First payment", renewal: "Renewal" };

// 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd".
export function ordinal(n) {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  return `${n}${suffix}`;
}

function errorMessage(err, fallback) {
  return err?.data?.message || err?.message || fallback;
}

export const Dash = () => <span className="text-[#A1A1A1]">—</span>;

// Code column: the referral code, plus a "Scanned QR" tag when the buyer came
// in through a QR sticker (referral_subscriptions.qr_id is only saved when the
// order page was opened from the sticker's link, never for a typed code).
export function CodeCell({ row }) {
  if (!row?.partner_code && !row?.qr_id) return <Dash />;
  return (
    <div className="flex flex-col items-start gap-1">
      {row.partner_code && <span className="font-mono text-[11px] text-[#535359]">{row.partner_code}</span>}
      {row.qr_id ? (
        <span
          title={`Bought by scanning QR sticker ${row.qr_id}`}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#EEF4FE] px-2 py-0.5 text-[11px] font-medium text-[#308BF9]"
        >
          <QrCode className="size-3" aria-hidden="true" />
          Scanned QR · <span className="font-mono">{row.qr_id}</span>
        </span>
      ) : (
        row.partner_code && <span className="text-[11px] text-[#A1A1A1]">Code or link, no scan</span>
      )}
    </div>
  );
}

// Older copy path: select a hidden textarea and copy it. Used where the
// Clipboard API is missing (plain-http LAN dev URL) or refused by the browser.
function copyWithTextarea(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  try {
    ta.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

async function copyText(text, { copied, failed }) {
  let ok = false;
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // permission refused: try the older path below
    }
  }
  if (!ok) ok = copyWithTextarea(text);
  if (ok) toast.success(copied);
  else toast.error(failed);
}

// One line, ready to paste into a courier form or map search:
// "915 W Price Rd, A, Brownsville, TX 78520, US".
function addressLine(a) {
  return [a.line1, a.line2, a.city, [a.state, a.postal_code].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
}

// What the address copy button puts on the clipboard: a block ready to paste
// into a shipping request.
//   Name: Mayra Alvarado
//   Email: mayraalvarado18@gmail.com
//   Phone: +19565170972
//   Address: 915 W Price Rd, A, Brownsville, TX 78520, US
//
//   Referred by: Meta Training, Ernesto Torres
// Referred by is the facility and its admin; the partner code when the code
// is not under a facility; left out for website purchases. Empty fields are
// left out too.
function shippingDetails(r) {
  const a = r.ship_to || {};
  const f = r.facility;
  const lines = [
    ["Name", a.name || r.customer?.name],
    ["Email", r.customer?.email],
    ["Phone", a.phone],
    ["Address", addressLine(a)],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`);
  const referredBy = f?.name
    ? [f.name, f.admin_name || f.admin_user_id].filter(Boolean).join(", ")
    : r.partner_code;
  if (referredBy) lines.push("", `Referred by: ${referredBy}`);
  return lines.join("\n");
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Status badge + note for a shipping row. The backend already reports "expired"
// for an active plan whose current_period_end has passed; the same rule is
// applied here so the badge never says Active past the end date.
export function describePlan(r) {
  let status = String(r.subscription_status || "").toLowerCase() || null;
  const end = r.current_period_end ? new Date(r.current_period_end) : null;
  const endMs = end && !Number.isNaN(end.getTime()) ? end.getTime() : null;
  const running = status === "active" || status === "trialing" || status === "past_due";
  if (running && endMs !== null && endMs <= Date.now()) status = "expired";

  let note = null;
  if (running && status !== "expired" && r.renewal_pending) {
    // Stripe opened the next period but its invoice is not paid yet.
    note = { text: "Renewal payment pending", tone: "text-[#A66B00]" };
  } else if (status === "cancelled" || status === "canceled") {
    note = r.canceled_at ? { text: `Cancelled ${formatDate(r.canceled_at)}`, tone: "text-[#B5363A]" } : null;
  } else if (status === "expired" && endMs !== null) {
    note = { text: `Ended ${formatDate(r.current_period_end)}`, tone: "text-[#535359]" };
  } else if (running && endMs !== null) {
    const daysLeft = Math.ceil((endMs - Date.now()) / DAY_MS);
    note =
      daysLeft <= 7
        ? { text: `Ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`, tone: "text-[#A66B00]" }
        : { text: `Renews ${formatDate(r.current_period_end)}`, tone: "text-[#A1A1A1]" };
  }
  return { status, note };
}

const th = "py-2.5 px-2.5 font-semibold whitespace-nowrap";
const td = "py-2.5 px-2.5";

// Member who cancelled, let the plan end, then bought again: counted as a
// renewal (backend services/rejoinedMembers.js).
export function RejoinedBadge({ date }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-[4px] whitespace-nowrap text-[#2F855A] bg-[#E6F6EC]">
      Re-joined Again{date ? ` · ${formatDate(date)}` : ""}
    </span>
  );
}

export function TableShell({ loading, error, onRetry, empty, emptyMessage, updating, minWidth, head, children }) {
  if (error) return <SectionError message={error} onRetry={onRetry} />;
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[44px] w-full" />
        ))}
      </div>
    );
  }
  if (empty) return <EmptyState message={emptyMessage} />;
  return (
    <div className="relative overflow-x-auto rounded-[10px] border border-[#E1E6ED]">
      <table className={`w-full text-[12px] ${minWidth} transition-opacity ${updating ? "opacity-50" : "opacity-100"}`} aria-busy={updating}>
        <thead>
          <tr className="bg-[#F5F7FA] text-[#535359] text-left">{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Customer({ customer }) {
  return (
    <>
      <div className="text-[#252525] font-semibold truncate">{customer?.name || "—"}</div>
      {customer?.email && <div className="text-[#A1A1A1] text-[11px] truncate">{customer.email}</div>}
      {customer?.profile_id && (
        <div className="font-mono text-[11px] text-[#535359] truncate">{customer.profile_id}</div>
      )}
    </>
  );
}

// Gym behind the partner code. An invited facility that was never set up has
// only the name typed on the invitation.
function FacilityName({ facility }) {
  if (!facility?.name) return <Dash />;
  return (
    <>
      <div className="text-[#252525] font-semibold break-words">{facility.name}</div>
      {facility.status === "invited" && <div className="text-[#A1A1A1] text-[11px]">Invited</div>}
    </>
  );
}

function FacilityAdmin({ facility }) {
  if (!facility?.admin_name && !facility?.admin_user_id) return <Dash />;
  return (
    <>
      <div className="text-[#252525] truncate" title={facility.admin_user_id || undefined}>
        {facility.admin_name || facility.admin_user_id}
      </div>
      {facility.admin_name && facility.admin_user_id && (
        <div className="text-[#A1A1A1] text-[11px] truncate" title={facility.admin_user_id}>
          {facility.admin_user_id}
        </div>
      )}
    </>
  );
}

function ShippingTable({ rows, canEditTracking = false, onTrackingChange, ...shell }) {
  const SHOW_FEDEX_TRACKING = useShowFedexTracking();
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1460px]"
      head={
        <>
          <th scope="col" className={th}>Purchased</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Ship to</th>
          <th scope="col" className={th}>Phone</th>
          <th scope="col" className={th}>Address</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Facility</th>
          <th scope="col" className={th}>Facility admin</th>
          <th scope="col" className={th}>Plan period</th>
          <th scope="col" className={th}>Subscription</th>
        </>
      }
    >
      {rows?.map((r) => {
        const a = r.ship_to || {};
        const cityLine = [a.city, a.state, a.postal_code].filter(Boolean).join(", ");
        const plan = describePlan(r);
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.purchased_at, true)}</td>
            <td className={`${td} max-w-[200px]`}>
              <Customer customer={r.customer} />
            </td>
            <td className={`${td} text-[#252525] whitespace-nowrap`}>{a.name || <Dash />}</td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{a.phone || <Dash />}</td>
            <td className={`${td} text-[#535359] max-w-[320px]`}>
              {a.line1 || cityLine ? (
                // Click anywhere on the address to copy the shipping details.
                <button
                  type="button"
                  onClick={() =>
                    copyText(shippingDetails(r), {
                      copied: "Shipping details copied",
                      failed: "Could not copy — select the address and copy manually.",
                    })
                  }
                  title="Copy name, email, phone, address and referrer"
                  aria-label={`Copy shipping details${a.name ? ` for ${a.name}` : ""}`}
                  className="group inline-flex items-start gap-1.5 text-left rounded-[8px] -mx-1.5 -my-1 px-1.5 py-1 hover:bg-[#EEF4FE] cursor-pointer transition-colors"
                >
                  <span className="min-w-0">
                    {a.line1 && <span className="block break-words">{a.line1}</span>}
                    {a.line2 && <span className="block break-words">{a.line2}</span>}
                    {(cityLine || a.country) && (
                      <span className="block text-[#A1A1A1] text-[11px]">{[cityLine, a.country].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  <Copy className="size-3.5 shrink-0 mt-0.5 text-[#A1A1A1] group-hover:text-[#308BF9]" aria-hidden="true" />
                </button>
              ) : (
                <Dash />
              )}
              {/* FedEx delivery status sits under the address (no own column, so
                  the table does not need to scroll); details open in a popup. */}
              {SHOW_FEDEX_TRACKING && (
                <div className="mt-2">
                  <TrackingCell row={r} canEdit={canEditTracking} onChange={onTrackingChange} />
                </div>
              )}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityName facility={r.facility} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityAdmin facility={r.facility} />
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>
              {r.renewal_pending && r.paid_period ? (
                // Show the period actually paid for, not the one Stripe opened.
                <>
                  <div>{formatDate(r.paid_period.start)}</div>
                  <div className="text-[#A1A1A1] text-[11px]">to {formatDate(r.paid_period.end)}</div>
                  <div className="text-[#A66B00] text-[11px]">Next period unpaid</div>
                </>
              ) : r.current_period_start || r.current_period_end ? (
                <>
                  <div>{formatDate(r.current_period_start)}</div>
                  <div className="text-[#A1A1A1] text-[11px]">to {formatDate(r.current_period_end)}</div>
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={td}>
              <StatusBadge status={plan.status} />
              {plan.note && <div className={`text-[11px] mt-1 whitespace-nowrap ${plan.note.tone}`}>{plan.note.text}</div>}
            </td>
          </tr>
        );
      })}
    </TableShell>
  );
}

function PaymentsTable({ rows, ...shell }) {
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1160px]"
      head={
        <>
          <th scope="col" className={th}>Date</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Type</th>
          <th scope="col" className={th}>Billing period</th>
          <th scope="col" className={`${th} text-right`}>Paid</th>
          <th scope="col" className={`${th} text-right`}>Refunded</th>
          <th scope="col" className={`${th} text-right`}>Stripe fee</th>
          <th scope="col" className={th}>Method</th>
          <th scope="col" className={th}>Status</th>
          <th scope="col" className={th}>Invoice</th>
        </>
      }
    >
      {rows?.map((r) => {
        const cur = r.currency;
        const method = r.payment_method?.type
          ? `${humanizeStatus(r.payment_method.type)}${r.payment_method.last4 ? ` •••• ${r.payment_method.last4}` : ""}`
          : null;
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.date, true)}</td>
            <td className={`${td} max-w-[200px]`}>
              <Customer customer={r.customer} />
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>
              {PAYMENT_TYPE_LABEL[r.type] || humanizeStatus(r.type)}
              {r.rejoined && (
                <div className="mt-1">
                  <RejoinedBadge />
                </div>
              )}
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>
              {r.period_start ? `${formatDate(r.period_start)} – ${formatDate(r.period_end)}` : <Dash />}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {/* A failed / open invoice collected nothing: show what Stripe tried to charge. */}
              {(r.status === "failed" || r.status === "open") && r.amount_due ? (
                <>
                  <div className="text-[#A1A1A1] font-semibold">{formatMoney(r.amount_paid, cur)}</div>
                  <div className={`text-[11px] ${r.status === "failed" ? "text-[#B5363A]" : "text-[#A66B00]"}`}>
                    {r.status === "failed" ? "Tried " : "Due "}
                    {formatMoney(r.amount_due.amount, r.amount_due.currency || cur)}
                  </div>
                </>
              ) : (
                <span className="text-[#252525] font-semibold">{formatMoney(r.amount_paid, cur)}</span>
              )}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {Number(r.amount_refunded) > 0 ? <span className="text-[#A66B00]">−{formatMoney(r.amount_refunded, cur)}</span> : <Dash />}
            </td>
            <td className={`${td} text-right tabular-nums text-[#535359] whitespace-nowrap`}>
              {r.fee != null ? formatMoney(r.fee, cur) : <Dash />}
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{method || <Dash />}</td>
            <td className={td}>
              <StatusBadge status={r.status} />
              {r.failure_message && <div className="text-[#B5363A] text-[11px] mt-1 max-w-[200px]">{r.failure_message}</div>}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <span className="font-mono text-[11px] text-[#A1A1A1]">{r.stripe?.invoice_id}</span>
            </td>
          </tr>
        );
      })}
    </TableShell>
  );
}

function RenewalsTable({ rows, ...shell }) {
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1380px]"
      head={
        <>
          <th scope="col" className={th}>Renewed</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Facility</th>
          <th scope="col" className={th}>Facility admin</th>
          <th scope="col" className={th}>Renewal</th>
          <th scope="col" className={th}>Billing period</th>
          <th scope="col" className={`${th} text-right`}>Paid</th>
          <th scope="col" className={th}>Method</th>
          <th scope="col" className={th}>Status</th>
          <th scope="col" className={th}>Plan now</th>
        </>
      }
    >
      {rows?.map((r) => {
        const cur = r.currency;
        const method = r.payment_method?.type
          ? `${humanizeStatus(r.payment_method.type)}${r.payment_method.last4 ? ` •••• ${r.payment_method.last4}` : ""}`
          : null;
        const plan = describePlan(r.plan || {});
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.date, true)}</td>
            <td className={`${td} max-w-[200px]`}>
              <Customer customer={r.customer} />
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityName facility={r.facility} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityAdmin facility={r.facility} />
            </td>
            <td className={`${td} text-[#252525] whitespace-nowrap`}>
              {r.rejoined ? <RejoinedBadge /> : r.renewal_number ? ordinal(r.renewal_number) : <Dash />}
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>
              {r.period_start ? `${formatDate(r.period_start)} – ${formatDate(r.period_end)}` : <Dash />}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              <div className="text-[#252525] font-semibold">{formatMoney(r.amount_paid, cur)}</div>
              {Number(r.amount_refunded) > 0 && <div className="text-[#A66B00] text-[11px]">−{formatMoney(r.amount_refunded, cur)} refunded</div>}
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{method || <Dash />}</td>
            <td className={td}>
              <StatusBadge status={r.status} />
              {r.failure_message && <div className="text-[#B5363A] text-[11px] mt-1 max-w-[200px]">{r.failure_message}</div>}
            </td>
            <td className={td}>
              {plan.status ? <StatusBadge status={plan.status} /> : <Dash />}
              {plan.note && <div className={`text-[11px] mt-1 whitespace-nowrap ${plan.note.tone}`}>{plan.note.text}</div>}
            </td>
          </tr>
        );
      })}
    </TableShell>
  );
}

// Stripe cancellation_details → plain words.
const CANCEL_REASON_LABEL = {
  cancellation_requested: "Member cancelled",
  payment_failed: "Payment failed",
  payment_disputed: "Payment disputed",
};
const CANCEL_FEEDBACK_LABEL = {
  too_expensive: "Too expensive",
  missing_features: "Missing features",
  switched_service: "Switched service",
  unused: "Not using it",
  customer_service: "Customer service",
  too_complex: "Too complex",
  low_quality: "Low quality",
  other: "Other",
};

// Cancel times are shown in Texas time (US Central), where these members live.
const TEXAS_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
function formatTexasTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : TEXAS_TIME.format(d);
}

// Where the cancel came from. The backend sends cancel_source: "app" when the
// mobile app saved a cancel reason / note, "stripe" for a cancel done in Stripe,
// "automatic" when Stripe ended it (payment failed). Older backends without
// cancel_source: a Stripe feedback / comment also means the app.
const CANCEL_SOURCE = {
  app: { label: "App", tone: "bg-[#EAF3FF] text-[#1F5FBF]" },
  stripe: { label: "Stripe", tone: "bg-[#F1ECFF] text-[#5B3FC4]" },
  automatic: { label: "Automatic", tone: "bg-[#FFF4E5] text-[#A66B00]" },
};
function cancelSource(r) {
  if (r.cancel_source) return CANCEL_SOURCE[r.cancel_source] || null;
  const c = r.cancellation;
  if (r.app_cancel || c?.feedback || c?.comment) return CANCEL_SOURCE.app;
  if (!c?.reason) return null;
  if (c.reason === "payment_failed" || c.reason === "payment_disputed") return CANCEL_SOURCE.automatic;
  return CANCEL_SOURCE.stripe;
}

function CancellationsTable({ rows, ...shell }) {
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1500px]"
      head={
        <>
          <th scope="col" className={th}>Cancelled (Texas time)</th>
          <th scope="col" className={th}>Cancelled from</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Facility</th>
          <th scope="col" className={th}>Facility admin</th>
          <th scope="col" className={th}>Purchased</th>
          <th scope="col" className={`${th} text-right`}>Paid in total</th>
          <th scope="col" className={th}>Reason</th>
          <th scope="col" className={th}>Access</th>
        </>
      }
    >
      {rows?.map((r) => {
        const p = r.payments;
        const c = r.cancellation;
        const reason = c ? CANCEL_REASON_LABEL[c.reason] || (c.reason ? humanizeStatus(c.reason) : null) : null;
        const feedback = c?.feedback ? CANCEL_FEEDBACK_LABEL[c.feedback] || humanizeStatus(c.feedback) : null;
        const scheduled = r.cancel_state === "scheduled";
        const left = scheduled ? renewsIn(r.access_ends) : null;
        const source = cancelSource(r);
        const app = r.app_cancel;
        const texas = r.canceled_at ? formatTexasTime(r.canceled_at) : null;
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} text-[#535359] whitespace-nowrap`} title={r.canceled_at || undefined}>
              {texas || <Dash />}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              {source ? (
                <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${source.tone}`}>{source.label}</span>
              ) : (
                <Dash />
              )}
            </td>
            <td className={`${td} max-w-[220px]`}>
              <Customer customer={r.customer} />
              {r.customer?.phone && <div className="text-[#535359] text-[11px] truncate">{r.customer.phone}</div>}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityName facility={r.facility} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityAdmin facility={r.facility} />
            </td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{r.purchased_at ? formatDate(r.purchased_at) : <Dash />}</td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {p ? (
                <>
                  <div className="text-[#252525] font-semibold">{formatMoney(p.total_paid, p.currency)}</div>
                  <div className="text-[#A1A1A1] text-[11px]">
                    {p.count} payment{p.count === 1 ? "" : "s"}
                    {p.renewals ? ` · ${p.renewals} renewal${p.renewals === 1 ? "" : "s"}` : ""}
                  </div>
                  {Number(p.total_refunded) > 0 && (
                    <div className="text-[#A66B00] text-[11px]">−{formatMoney(p.total_refunded, p.currency)} refunded</div>
                  )}
                </>
              ) : (
                <span className="text-[#A1A1A1] text-[11px]">No payment recorded</span>
              )}
            </td>
            <td className={`${td} max-w-[220px]`}>
              {reason || feedback || c?.comment || app ? (
                <>
                  {app?.reason && <div className="text-[#252525]">{humanizeStatus(app.reason)}</div>}
                  {app?.note && <div className="text-[#535359] text-[11px] italic break-words">“{app.note}”</div>}
                  {reason && <div className="text-[#252525]">{reason}</div>}
                  {feedback && <div className="text-[#535359] text-[11px]">{feedback}</div>}
                  {c?.comment && <div className="text-[#535359] text-[11px] italic break-words">“{c.comment}”</div>}
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={td}>
              <StatusBadge status={scheduled ? "active" : "cancelled"} />
              <div className={`text-[11px] mt-1 whitespace-nowrap ${scheduled ? "text-[#A66B00]" : "text-[#535359]"}`}>
                {scheduled
                  ? `Until ${formatDate(r.access_ends)}${left ? ` (${left.text.toLowerCase()})` : ""}, won't renew`
                  : r.access_ends
                    ? `Ended ${formatDate(r.access_ends)}`
                    : "Ended"}
              </div>
              {r.rejoined_at && (
                <div className="mt-1">
                  <RejoinedBadge date={r.rejoined_at} />
                </div>
              )}
            </td>
          </tr>
        );
      })}
    </TableShell>
  );
}

const FAILED_STATE_LABEL = { failed: "Failed", pending: "Not paid yet" };

// Renewal payments that did not go through: why (Stripe's decline reason in
// plain words), the card, the attempts and Stripe's next retry.
function FailedRenewalsTable({ rows, ...shell }) {
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1500px]"
      head={
        <>
          <th scope="col" className={th}>Failed on</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Facility</th>
          <th scope="col" className={th}>Renewal</th>
          <th scope="col" className={`${th} text-right`}>Amount</th>
          <th scope="col" className={th}>Reason</th>
          <th scope="col" className={th}>Card</th>
          <th scope="col" className={th}>Retry</th>
          <th scope="col" className={th}>Plan now</th>
        </>
      }
    >
      {rows?.map((r) => {
        const plan = describePlan(r.plan || {});
        const label = r.reason?.label || null;
        const message = r.reason?.message || r.failure_message || null;
        const code = r.reason?.decline_code || r.reason?.code || null;
        const card = r.card;
        const expired =
          card?.exp_year && card?.exp_month && new Date(card.exp_year, card.exp_month, 1).getTime() <= Date.now();
        const retry = r.next_retry_at ? renewsIn(r.next_retry_at) : null;
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} whitespace-nowrap`}>
              <div className="text-[#535359]">{r.failed_at ? formatDate(r.failed_at, true) : <Dash />}</div>
              <span
                className={`inline-block mt-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  r.state === "failed" ? "bg-[#FDECEC] text-[#B5363A]" : "bg-[#FFF4E0] text-[#A66B00]"
                }`}
              >
                {FAILED_STATE_LABEL[r.state] || humanizeStatus(r.state)}
              </span>
            </td>
            <td className={`${td} max-w-[220px]`}>
              <Customer customer={r.customer} />
              {r.customer?.phone && <div className="text-[#535359] text-[11px] truncate">{r.customer.phone}</div>}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityName facility={r.facility} />
              {(r.facility?.admin_name || r.facility?.admin_user_id) && (
                <div className="text-[#A1A1A1] text-[11px] truncate">Admin: {r.facility.admin_name || r.facility.admin_user_id}</div>
              )}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <div className="text-[#252525]">{r.renewal_number ? `${ordinal(r.renewal_number)} renewal` : <Dash />}</div>
              {r.period_start && (
                <div className="text-[#A1A1A1] text-[11px]">
                  {formatDate(r.period_start)} – {formatDate(r.period_end)}
                </div>
              )}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap text-[#252525] font-semibold`}>
              {r.amount_due ? formatMoney(r.amount_due.amount, r.amount_due.currency) : <Dash />}
            </td>
            <td className={`${td} max-w-[280px]`}>
              {label || message ? (
                <>
                  <div className="text-[#B5363A] font-semibold">{label || message}</div>
                  {label && message && message !== label && (
                    <div className="text-[#535359] text-[11px] break-words">Stripe: {message}</div>
                  )}
                  {code && <div className="text-[#A1A1A1] text-[10px] font-mono">{code}</div>}
                </>
              ) : (
                <span className="text-[#A1A1A1] text-[11px]">
                  {r.state === "pending" ? "No answer from the bank yet" : "Stripe gave no reason"}
                </span>
              )}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              {card?.last4 ? (
                <>
                  <div className="text-[#252525]">
                    {card.brand ? humanizeStatus(card.brand) : "Card"} •••• {card.last4}
                  </div>
                  {card.exp_month && card.exp_year && (
                    <div className={`text-[11px] ${expired ? "text-[#B5363A] font-semibold" : "text-[#A1A1A1]"}`}>
                      {expired ? "Expired " : "Expires "}
                      {String(card.exp_month).padStart(2, "0")}/{String(card.exp_year).slice(-2)}
                    </div>
                  )}
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={`${td} whitespace-nowrap`}>
              {r.paid_since ? (
                <div className="text-[#16A34A] font-semibold">Paid since {formatDate(r.paid_since)}</div>
              ) : r.next_retry_at ? (
                <>
                  <div className="text-[#252525]">Next try {formatDate(r.next_retry_at)}</div>
                  {retry && <div className={`text-[11px] ${retry.tone}`}>{retry.text}</div>}
                </>
              ) : r.attempt_count != null ? (
                <div className="text-[#B5363A]">No more retries</div>
              ) : (
                <Dash />
              )}
              {r.attempt_count ? (
                <div className="text-[#A1A1A1] text-[11px]">
                  {r.attempt_count} attempt{r.attempt_count === 1 ? "" : "s"} so far
                </div>
              ) : null}
            </td>
            <td className={td}>
              {plan.status ? <StatusBadge status={plan.status} /> : <Dash />}
              {plan.note && <div className={`text-[11px] mt-1 whitespace-nowrap ${plan.note.tone}`}>{plan.note.text}</div>}
            </td>
          </tr>
        );
      })}
    </TableShell>
  );
}

// "Today" / "Tomorrow" / "In 5 days", counted in calendar days on this
// computer's clock.
function renewsIn(iso) {
  const end = iso ? new Date(iso) : null;
  if (!end || Number.isNaN(end.getTime())) return null;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(end) - startOfDay(new Date())) / DAY_MS);
  if (days <= 0) return { text: "Today", tone: "text-[#A66B00]" };
  if (days === 1) return { text: "Tomorrow", tone: "text-[#A66B00]" };
  return { text: `In ${days} days`, tone: "text-[#A1A1A1]" };
}

// "2026-10" -> "Oct"
function shortMonth(ym) {
  const [y, m] = String(ym || "").split("-").map(Number);
  if (!y || !m) return ym || "";
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
}

function UpcomingRenewalsTable({ rows, canRepair = false, ...shell }) {
  // Per-subscription repair state: "working" | "repaired" | "ok" (already had
  // its discount) — keyed by stripe_subscription_id.
  const [repairState, setRepairState] = useState({});

  const restoreDiscount = async (r) => {
    const id = r.stripe_subscription_id;
    setRepairState((s) => ({ ...s, [id]: "working" }));
    try {
      const res = await restoreSubscriptionDiscountService(id);
      if (res?.repaired) {
        setRepairState((s) => ({ ...s, [id]: "repaired" }));
        toast.success(`Discount restored — ${r.customer?.name || id} renews at the referral price.`);
      } else {
        setRepairState((s) => ({ ...s, [id]: "ok" }));
        toast.info(res?.message || "Subscription already has its discount.");
      }
    } catch (err) {
      setRepairState((s) => ({ ...s, [id]: undefined }));
      toast.error(err?.data?.message || err?.message || "Could not restore the discount.");
    }
  };

  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      minWidth="min-w-[1460px]"
      head={
        <>
          <th scope="col" className={th}>Renews on</th>
          <th scope="col" className={th}>Customer</th>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Facility</th>
          <th scope="col" className={th}>Facility admin</th>
          <th scope="col" className={th}>Renewal</th>
          <th scope="col" className={th}>Purchased on</th>
          <th scope="col" className={`${th} text-right`}>Tests by month</th>
          <th scope="col" className={`${th} text-right`}>Last paid</th>
          <th scope="col" className={`${th} text-right`}>Renewal amount</th>
          <th scope="col" className={th}>Plan now</th>
        </>
      }
    >
      {rows?.map((r) => {
        const when = renewsIn(r.renews_at);
        const last = r.last_payment;
        const next = r.next_charge;
        const expected = r.expected_charge;
        const credit = r.breath_credit;
        // Stripe set to charge something other than the member's entitled
        // price (usually a dropped referral coupon) — flag it. Entitled price
        // minus the breath credit is also healthy: in the last ~36h before
        // renewal the credit job lowers Stripe's amount_due on purpose.
        const cents = (x) => Math.round(Number(x) * 100);
        const creditCents = credit ? cents(credit.amount) : 0;
        const mismatch =
          next &&
          expected &&
          cents(next.amount) !== cents(expected.amount) &&
          cents(next.amount) !== Math.max(0, cents(expected.amount) - creditCents);
        // A discount only exists when the member's price is below list price;
        // a code purchase at list price (e.g. the $1 test plan, where list and
        // referred were equal so no coupon was ever created) has nothing to
        // restore.
        const hasRealDiscount =
          expected &&
          r.plan_price?.amount != null &&
          Number(expected.amount) < Number(r.plan_price.amount);
        return (
          <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
            <td className={`${td} whitespace-nowrap`}>
              <div className="text-[#252525] font-semibold">{formatDate(r.renews_at, true)}</div>
              {when && <div className={`text-[11px] ${when.tone}`}>{when.text}</div>}
            </td>
            <td className={`${td} max-w-[200px]`}>
              <Customer customer={r.customer} />
            </td>
            <td className={`${td} whitespace-nowrap`}>
              <CodeCell row={r} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityName facility={r.facility} />
            </td>
            <td className={`${td} max-w-[200px]`}>
              <FacilityAdmin facility={r.facility} />
            </td>
            <td className={`${td} text-[#252525] whitespace-nowrap`}>{ordinal((Number(r.renewals_so_far) || 0) + 1)}</td>
            <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.purchased_at, true)}</td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {Array.isArray(r.tests_monthly) && r.tests_monthly.length ? (
                <>
                  {r.tests_monthly.map((t) => (
                    <div key={t.month} className="text-[12px]">
                      <span className="text-[#A1A1A1]">{shortMonth(t.month)}</span>{" "}
                      <span className={Number(t.count) > 0 ? "text-[#252525] font-semibold" : "text-[#A1A1A1]"}>
                        {Number(t.count) || 0}
                      </span>
                    </div>
                  ))}
                  {r.total_test_taken != null && (
                    <div className="text-[#A1A1A1] text-[11px]">total {r.total_test_taken}</div>
                  )}
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {last ? (
                <>
                  <div className="text-[#252525] font-semibold">{formatMoney(last.amount_paid, last.currency)}</div>
                  <div className="text-[#A1A1A1] text-[11px]">
                    {PAYMENT_TYPE_LABEL[last.type] || humanizeStatus(last.type)} · {formatDate(last.date)}
                  </div>
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
              {expected ? (
                <>
                  <div className="text-[#252525] font-semibold">
                    {formatMoney(expected.amount, expected.currency)}
                  </div>
                  <div className="text-[#A1A1A1] text-[11px]">
                    {expected.discounted && hasRealDiscount ? "referral price" : "list price"}
                  </div>
                  {credit && Number(credit.amount) > 0 && (
                    <>
                      <div className="text-[#1F7A4A] text-[11px]">
                        − {formatMoney(credit.amount, credit.currency)} breath credit ({credit.days} reading day{Number(credit.days) === 1 ? "" : "s"} so far)
                      </div>
                      <div className="text-[#252525] text-[11px] font-semibold">
                        = {formatMoney(Math.max(0, cents(expected.amount) - creditCents) / 100, expected.currency)} after credit
                      </div>
                    </>
                  )}
                  {mismatch && (
                    <div className="text-[#A66B00] text-[11px]">
                      Stripe set to charge {formatMoney(next.amount, next.currency)}
                    </div>
                  )}
                  {/* Repair control only where Stripe actually disagrees with
                      the entitled price (the amber rows): a healthy row gets
                      no button, so nothing invites a pointless click. */}
                  {canRepair && r.partner_code && hasRealDiscount && mismatch && (
                    repairState[r.stripe_subscription_id] === "repaired" ? (
                      <div className="text-[#1F7A4A] text-[11px] font-semibold">Discount restored ✓</div>
                    ) : repairState[r.stripe_subscription_id] === "ok" ? (
                      <div className="text-[#A1A1A1] text-[11px]">Discount already on file</div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => restoreDiscount(r)}
                        disabled={repairState[r.stripe_subscription_id] === "working"}
                        className="text-[#308BF9] text-[11px] underline underline-offset-2 hover:text-[#1D57A0] disabled:text-[#A1A1A1] disabled:no-underline cursor-pointer disabled:cursor-wait"
                      >
                        {repairState[r.stripe_subscription_id] === "working" ? "Restoring…" : "Restore discount"}
                      </button>
                    )
                  )}
                </>
              ) : next ? (
                <>
                  <div className="text-[#252525] font-semibold">{formatMoney(next.amount, next.currency)}</div>
                  <div className="text-[#A1A1A1] text-[11px]">from Stripe</div>
                </>
              ) : r.plan_price?.amount != null ? (
                <>
                  <div className="text-[#535359] font-semibold">
                    {formatMoney(r.plan_price.amount, r.plan_price.currency)}
                  </div>
                  <div className="text-[#A1A1A1] text-[11px]">list price</div>
                </>
              ) : (
                <Dash />
              )}
            </td>
            <td className={td}>{r.subscription_status ? <StatusBadge status={r.subscription_status} /> : <Dash />}</td>
          </tr>
        );
      })}
    </TableShell>
  );
}

const CODE_STATE = {
  unused: { label: "Unused", cls: "bg-[#EEF4FE] text-[#308BF9]" },
  redeemed: { label: "Redeemed", cls: "bg-[#E5F6EE] text-[#1F7A4A]" },
  expired: { label: "Expired", cls: "bg-[#F5F7FA] text-[#535359]" },
};

function CodeStateBadge({ state }) {
  const c = CODE_STATE[state] || { label: state || "—", cls: "bg-[#F5F7FA] text-[#535359]" };
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full text-[11px] font-semibold px-2.5 py-0.5 ${c.cls}`}>{c.label}</span>
  );
}

function CopyableCode({ code }) {
  return (
    <button
      type="button"
      onClick={() => copyText(code, { copied: `${code} copied`, failed: "Could not copy — select the code and copy manually." })}
      title="Copy code"
      className="font-mono text-[12px] font-semibold text-[#252525] bg-[#F5F7FA] hover:bg-[#EEF4FE] rounded-[8px] px-2 py-1 cursor-pointer transition-colors"
    >
      {code}
    </button>
  );
}

function TestCodesTable({ rows, ...shell }) {
  return (
    <TableShell
      {...shell}
      empty={!rows?.length}
      emptyMessage="No test codes yet. Generate one above."
      minWidth="min-w-[880px]"
      head={
        <>
          <th scope="col" className={th}>Code</th>
          <th scope="col" className={th}>Trainer</th>
          <th scope="col" className={th}>Created</th>
          <th scope="col" className={th}>Expires</th>
          <th scope="col" className={th}>Status</th>
          <th scope="col" className={th}>Redeemed by (profile)</th>
          <th scope="col" className={th}>Redeemed</th>
        </>
      }
    >
      {rows?.map((r) => (
        <tr key={r.id} className="border-t border-[#F5F7FA] align-top">
          <td className={`${td} whitespace-nowrap`}>
            <CopyableCode code={r.code} />
          </td>
          <td className={`${td} whitespace-nowrap`}>
            {r.trainer_code ? <span className="font-mono text-[11px] text-[#535359]">{r.trainer_code}</span> : <Dash />}
          </td>
          <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.created_at, true)}</td>
          <td className={`${td} text-[#535359] whitespace-nowrap`}>{formatDate(r.expires_at)}</td>
          <td className={td}>
            <CodeStateBadge state={r.state} />
          </td>
          <td className={`${td} whitespace-nowrap`}>
            {r.redeemed_profile_id ? <span className="font-mono text-[11px] text-[#535359]">{r.redeemed_profile_id}</span> : <Dash />}
          </td>
          <td className={`${td} text-[#535359] whitespace-nowrap`}>{r.redeemed_at ? formatDate(r.redeemed_at, true) : <Dash />}</td>
        </tr>
      ))}
    </TableShell>
  );
}

// Generate panel + the codes a generate call just returned (copy them from
// here; they are also first in the table below after the reload).
function GenerateTestCodes({ onGenerated, onLocked, disabled, trainer }) {
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [lastBatch, setLastBatch] = useState(null);

  const generate = async () => {
    setBusy(true);
    try {
      const res = await generateTestCodesService({ count });
      if (res?.status === false) throw new Error(res?.message || "Failed to generate codes");
      setLastBatch(res);
      toast.success(`${res.codes.length} code${res.codes.length === 1 ? "" : "s"} generated`);
      onGenerated?.();
    } catch (err) {
      if (isTestCodesLocked(err)) return onLocked?.();
      toast.error(errorMessage(err, "Failed to generate codes"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[10px] border border-[#E1E6ED] bg-[#FBFCFE] p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 w-[120px]">
          <span className="text-[#535359] text-[11px] font-semibold">How many</span>
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            aria-label="Number of codes"
            className="w-full rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] text-[#252525] focus:outline-none focus:border-[#308BF9] transition-colors cursor-pointer"
          >
            {[1, 2, 3, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={generate}
          disabled={busy || disabled || trainer?.found === false}
          className="rounded-[10px] bg-[#308BF9] text-white px-4 py-2 text-[12px] font-semibold hover:bg-[#2578DB] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {busy ? "Generating…" : "Generate codes"}
        </button>
        <p className="text-[#A1A1A1] text-[11px] mb-1">
          Each code onboards one app user for free (no payment). Codes expire in 30 days.
        </p>
      </div>
      {trainer && (trainer.found
        ? (
          <p className="text-[#535359] text-[11px]">
            Issued under <span className="font-semibold text-[#252525]">{trainer.name || trainer.email}</span>
            {trainer.name ? ` (${trainer.email})` : ""} · trainer code{" "}
            <span className="font-mono text-[#252525]">{trainer.code}</span> — whoever redeems one becomes that trainer's
            client.
          </p>
        )
        : (
          <p className="text-[#B5363A] text-[11px]">
            No active trainer account for <span className="font-semibold">{trainer.email}</span>. Test codes are issued
            under that trainer, and a code whose trainer the app can't resolve never redeems — so generating is blocked
            until the account exists.
          </p>
        ))}
      {lastBatch?.codes?.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[#535359] text-[11px] font-semibold">New:</span>
          {lastBatch.codes.map((c) => (
            <CopyableCode key={c} code={c} />
          ))}
        </div>
      )}
    </div>
  );
}

// The Test codes tab once SettingsLockGate has unlocked it. It loads its own
// list so nothing is requested while the tab is still locked; a
// TEST_CODES_LOCKED answer (unlock expired) sends it back to the code screen.
function TestCodesPanel({ onLocked }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTestCodesService({ page, limit: PAGE_LIMIT });
      if (id !== reqId.current) return;
      if (res?.status === false) throw new Error(res?.message || "Failed to load data");
      setData(res);
    } catch (err) {
      if (id !== reqId.current) return;
      if (isTestCodesLocked(err)) return onLocked();
      const msg = errorMessage(err, "Failed to load data");
      setError(msg);
      toast.error(msg);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [page, onLocked]);

  useEffect(() => {
    load();
  }, [load]);

  const pagination = data?.pagination;
  const totalPages = Math.max(1, pagination?.total_pages || 1);

  return (
    <>
      <GenerateTestCodes onGenerated={load} onLocked={onLocked} disabled={loading} trainer={data?.trainer} />
      <TestCodesTable
        rows={data?.codes}
        loading={loading && !data}
        updating={loading && Boolean(data)}
        error={error}
        onRetry={load}
      />
      {data && !error && (
        <SalesPagination
          page={page}
          limit={PAGE_LIMIT}
          total={pagination?.total || 0}
          totalPages={totalPages}
          disabled={loading}
          noun="codes"
          onPageChange={(p) => p >= 1 && p <= totalPages && p !== page && setPage(p)}
        />
      )}
    </>
  );
}

export function PaymentSummary({ summary }) {
  if (!summary?.length) return null;
  // One chip per status and currency, e.g. "Paid · 12 · $348.00".
  return (
    <div className="flex flex-wrap gap-2">
      {summary.map((s) => (
        <div key={`${s.status}-${s.currency}`} className="rounded-[10px] bg-[#F5F7FA] px-3 py-2 text-[12px] flex items-center gap-2">
          <StatusBadge status={s.status} />
          <span className="text-[#535359]">{s.count}</span>
          <span className="text-[#252525] font-semibold tabular-nums">{formatMoney(s.amount_paid, s.currency)}</span>
          {Number(s.amount_refunded) > 0 && <span className="text-[#A66B00] tabular-nums">−{formatMoney(s.amount_refunded, s.currency)}</span>}
        </div>
      ))}
    </div>
  );
}

// "$348.00 · ₹1,200.00": what went through (paid minus refunded) per currency.
function netByCurrency(summary) {
  const byCur = new Map();
  for (const s of summary || []) {
    const cur = s.currency || "usd";
    byCur.set(cur, (byCur.get(cur) || 0) + (Number(s.amount_paid) || 0) - (Number(s.amount_refunded) || 0));
  }
  return [...byCur.entries()].map(([cur, amt]) => formatMoney(amt, cur)).join(" · ");
}

// Six count cards at the top of every tab except Test codes: total sales (first payments
// + renewals), first payments, renewals, cancellations, upcoming renewals, failed
// renewals (clicking that one opens the Failed renewals tab).
// Each comes from its own request with limit 1, since only the totals matter.
// Sales count paid invoices (refunded ones included, as on the Renewals tab);
// failed and open attempts are left out.
function PaymentsOverview({ onOpenTab, facilityId = null }) {
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);
  // Loaded on its own so a backend without view=failed_renewals (prod before
  // the merge) only blanks this card, not the other five.
  const [failedRenewals, setFailedRenewals] = useState(null);

  useEffect(() => {
    let alive = true;
    setFailedRenewals(null);
    fetchFailedRenewalsService({ limit: 1, facilityId })
      .then((res) => {
        if (!alive) return;
        if (res?.status === false || !res?.summary) throw new Error("failed");
        setFailedRenewals({
          count: res.summary.total || 0,
          declined: res.summary.failed || 0,
          pending: res.summary.pending || 0,
        });
      })
      .catch(() => alive && setFailedRenewals({ unavailable: true }));
    return () => {
      alive = false;
    };
  }, [facilityId]);

  useEffect(() => {
    let alive = true;
    setStats(null);
    setFailed(false);
    Promise.all([
      fetchPaymentTransactionsService({ type: "first_payment", paidOnly: true, limit: 1, facilityId }),
      fetchPaymentTransactionsService({ type: "renewal", paidOnly: true, limit: 1, facilityId }),
      fetchCancellationsService({ limit: 1, facilityId }),
      fetchUpcomingRenewalsService({ days: UPCOMING_DAYS, limit: 1, facilityId }),
    ])
      .then(([first, renew, cancel, upcoming]) => {
        if (!alive) return;
        if ([first, renew, cancel, upcoming].some((r) => r?.status === false)) throw new Error("failed");
        const firstCount = first?.pagination?.total || 0;
        const renewCount = renew?.pagination?.total || 0;
        setStats({
          total: { count: firstCount + renewCount, amount: netByCurrency([...(first?.summary || []), ...(renew?.summary || [])]) },
          first: { count: firstCount, amount: netByCurrency(first?.summary) },
          renew: { count: renewCount, amount: netByCurrency(renew?.summary) },
          cancel: { count: cancel?.summary?.total ?? cancel?.pagination?.total ?? 0, scheduled: cancel?.summary?.scheduled || 0, ended: cancel?.summary?.ended || 0 },
          upcoming: { count: upcoming?.pagination?.total || 0 },
        });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [facilityId]);

  if (failed) return <p className="text-[#A66B00] text-[12px]">Could not load the sales totals.</p>;

  const cards = [
    { key: "total", label: "Total sales", hint: "First payments + renewals", accent: "#308BF9" },
    { key: "first", label: "New Sales", hint: "New purchases", accent: "#16A34A" },
    { key: "renew", label: "Renewal sales", hint: "Plans that renewed and were paid", accent: "#7C3AED" },
    { key: "cancel", label: "Cancellations", hint: null, accent: "#DC2626" },
    { key: "upcoming", label: "Upcoming renewals", hint: `Renewing in the next ${UPCOMING_DAYS} days`, accent: "#D97706" },
    { key: "failedRenewals", label: "Failed renewals", hint: "Renewal payments that did not go through", accent: "#B5363A", tab: "failed" },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {cards.map((c) => {
        const s = c.key === "failedRenewals" ? failedRenewals : stats?.[c.key];
        const hint =
          c.key === "cancel" && s
            ? `${s.scheduled} still active, won't renew · ${s.ended} ended`
            : c.key === "cancel"
              ? "Members who cancelled"
              : c.key === "failedRenewals" && s?.unavailable
                ? "Not available yet"
                : c.key === "failedRenewals" && s
                  ? `${s.declined} declined · ${s.pending} not paid yet`
                  : c.hint;
        const body = (
          <>
            <span className="text-[#535359] text-[11px] font-semibold">{c.label}</span>
            {s?.unavailable ? (
              <span className="text-[#A1A1A1] text-[22px] font-bold leading-tight">—</span>
            ) : s ? (
              <span className={`text-[22px] font-bold tabular-nums leading-tight ${c.key === "failedRenewals" && s.count > 0 ? "text-[#B5363A]" : "text-[#252525]"}`}>
                {s.count.toLocaleString()}
              </span>
            ) : (
              <Skeleton className="h-[26px] w-12" />
            )}
            {s?.amount ? <span className="text-[#252525] text-[12px] font-semibold tabular-nums">{s.amount}</span> : null}
            <span className="text-[#A1A1A1] text-[11px] leading-snug">{hint}</span>
          </>
        );
        const cls = "rounded-[12px] border border-[#E1E6ED] bg-white px-4 py-3 flex flex-col gap-1 text-left";
        return c.tab && onOpenTab ? (
          <button
            key={c.key}
            type="button"
            onClick={() => onOpenTab(c.tab)}
            title="Open the Failed renewals tab"
            className={`${cls} cursor-pointer hover:border-[#B5363A] hover:bg-[#FFF8F8] transition-colors`}
            style={{ borderTop: `3px solid ${c.accent}` }}
          >
            {body}
          </button>
        ) : (
          <div key={c.key} className={cls} style={{ borderTop: `3px solid ${c.accent}` }}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

// Facility filter above the count cards: pick by facility or by its facility
// admin (both pickers set the same facility). Scopes the cards and every tab.
function FacilityFilter({ facilities, value, onChange }) {
  const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""));
  const adminLabel = (f) => f.admin_name || f.admin_user_id || "No facility admin";
  const byFacility = [...facilities].sort(byName);
  const byAdmin = facilities.filter((f) => f.admin_user_id).sort((a, b) => adminLabel(a).localeCompare(adminLabel(b)) || byName(a, b));
  // An admin with more than one facility gets one option per facility.
  const adminCount = new Map();
  for (const f of byAdmin) adminCount.set(f.admin_user_id, (adminCount.get(f.admin_user_id) || 0) + 1);
  const selected = value ? facilities.find((f) => f.id === value) : null;
  const selectCls =
    "w-full rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] text-[#252525] focus:outline-none focus:border-[#308BF9] transition-colors cursor-pointer";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 w-full sm:w-auto sm:min-w-[240px]">
          <span className="text-[#535359] text-[11px] font-semibold">Facility</span>
          <select value={value || "all"} onChange={(e) => onChange(e.target.value)} aria-label="Filter by facility" className={selectCls}>
            <option value="all">All facilities</option>
            {byFacility.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name || `Facility #${f.id}`}
                {f.status && f.status !== "active" ? ` (${humanizeStatus(f.status)})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 w-full sm:w-auto sm:min-w-[240px]">
          <span className="text-[#535359] text-[11px] font-semibold">Facility admin</span>
          <select
            value={selected?.admin_user_id ? selected.id : "all"}
            onChange={(e) => onChange(e.target.value)}
            aria-label="Filter by facility admin"
            className={selectCls}
          >
            <option value="all">All facility admins</option>
            {byAdmin.map((f) => (
              <option key={f.id} value={f.id}>
                {adminLabel(f)}
                {adminCount.get(f.admin_user_id) > 1 ? ` (${f.name || `Facility #${f.id}`})` : ""}
              </option>
            ))}
          </select>
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange("all")}
            className="rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] font-semibold text-[#535359] hover:bg-[#EEF4FE] hover:text-[#308BF9] cursor-pointer transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      {selected && (
        <p className="text-[#535359] text-[12px]">
          Showing <span className="font-semibold text-[#252525]">{selected.name || `Facility #${selected.id}`}</span>
          {selected.admin_user_id ? (
            <>
              {" "}· facility admin <span className="font-semibold text-[#252525]">{adminLabel(selected)}</span>
            </>
          ) : null}
          : sales through the facility, its facility admin and its trainers. The cards and every tab below count only these.
        </p>
      )}
    </div>
  );
}

export default function OrdersPayments({ showTestCodes = false }) {
  const tabs = showTestCodes ? TABS : TABS.filter((t) => t.value !== "codes");
  const [tab, setTab] = useState("shipping");
  const [status, setStatus] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  // Facility filter: scopes the count cards and every tab's list.
  const [facilityId, setFacilityId] = useState(null);
  const [facilities, setFacilities] = useState(null);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshingTracking, setRefreshingTracking] = useState(false);
  const SHOW_FEDEX_TRACKING = useShowFedexTracking();
  const SHOW_FACILITY_FILTER = useUatOnlyFeature();
  const reqId = useRef(0);

  // Open a tab straight from a link, e.g. /super-admin/orders?tab=cancellations.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && wanted !== "shipping" && tabs.some((t) => t.value === wanted)) {
      setTab(wanted);
      setData(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search (same 400 ms / 3-char rule as Sales Analytics).
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed.length > 0 && trimmed.length < ORDERS_SEARCH_MIN_LENGTH) return;
    const t = setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setError(null);
    // TestCodesPanel loads the codes itself, after the unlock.
    if (tab === "codes") {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res =
        tab === "shipping"
          ? await fetchShippingAddressesService({ search, page, limit: PAGE_LIMIT, facilityId })
          : tab === "payments" || tab === "renewals"
            ? await fetchPaymentTransactionsService({
                status,
                type: tab === "renewals" ? "renewal" : "all",
                // Renewals lists members who did renew: no failed / open attempts.
                paidOnly: tab === "renewals",
                search,
                page,
                limit: PAGE_LIMIT,
                facilityId,
              })
            : tab === "cancellations"
              ? await fetchCancellationsService({ state: status, search, page, limit: PAGE_LIMIT, facilityId })
              : tab === "failed"
                ? await fetchFailedRenewalsService({ state: status, search, page, limit: PAGE_LIMIT, facilityId })
                : await fetchUpcomingRenewalsService({ days: UPCOMING_DAYS, search, page, limit: PAGE_LIMIT, facilityId });
      if (id !== reqId.current) return;
      if (res?.status === false) throw new Error(res?.message || "Failed to load data");
      // Renewals come back as view "payments" and upcoming as
      // "upcoming_renewals": tag them with their tab.
      setData(tab === "renewals" || tab === "upcoming" || tab === "failed" ? { ...res, view: tab } : res);
    } catch (err) {
      if (id !== reqId.current) return;
      const msg = errorMessage(err, "Failed to load data");
      setError(msg);
      toast.error(msg);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [tab, status, search, page, facilityId]);

  useEffect(() => {
    load();
  }, [load]);

  // Facilities for the filter (once). A backend without facility_options
  // (prod before the merge) just hides the filter.
  useEffect(() => {
    let alive = true;
    fetchOrdersFacilityOptionsService()
      .then((res) => {
        if (!alive) return;
        if (res?.status === false || !Array.isArray(res?.facilities)) throw new Error("failed");
        setFacilities(res.facilities);
      })
      .catch(() => alive && setFacilities([]));
    return () => {
      alive = false;
    };
  }, []);

  const changeFacility = (value) => {
    const id = value && value !== "all" ? Number(value) : null;
    if (id === facilityId) return;
    trackEvent("Orders Facility Filtered", { filtered: Boolean(id) });
    setFacilityId(id);
    setPage(1);
  };

  // Put a row's new FedEx tracking (or null after removing it) into the list
  // on screen without reloading the page.
  const setRowTracking = useCallback((subId, tracking) => {
    setData((d) =>
      d?.view === "shipping"
        ? { ...d, addresses: d.addresses.map((r) => (r.stripe_subscription_id === subId ? { ...r, tracking } : r)) }
        : d
    );
  }, []);

  // Ask FedEx again for this page's undelivered parcels (the backend skips
  // any checked in the last 30 minutes).
  const refreshTracking = async () => {
    const ids = (data?.view === "shipping" ? data.addresses : [])
      .filter((r) => r.tracking && !r.tracking.delivered)
      .map((r) => r.stripe_subscription_id);
    if (!ids.length) {
      toast.info("No parcels in transit on this page");
      return;
    }
    setRefreshingTracking(true);
    try {
      const res = await refreshTrackingService(ids);
      if (res?.status === false) throw new Error(res?.message || "Could not refresh tracking");
      for (const [subId, tracking] of Object.entries(res.tracking || {})) setRowTracking(subId, tracking);
      const { checked = 0, failed = 0, skipped = 0 } = res.summary || {};
      if (!checked && skipped) toast.success("Tracking is up to date (checked in the last 30 minutes)");
      else if (failed) toast.warning(`Checked ${checked} parcel${checked === 1 ? "" : "s"}; FedEx had no answer for ${failed}`);
      else toast.success(`Checked ${checked} parcel${checked === 1 ? "" : "s"} with FedEx`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not refresh tracking"));
    } finally {
      setRefreshingTracking(false);
    }
  };

  const changeTab = (value) => {
    if (value === tab) return;
    trackEvent("Orders Tab Viewed", { tab: value });
    setTab(value);
    setData(null);
    setStatus("all");
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  // Rows from the other tab must never render in this tab's table.
  const current = data?.view === tab ? data : null;
  const pagination = current?.pagination;
  const totalPages = Math.max(1, pagination?.total_pages || 1);
  const trimmed = searchInput.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < ORDERS_SEARCH_MIN_LENGTH;
  const filtersActive = Boolean(search) || status !== "all" || Boolean(facilityId);
  const statusOptions = current?.status_options || (tab === "renewals" ? RENEWED_STATUSES : DEFAULT_PAYMENT_STATUSES);
  // Renewals is the Payments list narrowed to paid renewal invoices: same
  // search, status filter and summary chips.
  const paymentsLike = tab === "payments" || tab === "renewals";

  const shell = {
    loading: loading && !current,
    updating: loading && Boolean(current),
    error,
    onRetry: load,
  };

  return (
    <div className="flex flex-col gap-5 pb-8">
      <div className="max-w-[640px]">
        <h1 className="text-[#252525] text-[20px] font-bold leading-tight tracking-[-0.4px]">Orders &amp; Payments</h1>
        <p className="text-[#535359] text-[13px] mt-1">
          Website purchases: where to ship each device, and every payment, renewal, failed payment and refund recorded from Stripe.
        </p>
      </div>

      <SalesCard
        title={
          tab === "shipping"
            ? "Shipping addresses"
            : tab === "payments"
              ? "Payment transactions"
              : tab === "renewals"
                ? "Renewals"
                : tab === "upcoming"
                  ? "Upcoming renewals"
                  : tab === "cancellations"
                    ? "Cancellations"
                    : tab === "failed"
                      ? "Failed renewals"
                      : "Test onboarding codes"
        }
        subtitle={
          tab === "shipping"
            ? `Name, phone and address entered on Stripe Checkout.${
                SHOW_FEDEX_TRACKING ? " Add the FedEx tracking number once a device ships to follow its delivery." : ""
              }`
            : tab === "payments"
              ? "One row per Stripe invoice. Stripe fee is shown only when it is in the same currency as the payment."
              : tab === "renewals"
                ? "Members whose plan renewed: one row per paid renewal, newest first. Failed renewal attempts are left out (see Payments). Plan now shows where the subscription stands today."
                : tab === "upcoming"
                  ? `Members whose plan renews in the next ${UPCOMING_DAYS} days, soonest first. Cancelled plans are left out. Renewal amount is the member's price: the discounted referral price when they bought with a partner code, list price otherwise.`
                  : tab === "cancellations"
                    ? "Members who cancelled their plan, newest first. A member who cancels keeps access until the end of the period they paid for, then the plan ends and is not renewed. Reason comes from Stripe (and the member's own feedback when they gave it)."
                    : tab === "failed"
                      ? "Renewal payments that did not go through, newest first: Failed when the bank or Stripe declined the charge, Not paid yet when there is still no answer a day later. Reason is Stripe's decline reason in plain words. Stripe retries a failed renewal automatically; a retry that succeeds removes the row from this list."
                      : "Free single-use codes for testing app onboarding — redeemed like a purchase code, but with no payment, sales or commission behind them."
        }
        action={<UpdatingPill show={loading && Boolean(current)} />}
      >
        <div role="tablist" aria-label="Orders view" className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const active = tab === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => changeTab(t.value)}
                className={`rounded-[10px] px-3.5 py-2 text-[12px] font-semibold transition-colors cursor-pointer ${
                  active ? "bg-[#308BF9] text-white" : "bg-[#F5F7FA] text-[#535359] hover:bg-[#EEF4FE]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {SHOW_FACILITY_FILTER && tab !== "codes" && facilities?.length > 0 && (
          <FacilityFilter facilities={facilities} value={facilityId} onChange={changeFacility} />
        )}

        {tab !== "codes" && <PaymentsOverview onOpenTab={changeTab} facilityId={facilityId} />}

        {paymentsLike && <PaymentSummary summary={current?.summary} />}

        {tab === "upcoming" && current && !search && (
          <div className="flex flex-wrap gap-2">
            <div className="rounded-[10px] bg-[#F5F7FA] px-3 py-2 text-[12px] flex items-center gap-2">
              <span className="text-[#252525] font-semibold tabular-nums">{pagination?.total || 0}</span>
              <span className="text-[#535359]">
                plan{pagination?.total === 1 ? "" : "s"} renewing in the next {current.filters?.days || UPCOMING_DAYS} days
              </span>
            </div>
          </div>
        )}

        {tab === "cancellations" && current?.summary && (
          <div className="flex flex-wrap gap-2">
            {[
              [current.summary.total, "cancelled in total"],
              [current.summary.scheduled, "still active, won't renew"],
              [current.summary.ended, "ended"],
              [current.summary.last_30_days, "cancelled in the last 30 days"],
            ].map(([n, label]) => (
              <div key={label} className="rounded-[10px] bg-[#F5F7FA] px-3 py-2 text-[12px] flex items-center gap-2">
                <span className="text-[#252525] font-semibold tabular-nums">{n || 0}</span>
                <span className="text-[#535359]">{label}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "failed" && current?.summary && (
          <div className="flex flex-wrap gap-2">
            {[
              [current.summary.total, "failed renewals in total"],
              [current.summary.failed, "declined"],
              [current.summary.pending, "not paid yet"],
              [current.summary.last_30_days, "in the last 30 days"],
            ].map(([n, label]) => (
              <div key={label} className="rounded-[10px] bg-[#F5F7FA] px-3 py-2 text-[12px] flex items-center gap-2">
                <span className="text-[#252525] font-semibold tabular-nums">{n || 0}</span>
                <span className="text-[#535359]">{label}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "codes" && (
          <SettingsLockGate kind="testCodes">{(relock) => <TestCodesPanel onLocked={relock} />}</SettingsLockGate>
        )}

        {tab !== "codes" && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 w-full md:w-auto md:flex-1 md:max-w-[420px]">
            <span className="text-[#535359] text-[11px] font-semibold">Search</span>
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                tab === "shipping"
                  ? "Search name, email, phone, city, postal code or code"
                  : tab === "upcoming"
                    ? "Search name, email or code"
                    : tab === "cancellations" || tab === "failed"
                      ? "Search name, email, profile ID or code"
                    : "Search name, email, invoice or code"
              }
              aria-label="Search"
              className="w-full rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] text-[#252525] placeholder:text-[#A1A1A1] focus:outline-none focus:border-[#308BF9] transition-colors"
            />
          </label>
          {SHOW_FEDEX_TRACKING && tab === "shipping" && current?.addresses?.some((r) => r.tracking && !r.tracking.delivered) && (
            <button
              type="button"
              onClick={refreshTracking}
              disabled={refreshingTracking}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] font-semibold text-[#535359] hover:bg-[#EEF4FE] hover:text-[#308BF9] disabled:opacity-60 cursor-pointer transition-colors"
            >
              <RefreshCw className={`size-3.5 ${refreshingTracking ? "animate-spin" : ""}`} aria-hidden="true" />
              {refreshingTracking ? "Checking FedEx…" : "Refresh tracking"}
            </button>
          )}
          {(paymentsLike || tab === "cancellations" || tab === "failed") && (
            <label className="flex flex-col gap-1 min-w-[170px]">
              <span className="text-[#535359] text-[11px] font-semibold">Status</span>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                aria-label={tab === "cancellations" ? "Cancellation status" : tab === "failed" ? "Failed renewal status" : "Payment status"}
                className="w-full rounded-[10px] border border-[#E1E6ED] bg-white px-3 py-2 text-[12px] text-[#252525] focus:outline-none focus:border-[#308BF9] transition-colors cursor-pointer"
              >
                <option value="all">All</option>
                {(tab === "cancellations"
                  ? current?.state_options || ["scheduled", "ended"]
                  : tab === "failed"
                    ? current?.state_options || ["failed", "pending"]
                    : statusOptions
                ).map((o) => (
                  <option key={o} value={o}>
                    {tab === "cancellations"
                      ? CANCEL_STATE_LABEL[o] || humanizeStatus(o)
                      : tab === "failed"
                        ? FAILED_STATE_LABEL[o] || humanizeStatus(o)
                        : humanizeStatus(o)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        )}
        {tab !== "codes" && tooShort && (
          <p className="text-[#A1A1A1] text-[11px] -mt-2">Type at least {ORDERS_SEARCH_MIN_LENGTH} characters to search.</p>
        )}

        {tab === "shipping" ? (
          <ShippingTable
            rows={current?.addresses}
            canEditTracking={showTestCodes}
            onTrackingChange={setRowTracking}
            {...shell}
            emptyMessage={filtersActive ? "No addresses match this search." : "No shipping addresses recorded yet."}
          />
        ) : tab === "payments" ? (
          <PaymentsTable
            rows={current?.payments}
            {...shell}
            emptyMessage={filtersActive ? "No payments match these filters." : "No payments recorded yet."}
          />
        ) : tab === "renewals" ? (
          <RenewalsTable
            rows={current?.payments}
            {...shell}
            emptyMessage={filtersActive ? "No renewals match these filters." : "No renewals recorded yet."}
          />
        ) : tab === "upcoming" ? (
          <UpcomingRenewalsTable
            rows={current?.upcoming}
            canRepair={showTestCodes}
            {...shell}
            emptyMessage={
              filtersActive ? "No upcoming renewals match this search." : `No plans renew in the next ${UPCOMING_DAYS} days.`
            }
          />
        ) : tab === "cancellations" ? (
          <CancellationsTable
            rows={current?.cancellations}
            {...shell}
            emptyMessage={filtersActive ? "No cancellations match these filters." : "No one has cancelled yet."}
          />
        ) : tab === "failed" ? (
          <FailedRenewalsTable
            rows={current?.failed_renewals}
            {...shell}
            emptyMessage={filtersActive ? "No failed renewals match these filters." : "No failed renewals. Every renewal so far went through."}
          />
        ) : null}

        {tab !== "codes" && current && !error && (
          <SalesPagination
            page={page}
            limit={PAGE_LIMIT}
            total={pagination?.total || 0}
            totalPages={totalPages}
            disabled={loading}
            noun={
              tab === "shipping" ? "addresses" : tab === "payments" ? "payments" : tab === "cancellations" ? "cancellations" : tab === "failed" ? "failed renewals" : "renewals"
            }
            onPageChange={(p) => p >= 1 && p <= totalPages && p !== page && setPage(p)}
          />
        )}
      </SalesCard>
    </div>
  );
}
