// Access-token renewal. The login access token is short-lived (15 min); this
// module gets a fresh one from POST /v1/auth/refresh-token, which reads the
// HttpOnly refresh cookie and replaces it with a new one every time.
//
// config/fetcher.js calls renewSession() after a 401 and shortly before expiry.
//   - One renewal at a time: callers in this tab share one promise, and tabs
//     take turns through a browser lock. The server accepts each refresh cookie
//     only once, so two tabs renewing together would get one of them rejected.
//   - Only the server saying "not valid" (401/403) ends the session. A dropped
//     connection or a server error is "unavailable": the user stays logged in.

import Cookies from "js-cookie";
import { API_BASE_URL, API_ENDPOINTS } from "../config/apiConfig";
import { decodeJwtPayload, persistRefreshedTokens } from "./user";

const LOCK_NAME = "respyr-token-refresh";
const REFRESH_TIMEOUT_MS = 20000;
const RETRY_DELAY_MS = 1000;
const RENEW_BEFORE_SECONDS = 60;
const EARLY_RETRY_PAUSE_MS = 30000;
const CLOCK_OFFSET_KEY = "auth_clock_offset_ms";

let renewPromise = null;
let earlyPausedUntil = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Server clock minus this device's clock, noted at each renewal. Without it, a
// computer whose clock is wrong would see every new token as already expired.
function clockOffsetMs() {
  try {
    return Number(localStorage.getItem(CLOCK_OFFSET_KEY)) || 0;
  } catch {
    return 0;
  }
}

function rememberClock(token) {
  const iat = Number(decodeJwtPayload(token)?.iat);
  if (!iat) return;
  try {
    localStorage.setItem(CLOCK_OFFSET_KEY, String(iat * 1000 - Date.now()));
  } catch {
    // storage blocked: use the device clock
  }
}

function secondsLeft(payload) {
  return Number(payload.exp) - (Date.now() + clockOffsetMs()) / 1000;
}

// True for a login token with under a minute left (or already expired). View-as
// tokens are left alone: renewing one ends the view, so it runs its full time.
export function isTokenExpiring(token) {
  const payload = token ? decodeJwtPayload(token) : null;
  if (!payload?.exp || payload.impersonated_by) return false;
  return secondsLeft(payload) < RENEW_BEFORE_SECONDS;
}

// The token another tab stored while this one was waiting, if it is usable.
function tokenFromOtherTab(staleToken) {
  const current = Cookies.get("access_token");
  if (!current || current === staleToken) return null;
  const payload = decodeJwtPayload(current);
  return payload?.exp && secondsLeft(payload) > 0 ? current : null;
}

async function requestRefresh() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}${API_ENDPOINTS.AUTH.REFRESH_TOKEN}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) return { status: "ended" };
    if (!res.ok) return { status: "unavailable" };

    const data = await res.json();
    if (!data?.ok || !data?.access_token) return { status: "unavailable" };

    persistRefreshedTokens(data);
    rememberClock(data.access_token);
    earlyPausedUntil = 0;
    return { status: "renewed", token: data.access_token };
  } catch {
    return { status: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

async function renewOnce(staleToken) {
  const ready = tokenFromOtherTab(staleToken);
  if (ready) return { status: "renewed", token: ready };

  let result = await requestRefresh();
  if (result.status === "unavailable") {
    await sleep(RETRY_DELAY_MS);
    result = await requestRefresh();
  }
  if (result.status === "ended") {
    // Browsers without locks: another tab may have renewed at the same moment.
    const other = tokenFromOtherTab(staleToken);
    if (other) return { status: "renewed", token: other };
  }
  return result;
}

// Renew the session. staleToken is the token that was rejected or is expiring.
// Resolves to { status: "renewed", token }, { status: "ended" } (log in again)
// or { status: "unavailable" } (could not reach the server; still logged in).
export function renewSession(staleToken) {
  // Cookies only work in the browser; server route handlers cannot renew.
  if (typeof document === "undefined") {
    return Promise.resolve({ status: "unavailable" });
  }
  if (renewPromise) return renewPromise;

  const run = () => renewOnce(staleToken);
  // navigator.locks needs https or localhost; without it, tabs do not take turns.
  renewPromise = (navigator.locks ? navigator.locks.request(LOCK_NAME, run) : run()).finally(() => {
    renewPromise = null;
  });
  return renewPromise;
}

// Renew ahead of a request when the token is about to expire, so the request is
// not rejected and sent twice. Best effort: if it does not work, the request
// still goes out and a 401 is handled as usual.
export async function renewIfExpiring() {
  if (typeof document === "undefined" || Date.now() < earlyPausedUntil) return;
  const token = Cookies.get("access_token");
  if (!isTokenExpiring(token)) return;
  const result = await renewSession(token);
  if (result.status !== "renewed") earlyPausedUntil = Date.now() + EARLY_RETRY_PAUSE_MS;
}

// Returns the new access token, or null if it could not be renewed.
export async function refreshAccessToken() {
  const result = await renewSession(Cookies.get("access_token"));
  return result.token || null;
}

// Wipe auth cookies and send the user back to login. Called only when the
// server says the session is over.
export function clearAuthAndRedirect() {
  if (typeof window === "undefined") return;

  Cookies.remove("access_token");
  Cookies.remove("user");
  Cookies.remove("dietician");

  // Avoid redirect loops if we're already on the login page.
  if (window.location.pathname !== "/") {
    window.location.href = "/";
  }
}
