"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cookieManager } from "@/lib/cookies";
import { logoutService } from "@/services/authService";
import { ROLES } from "@/lib/user";
import { toast } from "sonner";
import RoleSwitcher, { isSwitchedView } from "@/components/RoleSwitcher";
import { fetchDietPlanStatusService } from "@/services/superAdminDietPlanLogService";

const MonoIcon = ({ src, size = 20, color = "#A1A1A1", alt = "" }) => (
  <span
    role="img"
    aria-label={alt}
    style={{
      width: size,
      height: size,
      display: "inline-block",
      backgroundColor: color,
      WebkitMaskImage: `url(${src})`,
      maskImage: `url(${src})`,
      WebkitMaskRepeat: "no-repeat",
      maskRepeat: "no-repeat",
      WebkitMaskSize: "contain",
      maskSize: "contain",
      WebkitMaskPosition: "center",
      maskPosition: "center",
    }}
  />
);

const MENU = [
  { name: "Overview",       icon: "/icons/hugeicons_home-05.svg",         path: "/super-admin/overview" },
  { name: "Trainer Admins", icon: "/icons/hugeicons_user-group.png",      path: "/super-admin/trainer-admins" },
  { name: "Trainers",       icon: "/icons/hugeicons_award-01.svg",        path: "/super-admin/trainers" },
  { name: "Invites Trainers",        icon: "/icons/hugeicons_award-01.svg",        path: "/trainer-admin/invites" },
  {
    name: "Client",
    icon: "/icons/hugeicons_user.svg",
    // path: "/super-admin/client-directory",
    submenu: [
      { name: "Client Directory", path: "/super-admin/client-directory" },
      { name: "All Clients", path: "/super-admin/all-clients" },
      { name: "Reading Tracker", path: "/super-admin/reading-tracker" },
      { name: "Diet plan log", path: "/super-admin/diet-plan-log", alertKey: "dietPlan" },
    ],
  },
  { name: "TA Analytics",    icon: "/icons/hugeicons_note-01.svg",        path: "/super-admin/analytics" },
  {
    name: "Commission",
    icon: "/icons/hugeicons_file-export.svg",
    submenu: [
      { name: "Facilities", path: "/super-admin/facilities" },
      { name: "QR codes", path: "/super-admin/qr-codes" },
      { name: "Payouts", path: "/super-admin/payouts" },
      { name: "Sales Analytics", path: "/super-admin/sales-analytics" },
      { name: "Orders & Payments", path: "/super-admin/orders" },
    ],
  },
];

const DROPDOWN_MENU = [
  { name: "Payouts",   icon: "/icons/hugeicons_file-export.svg",  path: "/super-admin/payouts" },
  { name: "Audit log", icon: "/icons/hugeicons_note-01.svg",      path: "/super-admin/audit-logs" },
  { name: "View as",   icon: "/icons/hugeicons_user-group.png",   path: "/super-admin/view-as" },
  { name: "Settings",  icon: "/icons/hugeicons_settings-03.svg",  path: "/super-admin/settings" },
];

// Latest diet-plan run status, cached for the tab so the header does not ask
// on every page change. The Diet plan log page itself always shows fresh data.
const DIET_PLAN_STATUS_KEY = "sa_diet_plan_status";
const DIET_PLAN_STATUS_TTL_MS = 10 * 60 * 1000;

const DIET_PLAN_ERROR_TEXT = {
  failed: "Last diet plan run failed",
  partial: "Last diet plan run partly failed",
  no_run: "Diet plan generator did not run",
};

