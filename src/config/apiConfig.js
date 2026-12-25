
// config/apiConfig.js

// Base URLs (different for local, staging, prod)
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "https://api.respyr.ai";

// API version for the Node/Lambda backend (bump to v2, v3… in one place)
export const API_VERSION =
  process.env.NEXT_PUBLIC_API_VERSION || "v1";

// Centralized API endpoints
export const API_ENDPOINTS = {
  AUTH: {
    // LOGIN: "/humors_app/app_final/dieticianapp/web/api/dietician_login",
    LOGIN: `/${API_VERSION}/auth/login`,
    REFRESH_TOKEN: `/${API_VERSION}/auth/refresh-token`,
    LOGOUT: `/${API_VERSION}/auth/logout`,
     SEND_OTP: `/${API_VERSION}/auth/send_diatitian_otp`,
     VERIFY_OTP: `/${API_VERSION}/auth/verify_diatitian_otp`, 
    // SEND_OTP: `/${API_VERSION}/humors_app/app_final/dieticianapp/web/api/send_diatitian_otp`,
    RESET_PASSWORD: `/${API_VERSION}/auth/update_diatitian_password`,
    DIETPLANSTATUS: `/${API_VERSION}/dietitian/api/web/update_diet_plan_status`,
    UPDATEPASSWORDSERVICE: `/${API_VERSION}/dietitian/api/web/reset_password`
  },
  CLIENT: {
    CLIENTTABLE: `/${API_VERSION}/dietitian/api/web/get_clients_with_diet_plan`,
    CLIENTS_DASHBOARD: `/${API_VERSION}/dietitian/api/web/get-clients-data-total-missed-test`,
    CLIENTS_DASHBOARD_MASKED: `/${API_VERSION}/dietitian/api/web/get-clients-data-total-missed-test-masked`,
    TRAINERADMINCLIENTSLISTDIR: `/${API_VERSION}/dietitian/api/web/trainer-admin-clients-list-dir`,
  },
  CALENDER: {
    CALENDERTABLE: `/${API_VERSION}/dietitian/api/web/get_calander_fill_data`
  },
  PROFILESCOREANALYSIS: {
    GRAPH: `/${API_VERSION}/dietitian/api/web/get_score_trend1`,
    SCORESINSIGHT: `/${API_VERSION}/dietitian/api/web/get_latest_test_by_date`
  },
  PLAN: {
    PLANSUMMARYFORM: `/${API_VERSION}/dietitian/api/web/insert_diet_plan_strategy`,
    DIETPLAN: `/${API_VERSION}/dietitian/api/web/update_diet_plan_json`,
    DIETPLANJSON: `/${API_VERSION}/dietitian/api/web/fetch_diet_json`,
    DELETEDIETPLAN: `/${API_VERSION}/dietitian/api/web/delete_diet_plan`,
    UPDATEDIETFOOD: `/${API_VERSION}/dietitian/api/web/trainer-update-weekly-food-json`,
    // Same add/update/delete contract, but against weekly_food_json_suggestions_newtest (DietPlanNew)
    UPDATEDIETFOODNEWTEST: `/${API_VERSION}/dietitian/api/web/trainer-update-weekly-food-json-newtest`,
    // "Reset week" for DietPlanNew — puts the weekly_food_json_suggestions_newtest
    // row back to its originally generated plan (drops every trainer edit).
    RESETWEEKLYFOODJSONNEWTEST: `/${API_VERSION}/dietitian/api/web/reset-weekly-food-json-newtest`
  },
  CLIENTPROFILE: {
    CLIENTPROFILEDATA: `/${API_VERSION}/dietitian/api/web/get_client_data`,
    CLIENTPROFILEDETAILS: `/${API_VERSION}/dietitian/api/web/get-graph-all-seven-trends-graph`,
    CLIENTINDIVIDUALPROFILE: `/${API_VERSION}/dietitian/api/web/get-data-points-score-all-ranges-coach`,
    CLIENTINDIVIDUALPROFILEMASKING: `/${API_VERSION}/dietitian/api/web/get-data-points-score-all-ranges-coach-masking`,
    CLIENTPROFILEDATESLIST: `/${API_VERSION}/dietitian/api/web/get-profile-details-dates-taken`,
    CLIENTWEEKLYDATES: `/${API_VERSION}/dietitian/api/web/get-weekly-tab-list`,
    // Week tabs for DietPlanNew — same payload/response shape as get-weekly-tab-list,
    // but backed by weekly_food_json_suggestions_newtest
    CLIENTWEEKLYDATESNEWTEST: `/${API_VERSION}/dietitian/api/web/get-weekly-tab-list-newtest`,
    GETCLIENTPROFILEDETAILS: `/${API_VERSION}/dietitian/api/web/get_client_profile_details`,
    GETCLIENTPROFILEDETAILSMASKED: `/${API_VERSION}/dietitian/api/web/get_client_profile_details_masked`

  },
  MEALANALYSIS: {
    WEEKLYANALYSISCOMPLETE: `/${API_VERSION}/dietitian/api/web/weekly_analysis_complete`,
    //  WEEKLYANALYSISCOMPLETE1:"/dietitian/api/web/weekly_analysis_complete1",
    WEEKLYANALYSISCOMPLETE1: `/${API_VERSION}/dietitian/api/web/weekly_analysis_complete_lambda`,
    CHECKWEEKLYANALYSIS: `/${API_VERSION}/dietitian/api/web/check_weekly_analysis`,
    ADDFOOD: `/${API_VERSION}/dietitian/api/web/save_weekly_food_json`,
    GETFOOD: `/${API_VERSION}/dietitian/api/web/get_save_weekly_food_json`
  },
  DASHBOARD: {
    TABLECARDS: `/${API_VERSION}/dietitian/api/web/test_statistic_by_dietitian`,
    TESTANALYTICS: `/${API_VERSION}/dietitian/api/web/get_test_analytics`
  },
  TESTINFO: {
    TESTREMAINING: `/${API_VERSION}/dietitian/api/web/get_test_stat`
  },
  PLANHISTORY: {
    CLIENTLOG: `/${API_VERSION}/dietitian/api/app/get_diet_plan_statistics`
  },
  SEARCH: {
    SEARCHCLIENT: `/${API_VERSION}/dietitian/api/web/get-search-clients-details`
  },
  DIETANALYSIS: {
    DIETANALYSISPLAN: `/${API_VERSION}/dietitian/api/web/get_weekly_food_json_suggestions_weeks`,
    // Recipe-level weekly plan (nutrition, ingredients, method, alternatives) used by DietPlanNew
    DIETANALYSISPLANNEWTEST: `/${API_VERSION}/dietitian/api/web/get_weekly_food_json_suggestions_weeks_newtest`,
    APPROVALPLAN: `/${API_VERSION}/dietitian/api/web/food_json_suggestion_approve_plan`,
    // "Approve week" for DietPlanNew — flips status on a weekly_food_json_suggestions_newtest row
    APPROVALPLANNEWTEST: `/${API_VERSION}/dietitian/api/web/food_json_suggestion_approve_plan_newtest`,
    // Read-only client food log (what the client actually ate) for DietPlanNew's "Food log" popup
    FOODLOG: `/${API_VERSION}/dietitian/api/web/food-log`
  },
  MACROSANALYSIS: {
    GETMACROSUMMARY: `/${API_VERSION}/dietitian/api/web/get_macro_summary_by_date`,
    // Hand-edited macros with a date range; the diet-plan worker uses them
    // instead of the test's macros while the range covers the plan week.
    GETMACROOVERRIDES: `/${API_VERSION}/dietitian/api/web/get_macro_overrides`,
    SAVEMACROOVERRIDE: `/${API_VERSION}/dietitian/api/web/save_macro_override`,
    REMOVEMACROOVERRIDE: `/${API_VERSION}/dietitian/api/web/remove_macro_override`,
  },
  HABITMONITORING: {
    GETHABITSDATA: `/${API_VERSION}/dietitian/api/web/habits-manager`
  },
  LEVELUPDATE: {
    LEVEL: `/${API_VERSION}/dietitian/api/web/level-type-update-change`
  },
  TRAINER: {
    TRAINERDIRECTION: `/${API_VERSION}/dietitian/api/web/get_trainer_direction`
  },

  WEIGHTTRACKING: {
    GETWEIGHTLOGS: `/${API_VERSION}/dietitian/api/web/weight-tracking`
  },

  ADMINPANEL: {
    INVITETRAINERADMIN: `/${API_VERSION}/dietitian/api/web/super-admin-invite-admin`,
    SUPERADMINOVERVIEW: `/${API_VERSION}/dietitian/api/web/super-admin-overview`,
    TRAINERADMINLIST: `/${API_VERSION}/dietitian/api/web/list-admin-trainer-users`,
    LISTALLTRAINERSFORSUPERADMIN: `/${API_VERSION}/dietitian/api/web/list-all-trainers-for-super-admin`,
    SUPERADMINALLCLIENTSOVERVIEW: `/${API_VERSION}/dietitian/api/web/super-admin-all-clients-overview`,
    TRAINERCLIENTSOVERVIEWFORSUPERADMIN: `/${API_VERSION}/dietitian/api/web/trainer-clients-overview-for-super-admin`,
    REVOKETRAINERADMININVITE: `/${API_VERSION}/dietitian/api/web/revoke-admin-invite`,
    RESENDUSERINVITE: `/${API_VERSION}/dietitian/api/web/resend-user-invite`,
    REVOKEUSERINVITE: `/${API_VERSION}/dietitian/api/web/revoke-user-invite`,

    INVITETRAINER: `/${API_VERSION}/dietitian/api/web/admin-invite-trainer`,
    SUPERADMININVITETRAINER: `/${API_VERSION}/dietitian/api/web/super-admin-invite-trainer`,
    TRAINERLISTINVITES: `/${API_VERSION}/dietitian/api/web/trainer-admin-overview`,
    REVOKETRAINERCLIENTINVITE: `/${API_VERSION}/dietitian/api/web/revoke-trainer-client-invite`,
    TRAINERADMINTRAINERSUMMARY: `/${API_VERSION}/dietitian/api/web/trainer-admin-trainers-summary`,
    SUPERADMINTRAINERSUMMARY: `/${API_VERSION}/dietitian/api/web/super-admin-trainers-summary`,
    SUPERADMINREVOKETRAINER: `/${API_VERSION}/dietitian/api/web/super-admin-revoke-trainers`,
    SUPERADMINRESENDTRAINER: `/${API_VERSION}/dietitian/api/web/super-admin-resend-trainers`,
    SENDTRAINERCLIENTINVITE: `/${API_VERSION}/dietitian/api/web/send_trainer_client_invite`,
    REFERRALCLIENTLIST: `/${API_VERSION}/dietitian/api/web/referral-client-list`,
    REVOKECLIENTSUBSCRIPTIONINVITE: `/${API_VERSION}/dietitian/api/web/revoke-client-subscription-invite`,
    RESENDCLIENTSUBSCRIPTIONINVITE: `/${API_VERSION}/dietitian/api/web/resend-client-subscription-invite`,
    EXTENDCLIENTFREETRIAL14DAYS: `/${API_VERSION}/dietitian/api/web/extend-client-free-trial-14days`,
        TRAINERSALESANALYTICS: `/${API_VERSION}/dietitian/api/web/trainer-sales-analytics`,
         MANAGEADMINGROUPS: `/${API_VERSION}/dietitian/api/web/manage_admin_groups`,
          GETGROUPDETAILS: `/${API_VERSION}/dietitian/api/web/get_group_details`,
          GETGROUPONBOARDING: `/${API_VERSION}/dietitian/api/web/get_group_onboarding`,
          GETGROUPPERIODREADERS: `/${API_VERSION}/dietitian/api/web/get_group_period_readers`,


    // Super-admin "View as" (read-only impersonation)
    VIEWASLIST: `/${API_VERSION}/dietitian/api/web/super-admin-view-as-list`,
    VIEWASSTART: `/${API_VERSION}/dietitian/api/web/super-admin-view-as`,
    // Its Google Authenticator gate (view-as-lock.js), separate from Settings/Test codes
    VIEWASLOCKSTATUS: `/${API_VERSION}/dietitian/api/web/view-as-lock-status`,
    VIEWASLOCKREQUEST: `/${API_VERSION}/dietitian/api/web/view-as-lock-request`,
    VIEWASLOCKVERIFY: `/${API_VERSION}/dietitian/api/web/view-as-lock-verify`,
    VIEWASMFASETUP: `/${API_VERSION}/dietitian/api/web/view-as-mfa-setup`,
    VIEWASMFACONFIRM: `/${API_VERSION}/dietitian/api/web/view-as-mfa-confirm`,
    VIEWASMFAVERIFY: `/${API_VERSION}/dietitian/api/web/view-as-mfa-verify`,

    VALIDATEINVITETOKEN: `/${API_VERSION}/dietitian/api/web/validate-invite-token`,
    ACCEPTINVITE: `/${API_VERSION}/dietitian/api/web/accept-invite`,
    AGREEMENTUPLOADURL: `/${API_VERSION}/dietitian/api/web/agreement-upload-url`,
    INVITEPREVIEW: `/${API_VERSION}/dietitian/api/web/invite-preview`,

    // Internal Next.js API routes (relative — not prefixed with API_BASE_URL)
    LISTUSERSINTERNAL: "/api/admin/list-users",
    TRAINERCLIENTSINTERNAL: "/api/admin/trainer-clients"
  },

  // Gym referral commission programme (facilities, splits, Stripe, ledger).
  COMMISSION: {
    LISTTRAINERUSERS: `/${API_VERSION}/dietitian/api/web/list-admin-trainer-users-jwt`,
    INVITEFACILITYADMIN: `/${API_VERSION}/dietitian/api/web/admin-invite-facility-admin`,
    LISTFACILITIES: `/${API_VERSION}/dietitian/api/web/list-facilities`,
    UPDATEFACILITY: `/${API_VERSION}/dietitian/api/web/update-facility`,
    FACILITYEDITLOGS: `/${API_VERSION}/dietitian/api/web/facility-edit-logs`,
    FACILITYPEOPLE: `/${API_VERSION}/dietitian/api/web/super-admin-facility-people`,
    SETTRAINERSPLIT: `/${API_VERSION}/dietitian/api/web/set-trainer-commission-split`,
    REMOVEUSER: `/${API_VERSION}/dietitian/api/web/remove-user`,
    EARNINGSSUMMARY: `/${API_VERSION}/dietitian/api/web/earnings-summary`,
    CONNECTSTATUS: `/${API_VERSION}/dietitian/api/web/stripe-connect-status`,
    CONNECTONBOARDINGLINK: `/${API_VERSION}/dietitian/api/web/stripe-connect-onboarding-link`,
    CONNECTDASHBOARDLINK: `/${API_VERSION}/dietitian/api/web/stripe-connect-dashboard-link`,
    GETRATE: `/${API_VERSION}/dietitian/api/web/get-commission-rate`,
    SETRATE: `/${API_VERSION}/dietitian/api/web/set-commission-rate`,
    RUNPAYOUTS: `/${API_VERSION}/dietitian/api/web/run-payouts`,
    RUNBREATHCREDITS: `/${API_VERSION}/dietitian/api/web/run-breath-credits`,
    LISTPAYOUTS: `/${API_VERSION}/dietitian/api/web/list-payouts`,
    OVERVIEW: `/${API_VERSION}/dietitian/api/web/commission-overview`,
    CREATECHECKOUTSESSION: `/${API_VERSION}/dietitian/api/web/create-checkout-session`,
    ORDERPAGECONTEXT: `/${API_VERSION}/dietitian/api/web/order-page-context`,
    ORDERSESSIONSTATUS: `/${API_VERSION}/dietitian/api/web/order-session-status`,
    REFERREDMEMBERS: `/${API_VERSION}/dietitian/api/web/referred-members`,
    RESENDPURCHASECODE: `/${API_VERSION}/dietitian/api/web/resend-purchase-code`,
    QRGENERATE: `/${API_VERSION}/dietitian/api/web/qr-generate`,
    QRLINK: `/${API_VERSION}/dietitian/api/web/qr-link`,
    QRLIST: `/${API_VERSION}/dietitian/api/web/qr-list`,
    QRASSIGN: `/${API_VERSION}/dietitian/api/web/qr-assign`,
    QRSETUP: `/${API_VERSION}/dietitian/api/web/qr-setup`,
    QRREVOKE: `/${API_VERSION}/dietitian/api/web/qr-revoke`,
    INVITEREVOKE: `/${API_VERSION}/dietitian/api/web/invite-revoke`,
    LISTTRAINERADMINS: `/${API_VERSION}/dietitian/api/web/list-trainer-admins`,
    GETPRICING: `/${API_VERSION}/dietitian/api/web/get-pricing`,
    SETPRICING: `/${API_VERSION}/dietitian/api/web/set-pricing`,
    SETTINGSLOCKSTATUS: `/${API_VERSION}/dietitian/api/web/settings-lock-status`,
    SETTINGSLOCKREQUEST: `/${API_VERSION}/dietitian/api/web/settings-lock-request`,
    SETTINGSLOCKVERIFY: `/${API_VERSION}/dietitian/api/web/settings-lock-verify`,
    SETTINGSMFASETUP: `/${API_VERSION}/dietitian/api/web/settings-mfa-setup`,
    SETTINGSMFACONFIRM: `/${API_VERSION}/dietitian/api/web/settings-mfa-confirm`,
    SETTINGSMFAVERIFY: `/${API_VERSION}/dietitian/api/web/settings-mfa-verify`,
  },

  // Super Admin network-wide sales analytics (website vs trainer-code purchases).
  // Contract: src/services/superAdminSalesService.js.
  SALES: {
    SUPERADMINSALESANALYTICS: `/${API_VERSION}/dietitian/api/web/super-admin-sales-analytics`,
    SUPERADMINORDERS: `/${API_VERSION}/dietitian/api/web/super-admin-orders`,
    // Client › Reading Tracker: days each paid profile took or missed a reading.
    SUPERADMINREADINGTRACKER: `/${API_VERSION}/dietitian/api/web/super-admin-reading-tracker`,
    // Client › Diet plan log: who got the weekly diet plan, who did not and why.
    SUPERADMINDIETPLANLOG: `/${API_VERSION}/dietitian/api/web/super-admin-diet-plan-log`,
    // Re-attach a subscription's own referral promo code in Stripe (super_admin).
    RESTORESUBSCRIPTIONDISCOUNT: `/${API_VERSION}/dietitian/api/web/restore-subscription-discount`,
    // FedEx tracking numbers on Orders › Shipping (save / remove / refresh status).
    SHIPMENTTRACKING: `/${API_VERSION}/dietitian/api/web/shipment-tracking`,
    // Facility admin › Payments: the same payment rows, for their own facility only.
    FACILITYADMINPAYMENTS: `/${API_VERSION}/dietitian/api/web/facility-admin-payments`,
    SUPERADMINTESTCODES: `/${API_VERSION}/dietitian/api/web/super-admin-test-codes`,
    // Google Authenticator gate for the Test codes tab (own authenticator and unlock, separate from Settings).
    TESTCODESLOCKSTATUS: `/${API_VERSION}/dietitian/api/web/test-codes-lock-status`,
    TESTCODESLOCKREQUEST: `/${API_VERSION}/dietitian/api/web/test-codes-lock-request`,
    TESTCODESLOCKVERIFY: `/${API_VERSION}/dietitian/api/web/test-codes-lock-verify`,
    TESTCODESMFASETUP: `/${API_VERSION}/dietitian/api/web/test-codes-mfa-setup`,
    TESTCODESMFACONFIRM: `/${API_VERSION}/dietitian/api/web/test-codes-mfa-confirm`,
    TESTCODESMFAVERIFY: `/${API_VERSION}/dietitian/api/web/test-codes-mfa-verify`,
  },

  // Super Admin audit log (app_auth_logs): sign-ins, API access, privileged
  // actions. Contract: src/services/superAdminAuditService.js.
  AUDIT: {
    LOGS: `/${API_VERSION}/dietitian/api/web/audit-logs`,
    LOGSLIVE: `/${API_VERSION}/dietitian/api/web/audit-logs/live`,
  },

   FOOD: {
    // Internal Next.js API routes (relative — not prefixed with API_BASE_URL)
    FOODSEARCH: "/api/food/search",
    // FitChef dish bank (proxied to respyr.in/fitchef-dashboard/api/foods)
     FITCHEFSEARCH: `/${API_VERSION}/dietitian/api/web/search-foods`,
    // FitChef shopping-list pricer (internal Next.js proxy to respyr.in/fitchef-dashboard/api/shopping)
    FITCHEFSHOPPING: "/api/food/shopping",
    // Ingredient-level search (Lambda → FitChef fc_ingredients / fc_recipes):
    // pick an ingredient, then the recipes that contain it, scored for the meal.
    FITCHEFINGREDIENTS: `/${API_VERSION}/dietitian/api/web/search-ingredients`,
    FITCHEFRECIPESBYINGREDIENT: `/${API_VERSION}/dietitian/api/web/recipes-by-ingredient`,
    // "Make my meal" plate → Lambda (respyr-metabolism-web). Registers the
    // combination against the plan row and returns the generated meal image.
    CUSTOMMEAL: `/${API_VERSION}/dietitian/api/web/custom-meal`,
  },

    LOGS: {
    // Public endpoint (no auth) — client-side UI event logging
    CLIENT_EVENTS: `/${API_VERSION}/dietitian/api/web/client-logs`
  }

};
