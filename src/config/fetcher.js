// config/fetcher.js
import Cookies from "js-cookie";
import { API_BASE_URL, API_ENDPOINTS } from "./apiConfig";
import { renewIfExpiring, renewSession, clearAuthAndRedirect } from "../lib/tokenRefresh";

// Endpoints that must NEVER trigger the refresh-and-retry flow: a 401 here is a
// real credential failure (bad login, dead refresh token), not an expired
// access token, so retrying would loop.
const NO_REFRESH_ENDPOINTS = [
  API_ENDPOINTS.AUTH.LOGIN,
  API_ENDPOINTS.AUTH.REFRESH_TOKEN,
   API_ENDPOINTS.AUTH.LOGOUT,
];

// Sends a request with the access token, renewing the token first when it is
// about to expire, and once more (then resending) if the server answers 401.
// send(token) must build and send the request.
async function sendWithAuth(send) {
  await renewIfExpiring();
  const token = Cookies.get("access_token");
  const res = await send(token);
  if (res.status !== 401) return res;

  const result = await renewSession(token);
  if (result.status === "renewed") return send(result.token);
  if (result.status === "ended") {
    clearAuthAndRedirect();
    return res;
  }

  // Not logged in, or running on the server: nothing to renew, keep the 401.
  if (!token) return res;

  // Server not reachable: still logged in, so the user can simply try again.
  const error = new Error("Connection problem. Please try again.");
  error.status = 503;
  error.isApiError = true;
  throw error;
}

// fetch() with the access token and the same renewal as apiFetcher, for our own
// /api/* routes. Returns the raw Response.
export function authFetch(url, options = {}) {
  return sendWithAuth((token) =>
    fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
  );
}

export async function apiFetcher(endpoint, options = {}) {
  const { timeoutMs, ...fetchOptions } = options;

  const controller = timeoutMs ? new AbortController() : null;
  const timeoutId = timeoutMs
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  // Builds the request, attaching the bearer token automatically. Uses the
  // refreshed token on the post-refresh retry, otherwise the current
  // access_token cookie — so individual callers don't have to set the
  // Authorization header themselves. A token a caller passes explicitly in
  // options.headers still wins (it's spread last over the default below).
  // Default to JSON unless the caller is sending FormData (the browser must set
  // the multipart boundary itself, so we leave Content-Type unset for those).
  const isFormData =
    typeof FormData !== "undefined" && fetchOptions.body instanceof FormData;

  const doFetch = (overrideToken) => {
    const token = overrideToken || Cookies.get("access_token");
    // return fetch(`${API_BASE_URL}${endpoint}`, {
    //   ...fetchOptions,
    //   signal: controller?.signal,
    //   headers: {
    //     ...(isFormData ? {} : { "Content-Type": "application/json" }),
    //     ...(token ? { Authorization: `Bearer ${token}` } : {}),
    //     ...(fetchOptions.headers || {}),
    //     ...(overrideToken
    //       ? { Authorization: `Bearer ${overrideToken}` }
    //       : {}),
    //   },
    // });
 
 return fetch(`${API_BASE_URL}${endpoint}`, {
  ...fetchOptions,

  credentials: "include",

  // signal: controller?.signal,
  signal: controller?.signal || fetchOptions.signal,

  headers: {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
    ...(overrideToken
      ? { Authorization: `Bearer ${overrideToken}` }
      : {}),
  },
});

  };

  try {
    const skipRenewal = NO_REFRESH_ENDPOINTS.some((e) => endpoint.startsWith(e));
    // Passing the token replaces any copy the caller put in its own headers,
    // which may have been read before the renewal.
    const res = skipRenewal ? await doFetch() : await sendWithAuth(doFetch);

    // Check content type and content length before parsing JSON
    const contentType = res.headers.get("content-type");
    const contentLength = res.headers.get("content-length");
    
    let data = null;
    
    // Only parse JSON if there's actual content
    if (contentType && contentType.includes("application/json") && contentLength !== "0") {
      try {
        data = await res.json();
      } catch (jsonError) {
        console.error("JSON parsing error:", jsonError);
        // If JSON parsing fails, treat as empty response
        data = null;
      }
    } else if (contentLength === "0" || !contentType) {
      // Empty response body
      console.warn("Empty response body for endpoint:", endpoint);
      data = null;
    }

    const apiSaysFail = data?.ok === false || data?.success === false;

    if (!res.ok || apiSaysFail) {
      const errorMessage =
        data?.error || data?.message || `Request failed with status ${res.status}`;

      const error = new Error(errorMessage);
      error.status = res.status;
      error.data = data;
      error.isApiError = true;
      throw error;
    }

    return data;
  } catch (error) {
    // AbortError => timeout by us
    if (error?.name === "AbortError") {
      const e = new Error(`Request timed out after ${timeoutMs} ms`);
      e.status = 408;
      e.isApiError = true;
      throw e;
    }

    if (!error.isApiError) {
      console.error("API Fetch Error:", error);
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