function useDietPlanAlert(pathname) {
  const [alert, setAlert] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const onLogPage = pathname?.startsWith("/super-admin/diet-plan-log");
    try {
      const cached = JSON.parse(sessionStorage.getItem(DIET_PLAN_STATUS_KEY) || "null");
      if (cached && !onLogPage && Date.now() - cached.at < DIET_PLAN_STATUS_TTL_MS) {
        setAlert(cached.latest?.has_error ? cached.latest : null);
        return undefined;
      }
    } catch {
      // ignore a bad cache entry and ask again
    }
    fetchDietPlanStatusService()
      .then((res) => {
        if (cancelled) return;
        const latest = res?.latest || null;
        try {
          sessionStorage.setItem(DIET_PLAN_STATUS_KEY, JSON.stringify({ at: Date.now(), latest }));
        } catch {
          // storage full or blocked: just skip the cache
        }
        setAlert(latest?.has_error ? latest : null);
      })
      .catch(() => {
        // No label when the status cannot be read (e.g. older backend).
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return alert;
}

// Short word on the label, by the newest run's status.
const DIET_PLAN_LABEL = {
  failed: "Failed",
  partial: "Partly failed",
  no_run: "Not run",
};

function ErrorLabel({ title, status, compact = false }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-full bg-[#E74C3C] text-white font-semibold leading-none ${
        compact ? "text-[9px] px-1.5 py-[3px]" : "text-[10px] px-2 py-[3px]"
      }`}
    >
      {DIET_PLAN_LABEL[status] || "Check"}
    </span>
  );
}

export default function SuperAdminHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [openSubmenu, setOpenSubmenu] = useState(null);
  const [active, setActive] = useState(pathname);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [mobileSubmenuOpen, setMobileSubmenuOpen] = useState(null);

  const profileRef = useRef(null);
  // One element per dropdown, keyed by menu name. A single ref would only
  // hold the last dropdown rendered, so pointer-down on any other dropdown's
  // links would count as "outside" and close it before the click fired.
  const submenuRefs = useRef({});
  const dietPlanAlert = useDietPlanAlert(pathname);
  const alertTitle = dietPlanAlert
    ? `${DIET_PLAN_ERROR_TEXT[dietPlanAlert.status] || "Diet plan run has errors"} (${dietPlanAlert.run_date})`
    : "";
  const subHasAlert = (sub) => sub.alertKey === "dietPlan" && !!dietPlanAlert;
  const menuHasAlert = (m) => !!m.submenu?.some(subHasAlert);
  const mobileMenuRef = useRef(null);

  useEffect(() => {
    setActive(pathname);
    // close everything on navigation
    setIsMobileMenuOpen(false);
    setIsDropdownOpen(false);
    setOpenSubmenu(null);
  }, [pathname]);

  // close dropdowns / drawer when tapping outside (needed for touch devices)
  useEffect(() => {
    const handleOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
      const insideSubmenu = Object.values(submenuRefs.current).some(
        (el) => el && el.contains(e.target)
      );
      if (!insideSubmenu) {
        setOpenSubmenu(null);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target)) {
        setIsMobileMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, []);

  // const handleLogout = () => {
  //   try {
  //     cookieManager.clearAuth();
  //     localStorage.clear();
  //     setIsDropdownOpen(false);
  //     router.push("/");
  //   } catch (error) {
  //     console.error("Error during logout:", error);
  //   }
  // };


const handleLogout = async () => {
  try {
    await logoutService();

    cookieManager.clearAuth();
    localStorage.clear();

    setIsDropdownOpen(false);

    router.replace("/");
    router.refresh();
  } catch (error) {
    console.error("Error during logout:", error);

    toast.error("Unable to logout. Please try again.");
  }
};


  const handleNotificationClick = () => {
    toast.info("Coming Soon");
  };

  const isItemActive = (path) =>
    pathname === path || pathname?.startsWith(path + "/") || active === path;

  return (
    <>
      <div className="flex justify-between items-center bg-[#F5F7FA] p-4">
        {/* Left: hamburger (tab/mobile only) + logo */}
        <div className="flex items-center gap-3" ref={mobileMenuRef}>
          <button
            type="button"
            aria-label="Open menu"
            className="xl:hidden flex items-center cursor-pointer rounded-[15px] p-[13px] bg-white"
            onClick={() => setIsMobileMenuOpen((v) => !v)}
          >
            {isMobileMenuOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M6 6l12 12M18 6L6 18" stroke="#252525" strokeWidth="2" strokeLinecap="round" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M4 6h16M4 12h16M4 18h16" stroke="#252525" strokeWidth="2" strokeLinecap="round" />
              </svg>
            )}
          </button>

          <Link href="/super-admin/overview">
            <div className="flex flex-col items-center">
              <img src="/icons/logorespyr.png" alt="logo" width={50} height={50} />
            </div>
          </Link>

          {/* Mobile / tablet drawer */}
          {isMobileMenuOpen && (
            <div className="xl:hidden absolute left-4 right-4 top-[82px] z-50 bg-white rounded-[15px] shadow-lg border border-gray-100 p-2">
              {MENU.map((m) => {
                if (m.submenu) {
                  const isOpen = mobileSubmenuOpen === m.name;
                  return (
                    <div key={m.name}>
                      <button
                        type="button"
                        className="flex items-center justify-between w-full px-4 py-3 rounded-[10px] hover:bg-gray-100"
                        onClick={() => setMobileSubmenuOpen(isOpen ? null : m.name)}
                      >
                        <span className="flex items-center gap-3">
                          <MonoIcon src={m.icon} color="#A1A1A1" alt={m.name} />
                          <span className="font-semibold text-[12px] text-[#A1A1A1]">{m.name}</span>
                          {menuHasAlert(m) ? <ErrorLabel title={alertTitle} status={dietPlanAlert?.status} compact /> : null}
                        </span>
                        <svg
                          className={`w-3 h-3 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                          aria-hidden="true"
                          xmlns="http://www.w3.org/2000/svg"
                          fill="none"
                          viewBox="0 0 24 24"
                        >
                          <path stroke="#A1A1A1" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="m19 9-7 7-7-7" />
                        </svg>
                      </button>
                      {isOpen &&
                        m.submenu.map((sub) => {
                          const subActive = isItemActive(sub.path);
                          return (
                            <Link
                              key={sub.name}
                              href={sub.path}
                              onClick={() => {
                                setActive(sub.path);
                                setIsMobileMenuOpen(false);
                              }}
                              className={`flex items-center gap-2 w-full pl-12 pr-4 py-2.5 rounded-[10px] hover:bg-gray-100 font-semibold text-[12px] ${
                                subActive ? "text-[#308BF9]" : "text-[#A1A1A1]"
                              }`}
                            >
                              {sub.name}
                              {subHasAlert(sub) ? <ErrorLabel title={alertTitle} status={dietPlanAlert?.status} compact /> : null}
                            </Link>
                          );
                        })}
                    </div>
                  );
                }

                const itemActive = isItemActive(m.path);
                const color = itemActive ? "#308BF9" : "#A1A1A1";
                return (
                  <Link
                    key={m.name}
                    href={m.path}
                    onClick={() => {
                      setActive(m.path);
                      setIsMobileMenuOpen(false);
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 rounded-[10px] hover:bg-gray-100"
                  >
                    <MonoIcon src={m.icon} color={color} alt={m.name} />
                    <span className="font-semibold text-[12px]" style={{ color }}>
                      {m.name}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        {/* Center: desktop pill nav (unchanged above lg, hidden below) */}
        <div className="flex gap-2 items-center">
          <div className="hidden xl:flex gap-2 items-center">
            {MENU.map((m) => {
              const itemActive = isItemActive(m.path);
              const color = itemActive ? "#308BF9" : "#A1A1A1";

              if (m.submenu) {
                const isOpen = openSubmenu === m.name;
                return (
                  <div
                    key={m.name}
                    className="relative"
                    ref={(el) => {
                      submenuRefs.current[m.name] = el;
                    }}
                    onMouseEnter={() => setOpenSubmenu(m.name)}
                    onMouseLeave={() => setOpenSubmenu(null)}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (m.path) {
                          setActive(m.path);
                          router.push(m.path);
                        } else {
                          // tap fallback for touch devices where hover doesn't fire
                          setOpenSubmenu(isOpen ? null : m.name);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 cursor-pointer rounded-[15px] px-[16px] py-[12px] bg-white whitespace-nowrap"
                    >
                      <MonoIcon src={m.icon} color={color} alt={m.name} />
                      <span className="font-semibold text-[12px]" style={{ color }}>
                        {m.name}
                      </span>
                      {menuHasAlert(m) ? <ErrorLabel title={alertTitle} status={dietPlanAlert?.status} compact /> : null}
                      <svg
                        className={`w-3 h-3 ms-1 -me-0.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        fill="none"
                        viewBox="0 0 24 24"
                        style={{ color }}
                      >
                        <path
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="m19 9-7 7-7-7"
                        />
                      </svg>
                    </button>

                    {isOpen && (
                      <div className="absolute left-0 top-full z-50 bg-white border border-gray-100 rounded-[15px] shadow-lg w-48">
                        <ul className="p-2 text-sm font-medium">
                          {m.submenu.map((sub) => {
                            const subActive = isItemActive(sub.path);
                            return (
                              <li key={sub.name}>
                                <Link
                                  href={sub.path}
                                  onClick={() => {
                                    setActive(sub.path);
                                    setOpenSubmenu(null);
                                  }}
                                  className={`inline-flex items-center justify-between gap-2 w-full p-2 rounded hover:bg-gray-100 font-semibold text-[12px] ${
                                    subActive ? "text-[#308BF9]" : "text-[#A1A1A1] hover:text-[#252525]"
                                  }`}
                                >
                                  {sub.name}
                                  {subHasAlert(sub) ? <ErrorLabel title={alertTitle} status={dietPlanAlert?.status} /> : null}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <Link href={m.path} key={m.name}>
                  <button
                    className="flex items-center gap-1.5 cursor-pointer rounded-[15px] px-[16px] py-[12px] bg-white whitespace-nowrap"
                    onClick={() => setActive(m.path)}
                  >
                    <MonoIcon src={m.icon} color={color} alt={m.name} />
                    <span className="font-semibold text-[12px]" style={{ color }}>
                      {m.name}
                    </span>
                  </button>
                </Link>
              );
            })}
          </div>
          <RoleSwitcher currentRole={ROLES.SUPER_ADMIN} />
        </div>

        {/* Right: notification + profile */}
        <div className="flex items-center gap-3">
          <div
            className="flex items-center cursor-pointer rounded-[15px] p-[13px] bg-white"
            onClick={handleNotificationClick}
          >
            <MonoIcon src="/icons/hugeicons_notification-01.svg" color="#A1A1A1" alt="notification" />
          </div>

          <div
            className="relative"
            ref={profileRef}
            onMouseEnter={() => setIsDropdownOpen(true)}
            onMouseLeave={() => setIsDropdownOpen(false)}
          >
            <button
              type="button"
              aria-label="Account menu"
              className="flex items-center cursor-pointer rounded-[15px] p-[13px] bg-white"
              onClick={() => setIsDropdownOpen((v) => !v)}
            >
              <MonoIcon src="/icons/hugeicons_user.svg" color="#A1A1A1" size={20} alt="user" />
            </button>

            {isDropdownOpen && (
              <div className="absolute right-0 top-full w-48 bg-white rounded-[15px] shadow-lg p-1.5 z-50">
                {DROPDOWN_MENU.map((m) => {
                  const itemActive = isItemActive(m.path);
                  const color = itemActive ? "#308BF9" : "#A1A1A1";

                  return (
                    <Link href={m.path} key={m.name} onClick={() => setActive(m.path)}>
                      <button className="flex items-center gap-3 cursor-pointer w-full px-4 py-3 text-sm hover:bg-gray-100 rounded-[10px] transition-colors">
                        <MonoIcon src={m.icon} color={color} alt={m.name} />
                        <span className="font-semibold text-[12px]" style={{ color }}>
                          {m.name}
                        </span>
                      </button>
                    </Link>
                  );
                })}

                <div className="my-1 border-t border-gray-100" />

                <button
                  onClick={handleLogout}
                  className="flex items-center cursor-pointer w-full px-4 py-3 text-sm text-[#A1A1A1] hover:bg-gray-100 transition-colors"
                >
                  <span className="ml-3 cursor-pointer">Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#F5F7FA] pb-4">
        <span className="inline-block rounded-full bg-[#252525] text-white text-[10px] font-semibold px-2.5 py-1 uppercase tracking-wide whitespace-nowrap">
          Super Admin
        </span>
      </div>
    </>
  );
}