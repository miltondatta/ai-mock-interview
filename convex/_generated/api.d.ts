/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as Interview from "../Interview.js";
import type * as InterviewModes from "../InterviewModes.js";
import type * as Jobs from "../Jobs.js";
import type * as Languages from "../Languages.js";
import type * as PracticeCoach from "../PracticeCoach.js";
import type * as ProfessionalProfile from "../ProfessionalProfile.js";
import type * as QuestionBank from "../QuestionBank.js";
import type * as ResumeMatch from "../ResumeMatch.js";
import type * as Resumes from "../Resumes.js";
import type * as StudyPlanner from "../StudyPlanner.js";
import type * as StudyRoom from "../StudyRoom.js";
import type * as StudyRoomWorkspace from "../StudyRoomWorkspace.js";
import type * as UserProfile from "../UserProfile.js";
import type * as UserSettings from "../UserSettings.js";
import type * as admin from "../admin.js";
import type * as adminOrganizations from "../adminOrganizations.js";
import type * as adminRbac from "../adminRbac.js";
import type * as adminScope from "../adminScope.js";
import type * as adminSeats from "../adminSeats.js";
import type * as adminSettings from "../adminSettings.js";
import type * as adminUserImports from "../adminUserImports.js";
import type * as auditLog from "../auditLog.js";
import type * as billing from "../billing.js";
import type * as crons from "../crons.js";
import type * as entitlementCatalog from "../entitlementCatalog.js";
import type * as extractSkills from "../extractSkills.js";
import type * as himalayasSync from "../himalayasSync.js";
import type * as http from "../http.js";
import type * as jobDiscovery from "../jobDiscovery.js";
import type * as jobMatching from "../jobMatching.js";
import type * as jobMatchingConfig from "../jobMatchingConfig.js";
import type * as jobSyncRunner from "../jobSyncRunner.js";
import type * as jobSyncShared from "../jobSyncShared.js";
import type * as jobicy from "../jobicy.js";
import type * as platformCatalog from "../platformCatalog.js";
import type * as profileMatchingShared from "../profileMatchingShared.js";
import type * as rateLimit from "../rateLimit.js";
import type * as rbacCatalog from "../rbacCatalog.js";
import type * as settingsCatalog from "../settingsCatalog.js";
import type * as subscriptionPlans from "../subscriptionPlans.js";
import type * as support from "../support.js";
import type * as systemHealth from "../systemHealth.js";
import type * as usageAnalytics from "../usageAnalytics.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  Interview: typeof Interview;
  InterviewModes: typeof InterviewModes;
  Jobs: typeof Jobs;
  Languages: typeof Languages;
  PracticeCoach: typeof PracticeCoach;
  ProfessionalProfile: typeof ProfessionalProfile;
  QuestionBank: typeof QuestionBank;
  ResumeMatch: typeof ResumeMatch;
  Resumes: typeof Resumes;
  StudyPlanner: typeof StudyPlanner;
  StudyRoom: typeof StudyRoom;
  StudyRoomWorkspace: typeof StudyRoomWorkspace;
  UserProfile: typeof UserProfile;
  UserSettings: typeof UserSettings;
  admin: typeof admin;
  adminOrganizations: typeof adminOrganizations;
  adminRbac: typeof adminRbac;
  adminScope: typeof adminScope;
  adminSeats: typeof adminSeats;
  adminSettings: typeof adminSettings;
  adminUserImports: typeof adminUserImports;
  auditLog: typeof auditLog;
  billing: typeof billing;
  crons: typeof crons;
  entitlementCatalog: typeof entitlementCatalog;
  extractSkills: typeof extractSkills;
  himalayasSync: typeof himalayasSync;
  http: typeof http;
  jobDiscovery: typeof jobDiscovery;
  jobMatching: typeof jobMatching;
  jobMatchingConfig: typeof jobMatchingConfig;
  jobSyncRunner: typeof jobSyncRunner;
  jobSyncShared: typeof jobSyncShared;
  jobicy: typeof jobicy;
  platformCatalog: typeof platformCatalog;
  profileMatchingShared: typeof profileMatchingShared;
  rateLimit: typeof rateLimit;
  rbacCatalog: typeof rbacCatalog;
  settingsCatalog: typeof settingsCatalog;
  subscriptionPlans: typeof subscriptionPlans;
  support: typeof support;
  systemHealth: typeof systemHealth;
  usageAnalytics: typeof usageAnalytics;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
