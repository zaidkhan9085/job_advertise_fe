import { getTokenFromDocumentCookie } from "./auth-token";
import type { BillingCurrency } from "./currency";
import type { ResumeTheme, ResumeSection, TemplateId } from "./resumeTemplates/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

// File URLs are now Cloudinary URLs (already absolute, e.g.
// "https://res.cloudinary.com/..."), but records created before that
// migration still have old local paths like "/uploads/jobs/xyz.png" that
// need the API_URL prefix. This handles both without a data backfill.
export function resolveImageUrl(path: string | null | undefined): string {
  if (!path) return "";
  return /^https?:\/\//.test(path) ? path : `${API_URL}${path}`;
}

export class ApiError extends Error {
  status: number;
  // Full parsed JSON error body, when present — some endpoints (e.g. the
  // employer-delete 409) attach extra structured data beyond just a message.
  body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getTokenFromDocumentCookie();
  const isFormData = options.body instanceof FormData;

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      // Skip Content-Type for FormData — the browser sets its own multipart
      // boundary, and overriding it here would break the upload.
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : await res.text();

  if (!res.ok) {
    const message =
      (isJson && body?.message) || (isJson && body?.error) || "Request failed";
    throw new ApiError(message, res.status, isJson ? body : undefined);
  }

  return body as T;
}

export interface PaginatedMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginatedMeta;
}

export interface AdminListParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  all?: boolean;
}

export type BulkDeletePayload =
  | { ids: (string | number)[] }
  | {
      selectAllMatching: true;
      filters: Record<string, unknown>;
      excludeIds: (string | number)[];
    };

function buildQuery(
  params: Record<string, string | number | boolean | string[] | undefined>,
): string {
  const usp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === "") return;
    if (Array.isArray(value)) {
      value.forEach((v) => usp.append(key, v));
    } else {
      usp.set(key, String(value));
    }
  });
  const query = usp.toString();
  return query ? `?${query}` : "";
}

// Backend uses lowercase enum values (candidate/employer/sub_admin/admin); the
// UI uses friendlier labels — map between the two at the API boundary only.
// sub_admin has no dedicated UI yet (treated as Recruiter) — it's promoted
// from an Employer account and only gains extra moderation permissions.
export type FrontendRole = "Candidate" | "Recruiter";
export type BackendRole = "candidate" | "employer" | "sub_admin" | "admin";

const FRONTEND_TO_BACKEND_ROLE: Record<FrontendRole, BackendRole> = {
  Candidate: "candidate",
  Recruiter: "employer",
};

const BACKEND_TO_FRONTEND_ROLE: Record<
  BackendRole,
  "Candidate" | "Recruiter" | "Admin"
> = {
  candidate: "Candidate",
  employer: "Recruiter",
  sub_admin: "Recruiter",
  admin: "Admin",
};

export function toBackendRole(role: FrontendRole): BackendRole {
  return FRONTEND_TO_BACKEND_ROLE[role];
}

export function toFrontendRole(role: BackendRole) {
  return BACKEND_TO_FRONTEND_ROLE[role];
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  role: FrontendRole;
  phone?: string;
}

export function registerRequest(payload: RegisterPayload) {
  return apiFetch<{ message: string; userId: number; requiresVerification: boolean }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ ...payload, role: toBackendRole(payload.role) }),
  });
}

export function loginRequest(email: string, password: string) {
  return apiFetch<{
    token: string;
    role: BackendRole;
    full_name: string | null;
  }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

// The link at /verify-email/[token] calls this itself on load.
export function verifyEmailRequest(token: string) {
  return apiFetch<{ message: string }>(`/api/auth/verify/${token}`);
}

// Recruiter-only (see backend) -- always resolves with the same generic
// message regardless of whether the account exists or needed it, so this
// can't be used to check who's registered.
export function resendVerificationRequest(email: string) {
  return apiFetch<{ message: string }>("/api/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function forgotPasswordRequest(email: string) {
  return apiFetch<{ message: string }>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPasswordRequest(token: string, password: string) {
  return apiFetch<{ message: string }>(`/api/auth/reset-password/${token}`, {
    method: "POST",
    body: JSON.stringify({ password }),
  });
}

// Logged-in user changing their own password -- distinct from
// forgot/reset above, which are for someone locked out with no session.
export function changePassword(currentPassword: string, newPassword: string) {
  return apiFetch<{ message: string }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

// Lets Company Profile / My Profile prefill their form from whatever was
// already given at registration (before a Company/CandidateProfile row
// exists), instead of asking for it again.
export function getMe() {
  return apiFetch<{ id: number; full_name: string | null; email: string }>("/api/auth/me");
}

// --- Jobs ---
export type JobPostType = "FEATURED" | "NORMAL" | "STORY";
export type JobPostStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
export type StoryTag = "Long Term" | "Short Term" | "Urgent" | "Contract";

export interface JobPost {
  id: string;
  title: string;
  // Generated once server-side at creation (backend/utils/slug.js), never
  // regenerated on a later title edit. Null only for a job created in the
  // brief window before the slug backfill ran -- jobPagePath() in
  // jobShare.ts falls back to the older id-based URL for that case.
  slug: string | null;
  company: string;
  location: string | null;
  description: string;
  image: string | null;
  tag: string | null;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  contactEmail: string | null;
  isFreeRecruitment: boolean;
  type: JobPostType;
  status: JobPostStatus;
  views: number;
  clicks: number;
  // Only present on getMyJobs() rows -- see jobController.js's getMyJobs.
  applicationsCount?: number;
  employerId: number;
  companyId: string | null;
  jobLocationId: string | null;
  jobLocationCountryId: string | null;
  jobLocationStateId: string | null;
  jobTypeId: string | null;
  jobType: { id: string; name: string } | null;
  industryId: string | null;
  industry: { id: string; name: string } | null;
  // countryName/stateName are only ever populated by getJobById (a CITY
  // row's own denormalized ancestor names) -- the listing endpoint
  // (getJobs) doesn't select them, so treat as optional everywhere else.
  jobLocation: { id: string; name: string; parentId: string | null; countryName?: string | null; stateName?: string | null } | null;
  // The company's OWN location (where the recruiter is based) -- as
  // opposed to jobLocation above (where THIS job is posted). A Mumbai-based
  // company can post a job anywhere; powers the /jobs listing's separate
  // "Company Location" filter. Null for jobs with no linked Company row.
  // `logo` is used by the Stories full-screen viewer.
  companyProfile: { id: string; logo: string | null; jobLocationId: string | null; jobLocationCountryId: string | null; jobLocationStateId: string | null } | null;
  createdAt: string;
  updatedAt: string;
  // Only present on getJobById's response -- createdAt + the job's expiry
  // window (JOB_EXPIRY_MINUTES/STORY_EXPIRY_MINUTES), for Schema.org
  // JobPosting's validThrough. Not computed client-side to avoid a second
  // copy of that constant drifting from the backend's.
  validThrough?: string;
}

// The minimal payload getJobById's 410 response carries for an expired job
// -- everything else was already cleared server-side when it expired
// (poster image, full description, contact details).
export interface ExpiredJobInfo {
  id: string;
  slug: string | null;
  title: string;
  company: string;
  location: string | null;
  companyId: string | null;
  createdAt: string;
}

export interface CreateJobPayload {
  title: string;
  description?: string;
  type?: JobPostType;
  contactPhone?: string;
  contactWhatsapp?: string;
  contactEmail?: string;
  isFreeRecruitment?: boolean;
  jobLocationId?: string;
  // string | null (not just omitted) explicitly clears it on an update --
  // e.g. reverting a Story back to General sends null so the backend's own
  // "never leave a regular job untyped/uncategorized" fallback backfills a
  // real value, rather than leaving it unset.
  jobTypeId?: string | null;
  industryId?: string | null;
  poster?: File;
  // Legacy free-text location fallback -- jobLocationId is the real value
  // for both regular jobs and Stories now, this only matters if it wasn't set.
  location?: string;
  // Stories only — a free-text tag, separate from the structured JobType
  // lookup used by regular job posts.
  tag?: string;
}

export function getJobs() {
  return apiFetch<JobPost[]>("/api/jobs");
}

export function getFeaturedJobs() {
  return apiFetch<JobPost[]>("/api/jobs?type=FEATURED");
}

export function getNormalJobs() {
  return apiFetch<JobPost[]>("/api/jobs?type=NORMAL");
}

export function getJobStories() {
  return apiFetch<JobPost[]>("/api/jobs?type=STORY");
}

export function getJobById(id: string) {
  return apiFetch<JobPost>(`/api/jobs/${id}`);
}

// Admin/sub_admin only — unlike getJobById, returns a job regardless of status
// (public getJobById only returns APPROVED jobs).
export function getJobByIdAdmin(id: string) {
  return apiFetch<JobPost>(`/api/jobs/admin/${id}`);
}

// Split into two groups, not one flat mixed list -- Featured/Premium
// postings get their own section on the job detail page instead of being
// interleaved with plain related postings.
export interface RelatedJobsResponse {
  featured: JobPost[];
  related: JobPost[];
}

export function getRelatedJobs(id: string) {
  return apiFetch<RelatedJobsResponse>(`/api/jobs/${id}/related`);
}

export function getMyJobs() {
  return apiFetch<JobPost[]>("/api/jobs/mine");
}

function buildJobBody(payload: CreateJobPayload): BodyInit {
  const { poster, ...fields } = payload;

  if (!poster) {
    return JSON.stringify(fields);
  }

  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined)
      form.append(key, value === null ? "" : typeof value === "boolean" ? String(value) : value);
  });
  form.append("poster", poster);
  return form;
}

export function createJob(payload: CreateJobPayload) {
  return apiFetch<{ message: string; job: JobPost }>("/api/jobs", {
    method: "POST",
    body: buildJobBody(payload),
  });
}

export function deleteJob(id: string) {
  return apiFetch<{ message: string }>(`/api/jobs/${id}`, { method: "DELETE" });
}

export type UpdateJobPayload = Partial<CreateJobPayload>;

export function updateJob(id: string, payload: UpdateJobPayload) {
  return apiFetch<{ message: string; job: JobPost }>(`/api/jobs/${id}`, {
    method: "PUT",
    body: buildJobBody(payload as CreateJobPayload),
  });
}

// Clones a General or Featured post into a brand new Story -- the original
// is never touched, it stays exactly where it was. Admin/sub_admin only.
export function promoteJobToStory(id: string) {
  return apiFetch<{ message: string; story: JobPost }>(`/api/jobs/${id}/promote-to-story`, {
    method: "POST",
  });
}

// Deletes the live Story clone promoteJobToStory created from this job (the
// source job's own id, not the clone's) -- the undo for promoting, and the
// only way to actually remove the promoted duplicate rather than leave an
// orphaned General row behind. Admin/sub_admin only.
export function revertPromotedStory(id: string) {
  return apiFetch<{ message: string }>(`/api/jobs/${id}/revert-promoted-story`, {
    method: "POST",
  });
}

// Structured data extracted from an uploaded job poster/flyer image —
// returned for the Post Job form to review/pre-fill, never auto-saved by
// the backend (no Job row is created by this call). A single poster often
// advertises multiple openings, hence the "jobs" array.
export interface ParsedJobEntry {
  // The role name as printed on the poster (one entry per advertised role).
  category: string | null;
  // Only set by the plain (no-AI) read, which files the poster's headline here
  // when it can't find role names; the AI read leaves it null.
  title: string | null;
  vacancies: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  // The salary exactly as printed ("1,800 - 2,300 AED", "Negotiable") --
  // what the form shows; the numeric fields above are parsed from it.
  salary_raw: string | null;
}

export interface ParsedJobPoster {
  // Short headline about the ROLE / type of work, never the agency's name.
  title: string | null;
  company_name: string | null;
  // The work country, or "City, Country" -- matched against the location tree.
  location: string | null;
  // Best-fitting industry from the live Industry list, or null when nothing
  // stood out (the form then keeps its "Other Industries" default).
  industry: { id: string; name: string } | null;
  // "short" when the poster mentions a shutdown / turnaround / short-term or
  // similarly time-boxed job, otherwise "long" (the form's default).
  job_type: "short" | "long";
  // Up to two short lines saying who is hiring, for what and where (then the
  // main terms) -- shown at the top of the description.
  overview: string[];
  interview_date: string | null;
  interview_time: string | null;
  interview_venue: string | null;
  jobs: ParsedJobEntry[];
  benefits: string[];
  // Job duties/responsibilities and required-documents/eligibility bullets,
  // merged into one list.
  requirements: string[];
  contact_person: string | null;
  phone_numbers: string[];
  email: string | null;
  address: string | null;
  website: string | null;
  social_links: string[];
  // true when the AI step was unavailable and this is the plainer rule-based
  // read of the poster's text; raw_text then carries that text so nothing
  // the recruiter could still use is lost.
  degraded: boolean;
  raw_text: string | null;
}

export interface PosterScanMeta {
  source: "ai" | "basic";
  model: string | null;
  totalMs: number;
  cached?: boolean;
  // The recruiter's daily AI-scan allowance after this scan; null for staff.
  quota: { limit: number; used: number; remaining: number } | null;
}

// `rescan` skips the server's short-lived "same image" cache, so pressing
// Re-scan actually runs the AI again instead of replaying the last answer.
export function parseJobPoster(poster: File, options: { rescan?: boolean } = {}) {
  const form = new FormData();
  form.append("poster", poster);
  return apiFetch<{ message: string; parsed: ParsedJobPoster; meta: PosterScanMeta }>(
    `/api/jobs/parse-poster${options.rescan ? "?rescan=1" : ""}`,
    { method: "POST", body: form },
  );
}

// --- Admin: AI scan monitor ---
// One bar per day: scans the AI read, scans that fell back to the basic
// reader, and scans that failed outright.
export interface AiScanDay {
  date: string; // YYYY-MM-DD
  ai: number;
  basic: number;
  failed: number;
}

export interface AiScanSummary {
  totalScans: number;
  scansToday: number;
  failedToday: number;
  employersUsingAi: number;
  totalEmployers: number;
  pausedEmployers: number;
  defaultLimit: number;
  days: number;
  series: AiScanDay[];
}

export type AiScanFilter = "all" | "used_today" | "limit_reached" | "never_used" | "paused";

export interface AiScanEmployerRow {
  employerId: number;
  name: string;
  email: string;
  companyName: string | null;
  // Admin/sub_admin who scanned: listed for completeness, no limit applies.
  isStaff: boolean;
  allTime: number;
  today: number;
  failed: number;
  lastScanAt: string | null;
  customLimit: number | null;
  effectiveLimit: number | null;
  blocked: boolean;
}

export interface AiScanEmployersResponse extends Paginated<AiScanEmployerRow> {
  counts: Record<AiScanFilter, number>;
  defaultLimit: number;
}

export function getAiScanSummary(days: number) {
  return apiFetch<AiScanSummary>(`/api/admin/ai-scans/summary${buildQuery({ days })}`);
}

export function getAiScanEmployers(params: {
  search?: string;
  filter?: AiScanFilter;
  sortBy?: "allTime" | "today" | "lastScan" | "name";
  sortOrder?: "asc" | "desc";
  page?: number;
  limit?: number;
}) {
  return apiFetch<AiScanEmployersResponse>(`/api/admin/ai-scans/employers${buildQuery(params)}`);
}

// `limit: null` puts the employer back on the global default.
export function updateEmployerScanControls(employerId: number, changes: { limit?: number | null; blocked?: boolean }) {
  return apiFetch<{ employerId: number; customLimit: number | null; effectiveLimit: number; blocked: boolean }>(
    `/api/admin/ai-scans/employers/${employerId}`,
    { method: "PATCH", body: JSON.stringify(changes) },
  );
}

export function updateAiScanDefaultLimit(defaultLimit: number) {
  return apiFetch<{ defaultLimit: number }>("/api/admin/ai-scans/settings", {
    method: "PUT",
    body: JSON.stringify({ defaultLimit }),
  });
}

// --- Admin: job moderation ---
export function getPendingJobs() {
  return apiFetch<
    (JobPost & {
      employer: { id: number; full_name: string | null; email: string };
    })[]
  >("/api/jobs/pending");
}

export type AdminJob = JobPost & {
  employer: { id: number; full_name: string | null; email: string };
  // The id of this job's currently-live promoted Story clone, if any --
  // null for a job that's never been promoted (or whose Story has since
  // expired/been reverted). Only ever set on a General/Featured row; a
  // promoted clone itself never appears in this list (see
  // buildJobAdminWhere's promotedFromId filter on the backend).
  promotedStoryId: string | null;
};

export function getAllJobsAdmin(
  filters?: AdminListParams & { status?: JobPostStatus; type?: JobPostType },
) {
  const query = buildQuery({
    status: filters?.status,
    type: filters?.type,
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<AdminJob>>(`/api/jobs/admin/all${query}`);
}

export function bulkDeleteJobs(payload: BulkDeletePayload) {
  return apiFetch<{ deleted: string[]; count: number }>(
    "/api/jobs/admin/bulk-delete",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateJobStatus(id: string, status: "APPROVED" | "REJECTED") {
  return apiFetch<{ message: string; job: JobPost }>(`/api/jobs/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export interface AdminStats {
  totalJobs: number;
  pendingJobs: number;
  approvedJobs: number;
  totalCandidates: number;
  totalEmployers: number;
  totalApplications: number;
}

export function getAdminStats() {
  return apiFetch<AdminStats>("/api/admin/stats");
}

// --- Admin: candidate profile moderation ---
export type ProfileStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface CandidateProfileAdmin {
  id: number;
  userId: number;
  name: string;
  position: string;
  nationality: string | null;
  industry: string | null;
  whatsapp: string;
  email: string;
  currentLocation: string | null;
  resumeUrl: string | null;
  status: ProfileStatus;
  createdAt: string;
  user: { id: number; full_name: string | null; email: string };
}

export function getAllCandidateProfilesAdmin(filters?: {
  status?: ProfileStatus;
}) {
  const params = new URLSearchParams();
  if (filters?.status) params.set("status", filters.status);
  const query = params.toString();
  return apiFetch<CandidateProfileAdmin[]>(
    `/api/candidate/admin/profiles${query ? `?${query}` : ""}`,
  );
}

export function approveCandidateProfile(id: number) {
  return apiFetch<CandidateProfileAdmin>(
    `/api/candidate/admin/profile/approve/${id}`,
    { method: "PUT" },
  );
}

export function rejectCandidateProfile(id: number) {
  return apiFetch<CandidateProfileAdmin>(
    `/api/candidate/admin/profile/reject/${id}`,
    { method: "PUT" },
  );
}

// --- Admin: candidate accounts ---
// Registration only collects name/email/phone (no separate profile-completion
// form exists yet — see CandidateProfileAdmin above), so admin candidate
// management works directly off the account, not the mostly-empty profile.
export interface CandidateUserAdmin {
  id: number;
  full_name: string | null;
  email: string;
  phone: string | null;
  location: string | null;
  jobLocationId: string | null;
  jobLocation: JobLocationRef | null;
  is_verified: boolean;
  isBlocked: boolean;
  created_at: string;
}

export function updateCandidateUser(
  id: number,
  payload: {
    full_name?: string;
    email?: string;
    phone?: string;
    location?: string;
    jobLocationId?: string;
  },
) {
  return apiFetch<CandidateUserAdmin>(`/api/candidate/admin/users/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteCandidateUser(id: number) {
  return apiFetch<{ message: string }>(`/api/candidate/admin/users/${id}`, {
    method: "DELETE",
  });
}

export function bulkDeleteCandidateUsers(payload: BulkDeletePayload) {
  return apiFetch<{
    deleted: number[];
    failed: { id: number; reason: string }[];
  }>("/api/candidate/admin/users/bulk-delete", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function setCandidateBlocked(id: number, isBlocked: boolean) {
  return apiFetch<{ message: string; user: CandidateUserAdmin }>(
    `/api/candidate/admin/users/${id}/block`,
    {
      method: "PATCH",
      body: JSON.stringify({ isBlocked }),
    },
  );
}

export function resetCandidatePassword(id: number, password: string) {
  return apiFetch<{ message: string }>(
    `/api/candidate/admin/users/${id}/password`,
    {
      method: "PUT",
      body: JSON.stringify({ password }),
    },
  );
}

// --- Admin: employer/company moderation ---
export interface CompanyAdminOwner {
  id: number;
  full_name: string | null;
  email: string;
  phone: string | null;
  isBlocked: boolean;
}

// The company half of an employer row -- null when that employer never
// finished their company profile (see EmployerAdminListItem below). Every
// field here only ever exists once a real Company row does, so there's
// nothing meaningful to show for location/jobs/followers/Top Hiring/
// auto-approve without one.
export interface EmployerAdminCompany {
  id: string;
  name: string;
  slug: string | null;
  logo: string | null;
  jobLocation: JobLocationRef | null;
  autoApprove: boolean;
  isFeaturedTopHiring: boolean;
  jobCount: number;
  // Blended total (real follows + admin's bonusFollowers) -- the same
  // number the public and admin-detail views show, not a raw follow count.
  followerCount: number;
  pendingReportCount: number;
}

// Driven by the employer's User account, not their Company -- an employer
// who registered but never finished a company profile still gets a row
// here (company: null) instead of being invisible, per client request to
// keep complete and incomplete employers in the one list rather than a
// separate section.
export interface EmployerAdminListItem {
  userId: number;
  fullName: string | null;
  email: string;
  phone: string | null;
  isBlocked: boolean;
  isVerified: boolean;
  registeredAt: string;
  company: EmployerAdminCompany | null;
}

export interface CompanyAdminDetail extends Omit<CompanyDetail, "jobs" | "jobCount"> {
  owner: CompanyAdminOwner;
  // Raw admin-editable component of followerCount -- see companyController.js's
  // setCompanyBonusFollowers. Admin-only; not present on the public CompanyDetail.
  bonusFollowers: number;
  // Sticks once an admin grants it (grantCompanyAutoApprove below) -- new
  // posts skip manual review. revokeCompanyAutoApprove is the way back off;
  // each direction also bulk-updates this employer's current jobs to match
  // (grant approves their Pending jobs now, revoke un-approves their
  // Approved ones), not just future posts.
  autoApprove: boolean;
  // Every job this employer has ever posted, any status -- unlike the
  // public CompanyDetail.jobs, which is only currently-open ones.
  jobs: {
    id: string;
    title: string;
    status: JobPostStatus;
    createdAt: string;
    applicationsCount: number;
  }[];
  reports: {
    id: string;
    reason: string;
    status: ReportStatus;
    createdAt: string;
    reporter: { id: number; full_name: string | null; email: string };
  }[];
}

export function getAllCompaniesAdmin(filters?: AdminListParams) {
  const query = buildQuery({
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<EmployerAdminListItem>>(
    `/api/admin/companies${query}`,
  );
}

export function getCompanyAdminDetail(id: string) {
  return apiFetch<CompanyAdminDetail>(`/api/admin/companies/${id}`);
}

// Throws ApiError with status 409 and body { jobCount, requiresConfirmation }
// if the company has jobs and confirm wasn't passed — callers should catch
// that specific case and re-call with confirm=true after the admin confirms.
export function deleteCompanyAdmin(id: string, confirm?: boolean) {
  return apiFetch<{ message: string }>(
    `/api/admin/companies/${id}${confirm ? "?confirm=true" : ""}`,
    {
      method: "DELETE",
    },
  );
}

// For an incomplete signup (a User with role employer but no Company row
// yet) -- deleteCompanyAdmin above is keyed off a company id, which doesn't
// exist for one of these.
export function deleteEmployerUserAdmin(userId: number) {
  return apiFetch<{ message: string }>(`/api/admin/companies/employer-users/${userId}`, {
    method: "DELETE",
  });
}

export function bulkDeleteCompanies(payload: BulkDeletePayload) {
  return apiFetch<{
    deleted: string[];
    failed: { id: string; reason: string }[];
  }>("/api/admin/companies/bulk-delete", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Keyed by userId -- the admin Employers list's bulk-select now operates
// over the merged employer list (complete or not), not just companies.
export function bulkDeleteEmployerUsers(payload: BulkDeletePayload) {
  return apiFetch<{
    deleted: number[];
    failed: { id: number; reason: string }[];
  }>("/api/admin/companies/employer-users/bulk-delete", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Admin: reports queue ---
export type ReportStatus = "PENDING" | "VIEWED" | "DISMISSED";

export interface AdminReport {
  id: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
  reporter: { id: number; full_name: string | null; email: string };
  job: {
    id: string;
    title: string;
    company: string;
    status: JobPostStatus;
  } | null;
  company: { id: string; name: string } | null;
}

export type ReportTargetType = "JOB" | "COMPANY";

export function getReports(
  filters?: AdminListParams & {
    status?: ReportStatus;
    targetType?: ReportTargetType;
  },
) {
  const query = buildQuery({
    status: filters?.status,
    targetType: filters?.targetType,
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<AdminReport>>(`/api/reports${query}`);
}

export function updateReportStatus(id: string, status: ReportStatus) {
  return apiFetch<{ message: string; report: AdminReport }>(
    `/api/reports/${id}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

// --- Support inbox (replaces the old support@ email flow) ---
export type SupportMessageStatus = "NEW" | "IN_PROGRESS" | "RESOLVED";

export interface AdminSupportMessage {
  id: string;
  subject: string;
  message: string;
  status: SupportMessageStatus;
  createdAt: string;
  sender: { id: number; full_name: string | null; email: string; role: BackendRole };
}

export function createSupportMessage(subject: string, message: string) {
  return apiFetch<{ message: string }>("/api/support", {
    method: "POST",
    body: JSON.stringify({ subject, message }),
  });
}

export function getSupportMessages(filters?: AdminListParams & { status?: SupportMessageStatus }) {
  const query = buildQuery({
    status: filters?.status,
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<AdminSupportMessage>>(`/api/support${query}`);
}

export function getSupportUnreadCount() {
  return apiFetch<{ count: number }>("/api/support/unread-count");
}

export function updateSupportMessageStatus(id: string, status: SupportMessageStatus) {
  return apiFetch<{ message: string; supportMessage: AdminSupportMessage }>(
    `/api/support/${id}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

// Resolves every message that isn't already RESOLVED, system-wide -- not
// scoped to whatever search/filter is currently applied in the admin UI.
export function resolveAllSupportMessages() {
  return apiFetch<{ message: string; count: number }>("/api/support/resolve-all", {
    method: "POST",
  });
}

// --- Resume Builder ---
export interface ResumeRecord {
  id: string;
  theme: ResumeTheme;
  sections: ResumeSection[];
  // Null for any resume saved before templates existed -- callers fall
  // back to "modern" (TemplateRenderer's own default).
  template: TemplateId | null;
  fullName: string | null;
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  updatedAt: string;
}

export function getMyResume() {
  return apiFetch<ResumeRecord | null>("/api/resume/mine");
}

export function upsertMyResume(payload: { theme: ResumeTheme; sections: ResumeSection[]; template: TemplateId }) {
  return apiFetch<{ message: string; resume: ResumeRecord }>(
    "/api/resume/mine",
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

// Rewrites one short piece of resume text (a professional summary, or one
// experience/project/education entry's description) -- review-only, like
// /api/resume/parse: the caller shows the result for the candidate to
// accept or discard rather than overwriting the field automatically.
export function polishResumeText(payload: { text: string; kind: "summary" | "bullet" }) {
  return apiFetch<{ polished: string }>("/api/resume/polish", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface ResumeMatchScore {
  score: number;
  matchedKeywords: string[];
  missingKeywords: string[];
}

export function matchResumeToJob(payload: { sections: ResumeSection[]; jobDescription: string }) {
  return apiFetch<ResumeMatchScore>("/api/resume/match-score", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Applications ---
// Everything the apply-dialog collects -- all optional, so a bare
// applyToJob(jobId) with no payload still works exactly like before
// (backend auto-picks the candidate's latest resume either way). Also used
// (with `email`, which self-apply never sends) for applyToJobProxy below.
export interface ApplyPayload {
  resumeId?: string;
  name?: string;
  phone?: string;
  email?: string;
  position?: string;
  jobLocationId?: string;
  industry?: string;
  course?: string;
  specialization?: string;
  experienceYears?: number;
  isFresher?: boolean;
}

export interface ApplyResult {
  success: boolean;
  message: string;
  data: { id: string; status: string };
  // Only present on a real (non-duplicate) self-apply -- used to build the
  // wa.me redirect to the recruiter. Null if the job has no WhatsApp number
  // on file.
  contactWhatsapp?: string | null;
  resumeLink?: string;
}

export function applyToJob(jobId: string, payload: ApplyPayload = {}) {
  return apiFetch<ApplyResult>(`/api/applications/apply/${jobId}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Employer/admin logging a candidate's application on their behalf (walk-in,
// phone referral) -- same payload shape, `phone` is required by the backend
// since that's what it matches an existing candidate account by.
export function applyToJobProxy(jobId: string, payload: ApplyPayload) {
  return apiFetch<{ success: boolean; message: string; data: { id: string } }>(
    `/api/applications/apply-proxy/${jobId}`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function getMyApplications() {
  return apiFetch<{ success: boolean; count: number; data: unknown[] }>(
    "/api/applications/my",
  );
}

// Contact Leads -- every applicant against the caller's own jobs (every job,
// for admin/sub_admin), optionally scoped to one job for the per-job
// Applicants page. Deliberately not credit-gated (see atsController.js's
// two-tier unlock for the DIFFERENT, credit-gated "browse the whole
// candidate database" feature) -- these are people who reached out about
// the employer's own postings.
export interface JobLead {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  employerName: string;
  source: "CANDIDATE" | "EMPLOYER" | "ADMIN";
  createdAt: string;
  name: string;
  phone: string;
  location: string | null;
  position: string;
  industry: string;
  qualification: string;
  experienceYears: number | null;
  isFresher: boolean;
  isPro: boolean;
  resumeLink: string;
}

export function getJobLeads(jobId?: string) {
  const query = buildQuery({ jobId });
  return apiFetch<{ success: boolean; count: number; data: JobLead[] }>(
    `/api/applications/leads${query}`,
  );
}

// Fire-and-forget Call/WhatsApp click tracking on a job listing -- feeds
// Contact Leads alongside real applications. Never blocks or fails loudly:
// the actual tel:/wa.me navigation should proceed either way.
export function recordJobInteraction(jobId: string, type: "CALL" | "WHATSAPP") {
  apiFetch(`/api/jobs/${jobId}/interaction`, {
    method: "POST",
    body: JSON.stringify({ type }),
  }).catch(() => {});
}

// --- Company / Region ---
export interface Region {
  id: string;
  name: string;
}

// Shape of a JobLocation row as returned by a Prisma `include` (e.g. on
// Company/CandidateProfile) — distinct from JobLocationSearchResult, which
// is the shape the /job-locations/search endpoint returns.
export interface JobLocationRef {
  id: string;
  name: string;
  countryName: string | null;
  stateName: string | null;
}

// Matches CompanySize/CompanyType in the backend's prisma/schema.prisma --
// keep both lists in sync with it.
export type CompanySize = "SIZE_1_10" | "SIZE_11_50" | "SIZE_51_200" | "SIZE_201_500" | "SIZE_500_PLUS";
export const COMPANY_SIZE_OPTIONS: { value: CompanySize; label: string }[] = [
  { value: "SIZE_1_10", label: "1-10 employees" },
  { value: "SIZE_11_50", label: "11-50 employees" },
  { value: "SIZE_51_200", label: "51-200 employees" },
  { value: "SIZE_201_500", label: "201-500 employees" },
  { value: "SIZE_500_PLUS", label: "500+ employees" },
];

export type CompanyType = "DIRECT_EMPLOYER" | "RECRUITMENT_AGENCY" | "STAFFING_COMPANY";
export const COMPANY_TYPE_OPTIONS: { value: CompanyType; label: string }[] = [
  { value: "DIRECT_EMPLOYER", label: "Direct Employer" },
  { value: "RECRUITMENT_AGENCY", label: "Recruitment Agency" },
  { value: "STAFFING_COMPANY", label: "Staffing Company" },
];

export interface Company {
  id: string;
  name: string;
  // Same convention as JobPost.slug -- generated once, stays fixed across
  // a later rename.
  slug: string | null;
  description: string | null;
  logo: string | null;
  website: string | null;
  tagline: string | null;
  industryId: string | null;
  industry: { id: string; name: string } | null;
  companySize: CompanySize | null;
  companyType: CompanyType | null;
  foundedYear: number | null;
  // Full street address -- distinct from jobLocationId below, which is
  // only the city/state/country picker used for search/filtering.
  address: string | null;
  // The company's own general contact details, shown on the public page --
  // distinct from a specific job's own contactPhone/contactWhatsapp/
  // contactEmail, which can differ per posting.
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  linkedinUrl: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  regionId: string | null;
  region: Region | null;
  jobLocationId: string | null;
  jobLocation: JobLocationRef | null;
  jobLocationCountryId: string | null;
  jobLocationStateId: string | null;
  isFeaturedTopHiring: boolean;
  createdAt: string;
}

export interface CompanyDetail extends Company {
  followerCount: number;
  averageRating: number;
  ratingCount: number;
  isFollowing: boolean;
  isBlocked: boolean;
  // True when the logged-in caller owns this company -- lets the public
  // page hide follow/rate/block for an employer looking at their own page.
  isOwner: boolean;
  // The caller's own existing rating/review for this company, if any --
  // lets the star-rating + review UI pre-fill instead of starting blank.
  myRating: number | null;
  myReview: string | null;
  // A recent-first page of this company's currently open jobs (capped
  // server-side), plus the true total so "View all N jobs" can link to the
  // full /jobs listing pre-filtered once there are more than fit here.
  jobs: JobPost[];
  jobCount: number;
}

export function getRegions() {
  return apiFetch<Region[]>("/api/regions");
}

export interface MyCompany extends Company {
  followerCount: number;
  averageRating: number;
  ratingCount: number;
}

export function getMyCompany() {
  return apiFetch<MyCompany | null>("/api/companies/me");
}

export function getCompanyById(id: string) {
  return apiFetch<CompanyDetail>(`/api/companies/${id}`);
}

export interface CompanyReview {
  id: string;
  rating: number;
  review: string;
  createdAt: string;
  // Masked server-side ("Rahul K.") -- never the reviewer's full name/email.
  reviewerName: string;
}

export function getCompanyRatings(id: string, params?: { page?: number; limit?: number }) {
  const query = buildQuery({ page: params?.page, limit: params?.limit });
  return apiFetch<Paginated<CompanyReview>>(`/api/companies/${id}/ratings${query}`);
}

export interface UpdateCompanyPayload {
  name: string;
  description?: string;
  jobLocationId: string;
  address?: string;
  website?: string;
  tagline?: string;
  industryId?: string;
  companySize?: CompanySize | "";
  companyType?: CompanyType | "";
  foundedYear?: number | "";
  phone?: string;
  whatsapp?: string;
  email?: string;
  linkedinUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  logo?: File;
}

export function updateMyCompany(payload: UpdateCompanyPayload) {
  const { logo, ...rest } = payload;

  if (logo) {
    const formData = new FormData();
    Object.entries(rest).forEach(([key, value]) => {
      if (value !== undefined && value !== null) formData.append(key, String(value));
    });
    formData.append("logo", logo);
    return apiFetch<{ message: string; company: Company }>("/api/companies/me", {
      method: "PUT",
      body: formData,
    });
  }

  return apiFetch<{ message: string; company: Company }>("/api/companies/me", {
    method: "PUT",
    body: JSON.stringify(rest),
  });
}

// --- Candidate: My Profile ---
// Structured screening data (nationality, passport, Gulf/India experience,
// preferred location) — distinct from Resume, which is the formatted CV
// document. See MyCandidateProfilePayload below for the editable fields.
// A repeatable entry within Experience / Education / Projects — same shape
// convention already proven by Resume builder's LIST section type.
export interface ProfileEntry {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  content: string;
  // Only Education entries populate these (see courseSpecializations.ts) --
  // shared here rather than a parallel type so ProfileEntryList/Experience/
  // Projects keep working unchanged, they just never set them.
  course?: string;
  specialization?: string;
}

export interface MyCandidateProfile {
  id: number;
  userId: number;
  name: string;
  position: string;
  passportNo: string | null;
  dateOfBirth: string | null;
  nationality: string | null;
  gender: string | null;
  experienceYears: number | null;
  isFresher: boolean;
  industry: string | null;
  whatsapp: string;
  email: string;
  currentLocation: string | null;
  preferredLocationId: string | null;
  preferredLocation: JobLocationRef | null;
  summary: string | null;
  skills: string[] | null;
  experience: ProfileEntry[] | null;
  education: ProfileEntry[] | null;
  certifications: string[] | null;
  projects: ProfileEntry[] | null;
  resumeUrl: string | null;
  profileImage: string | null;
  regionId: string | null;
  region: Region | null;
  jobLocationId: string | null;
  jobLocation: JobLocationRef | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  // null or in the past = not a Candidate Pro member. See /dashboard/candidate-pro.
  proExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MyCandidateProfilePayload {
  name: string;
  position: string;
  whatsapp: string;
  email: string;
  jobLocationId: string;
  passportNo?: string;
  dateOfBirth?: string;
  nationality?: string;
  gender?: string;
  experienceYears?: number;
  isFresher?: boolean;
  industry?: string;
  preferredLocationId?: string;
  summary?: string;
  skills?: string[];
  experience?: ProfileEntry[];
  education?: ProfileEntry[];
  certifications?: string[];
  projects?: ProfileEntry[];
  profileImage?: File;
}

function buildCandidateProfileFormData(
  payload: MyCandidateProfilePayload,
): FormData {
  const formData = new FormData();
  const { profileImage, ...fields } = payload;
  Object.entries(fields).forEach(([key, value]) => {
    if (value === undefined) return;
    // Array fields (skills/experience/education/certifications/projects)
    // travel as JSON strings — this is multipart/form-data (profileImage
    // rides along), which can't carry real arrays/objects.
    formData.append(
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    );
  });
  if (profileImage) formData.append("profileImage", profileImage);
  return formData;
}

export function getMyCandidateProfile() {
  return apiFetch<MyCandidateProfile | null>("/api/candidate/my-profile");
}

export function createCandidateProfile(payload: MyCandidateProfilePayload) {
  return apiFetch<{ message: string; profile: MyCandidateProfile }>(
    "/api/candidate/profile",
    {
      method: "POST",
      body: buildCandidateProfileFormData(payload),
    },
  );
}

// Uploads (or replaces) the candidate's resume file — a separate, focused
// endpoint from create/updateCandidateProfile above so it can run the
// moment a file is picked, independent of the rest of the form (also sets
// up the later "upload -> parse -> pre-fill" flow, which needs the upload
// step decoupled from Save). If the candidate has no profile row yet, the
// backend auto-creates a minimal one seeded from their registration data.
export function uploadCandidateResume(file: File) {
  const formData = new FormData();
  formData.append("resume", file);
  return apiFetch<{
    message: string;
    resumeUrl: string;
    profile: MyCandidateProfile;
  }>("/api/candidate/profile/resume", {
    method: "POST",
    body: formData,
  });
}

// Structured data extracted from the candidate's already-uploaded resume
// file (see uploadCandidateResume above) — returned for the frontend to
// review/pre-fill into the profile form, never auto-saved by the backend.
// currentLocation is intentionally NOT part of the profile's own location
// picker shape (CityAutocomplete's LocationValue) — it's raw text as
// written on the resume, not a validated worldwide-location match, so the
// caller doesn't attempt to auto-select a location from it.
export interface ParsedResumeData {
  name: string;
  position: string;
  email: string;
  whatsapp: string;
  currentLocation: string;
  industry: string;
  // null when Gemini couldn't form a confident estimate -- never a guess,
  // see geminiParseResume.js's prompt. isFresher forces this to 0 already
  // (backend-side), so the two never arrive contradictory.
  totalExperienceYears: number | null;
  isFresher: boolean;
  summary: string;
  skills: string[];
  certifications: string[];
  // No `id` — these are freshly extracted, not yet real ProfileEntry rows;
  // the frontend assigns one when applying them into the form, same as
  // ProfileEntryList's own "add entry" already does.
  experience: Omit<ProfileEntry, "id">[];
  education: Omit<ProfileEntry, "id">[];
  projects: Omit<ProfileEntry, "id">[];
}

export function parseCandidateResume() {
  return apiFetch<{ message: string; parsed: ParsedResumeData }>(
    "/api/resume/parse",
    {
      method: "POST",
    },
  );
}

export function updateCandidateProfile(payload: MyCandidateProfilePayload) {
  return apiFetch<{ message: string }>("/api/candidate/profile", {
    method: "PUT",
    body: buildCandidateProfileFormData(payload),
  });
}

// --- Candidate Pro ---
// A candidate rates the app on the Play/App Store, uploads a screenshot as
// proof, an admin reviews it, and approval grants 365 days of Pro status
// (CandidateProfile.proExpiresAt). See /dashboard/candidate-pro.
export type CandidateProStatus = "not_submitted" | "pending" | "active" | "expired" | "rejected" | "revoked";

export interface MyCandidateProStatus {
  status: CandidateProStatus;
  proExpiresAt: string | null;
  submittedAt: string | null;
  // Only populated when status === "rejected" -- the admin's reason.
  note: string | null;
  // Ready-to-use URL (JWT already embedded as a query param, same pattern
  // as MyCandidateProfile.resumeUrl) -- null until a screenshot's ever been
  // submitted. Put straight into an <img src>.
  screenshotUrl: string | null;
}

export function getMyCandidateProStatus() {
  return apiFetch<MyCandidateProStatus>("/api/candidate/pro/status");
}

export function submitCandidateProClaim(screenshot: File) {
  const form = new FormData();
  form.append("proProof", screenshot);
  return apiFetch<{ message: string; status: string }>("/api/candidate/pro/submit", {
    method: "POST",
    body: form,
  });
}

export interface CandidateProListRow {
  id: number;
  fullName: string | null;
  email: string;
  phone: string | null;
  joinedAt: string;
  screenshotUploaded: boolean;
  reviewStatus: "PENDING" | "APPROVED" | "REJECTED" | null;
  submittedAt: string | null;
  proExpiresAt: string | null;
  computedStatus: CandidateProStatus;
}

export function getCandidateProReviews(params: { search?: string; status?: string; page?: number; limit?: number } = {}) {
  const query = buildQuery(params);
  return apiFetch<{ data: CandidateProListRow[]; meta: PaginatedMeta }>(`/api/admin/candidate-pro${query}`);
}

export interface CandidateProStats {
  totalCandidates: number;
  totalSubmitted: number;
  pending: number;
  active: number;
  expired: number;
  revoked: number;
}

export function getCandidateProStats() {
  return apiFetch<CandidateProStats>("/api/admin/candidate-pro/stats");
}

export interface CandidateProDetail {
  id: number;
  fullName: string | null;
  email: string;
  phone: string | null;
  joinedAt: string;
  review: {
    id: string;
    screenshotUrl: string;
    status: "PENDING" | "APPROVED" | "REJECTED";
    submittedAt: string;
    decidedAt: string | null;
    decidedByAdminId: number | null;
    note: string | null;
    revokedAt: string | null;
  } | null;
  proExpiresAt: string | null;
  computedStatus: CandidateProStatus;
}

export function getCandidateProDetail(userId: number) {
  return apiFetch<CandidateProDetail>(`/api/admin/candidate-pro/${userId}`);
}

export function approveCandidatePro(userId: number) {
  return apiFetch<{ message: string; proExpiresAt: string }>(`/api/admin/candidate-pro/${userId}/approve`, {
    method: "POST",
  });
}

export function rejectCandidatePro(userId: number, note: string) {
  return apiFetch<{ message: string }>(`/api/admin/candidate-pro/${userId}/reject`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note }),
  });
}

export function revokeCandidatePro(userId: number) {
  return apiFetch<{ message: string }>(`/api/admin/candidate-pro/${userId}/revoke`, {
    method: "POST",
  });
}

// --- Employer: credits ---
export interface CreditsSummary {
  creditsTotal: number;
  creditsUsed: number;
  creditsRemaining: number;
}

export function getMyCredits() {
  return apiFetch<CreditsSummary>("/api/employer/credits");
}

export function grantCreditsToCompany(
  companyId: string,
  amount: number,
  note?: string,
) {
  return apiFetch<{ message: string }>(
    `/api/admin/companies/${companyId}/credits`,
    {
      method: "POST",
      body: JSON.stringify({ amount, note }),
    },
  );
}

// Same as grantCreditsToCompany above, but for an employer row with no
// Company yet (company id doesn't exist for one of these).
export function grantCreditsToEmployerUser(
  userId: number,
  amount: number,
  note?: string,
) {
  return apiFetch<{ message: string }>(
    `/api/admin/companies/employer-users/${userId}/credits`,
    {
      method: "POST",
      body: JSON.stringify({ amount, note }),
    },
  );
}

export function revokeCompanyAutoApprove(companyId: string) {
  return apiFetch<{ message: string; jobsSetPending: number }>(
    `/api/admin/companies/${companyId}/revoke-auto-approve`,
    { method: "PATCH" },
  );
}

export function grantCompanyAutoApprove(companyId: string) {
  return apiFetch<{ message: string; jobsApproved: number }>(
    `/api/admin/companies/${companyId}/grant-auto-approve`,
    { method: "PATCH" },
  );
}

export function setCompanyBonusFollowers(companyId: string, bonusFollowers: number) {
  return apiFetch<{ message: string; bonusFollowers: number }>(
    `/api/admin/companies/${companyId}/bonus-followers`,
    {
      method: "PATCH",
      body: JSON.stringify({ bonusFollowers }),
    },
  );
}

// Sets whether a company appears in the homepage's "Top Companies Hiring"
// section.
export function setCompanyFeatured(companyId: string, featured: boolean) {
  return apiFetch<{ message: string; isFeaturedTopHiring: boolean }>(
    `/api/admin/companies/${companyId}/featured`,
    {
      method: "PATCH",
      body: JSON.stringify({ featured }),
    },
  );
}

// --- Homepage: Top Companies Hiring ---
export interface FeaturedCompany {
  id: string;
  name: string;
  logo: string | null;
  jobCount: number;
}

export function getFeaturedCompanies() {
  return apiFetch<FeaturedCompany[]>("/api/companies/featured");
}

// --- ATS: candidate search ---
// Contact info (whatsapp/email) is null until this employer has unlocked
// that candidate — the backend masks it per-row, not just the frontend.
export interface ATSCandidate {
  id: number;
  userId: number;
  name: string;
  position: string;
  nationality: string | null;
  // Legacy free-text field, retired from the profile form -- shown only as
  // a fallback for candidates saved before Course/Specialization existed.
  qualification: string | null;
  industry: string | null;
  experienceYears: number | null;
  isFresher: boolean;
  age: number | null;
  gender: string | null;
  currentLocation: string | null;
  preferredLocation: string | null;
  region: Region | null;
  hasResume: boolean;
  resumeUpdatedAt: string | null;
  // Not PII -- always present regardless of unlock state (same tier as
  // name/hasResume). See /dashboard/candidate-pro.
  isPro: boolean;
  isUnlocked: boolean;
  isResumeUnlocked: boolean;
  whatsapp: string | null;
  email: string | null;
  summary: string | null;
  skills: string[] | null;
  certifications: string[] | null;
  experience: ProfileEntry[] | null;
  education: ProfileEntry[] | null;
  projects: ProfileEntry[] | null;
  // Staff (admin/sub_admin) only -- the backend omits this key entirely for
  // employers, not just masks it, so it's never present in that response at
  // all regardless of unlock state.
  account?: {
    fullName: string | null;
    email: string;
    phone: string | null;
    jobLocationId: string | null;
    jobLocation: JobLocationRef | null;
    registeredAt: string;
    isVerified: boolean;
    isBlocked: boolean;
  };
}

// Staff only -- a candidate User with no CandidateProfile yet, so none of
// the rich search/filter machinery applies to them. See ATSCandidate.account
// for the analogous shape on a candidate who does have a profile.
export interface IncompleteSignupCandidate {
  userId: number;
  fullName: string | null;
  email: string;
  phone: string | null;
  jobLocationId: string | null;
  jobLocation: JobLocationRef | null;
  registeredAt: string;
  isVerified: boolean;
  isBlocked: boolean;
}

export interface ATSSearchResult extends Paginated<ATSCandidate> {
  stats: { totalCandidates: number };
  incompleteSignups?: IncompleteSignupCandidate[];
}

export interface ATSSearchFilters extends AdminListParams {
  region?: string;
  jobLocationId?: string;
  nationality?: string;
  gender?: string;
  keywordMode?: "all" | "any";
  resumeWithinDays?: number;
  industry?: string;
  course?: string;
  specialization?: string;
  expMin?: number;
  expMax?: number;
  fresherOnly?: boolean;
  ageMax?: number;
  skills?: string[];
}

export function searchCandidates(filters?: ATSSearchFilters) {
  const query = buildQuery({
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
    region: filters?.region,
    jobLocationId: filters?.jobLocationId,
    nationality: filters?.nationality,
    gender: filters?.gender,
    keywordMode: filters?.keywordMode,
    resumeWithinDays: filters?.resumeWithinDays,
    industry: filters?.industry,
    course: filters?.course,
    specialization: filters?.specialization,
    expMin: filters?.expMin,
    expMax: filters?.expMax,
    fresherOnly: filters?.fresherOnly,
    ageMax: filters?.ageMax,
    skills: filters?.skills,
  });
  return apiFetch<ATSSearchResult>(`/api/ats/search${query}`);
}

export interface UnlockCandidateResult {
  candidate: { whatsapp: string | null; email: string | null };
  resume: { theme: ResumeTheme; sections: ResumeSection[]; template: TemplateId | null } | null;
  // Signed, ready-to-open URL for the candidate's uploaded resume FILE
  // (PDF/DOC/DOCX) — a separate source from the Resume Builder `resume`
  // field above; a candidate can have either, both, or neither.
  uploadedResumeUrl: string | null;
  creditsRemaining: number;
}

export function unlockCandidate(userId: number, type: "resume" | "profile") {
  return apiFetch<UnlockCandidateResult>(
    `/api/ats/candidates/${userId}/unlock`,
    {
      method: "POST",
      body: JSON.stringify({ type }),
    },
  );
}

export function followCompany(id: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/follow`, {
    method: "POST",
  });
}

export function unfollowCompany(id: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/follow`, {
    method: "DELETE",
  });
}

export function rateCompany(id: string, rating: number, review?: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/ratings`, {
    method: "POST",
    body: JSON.stringify({ rating, review }),
  });
}

export function unrateCompany(id: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/ratings`, {
    method: "DELETE",
  });
}

export function blockCompany(id: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/block`, {
    method: "POST",
  });
}

export function unblockCompany(id: string) {
  return apiFetch<{ message: string }>(`/api/companies/${id}/block`, {
    method: "DELETE",
  });
}

export function reportContent(payload: {
  jobId?: string;
  companyId?: string;
  reason: string;
}) {
  return apiFetch<{ message: string }>("/api/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Job posting lookups: Location (hierarchical), Job Type, Industry ---
export interface JobLocation {
  id: string;
  name: string;
  parentId: string | null;
  // Already sent by the backend (a plain Prisma `include` returns every
  // scalar field), just not declared here before -- "REGION" | "COUNTRY" |
  // "STATE" | "CITY" (this endpoint only ever returns the first three).
  locationType: string;
  children: JobLocation[];
}

export interface JobType {
  id: string;
  name: string;
}

export interface Industry {
  id: string;
  name: string;
}

export function getJobLocations() {
  return apiFetch<JobLocation[]>("/api/job-locations");
}

// Worldwide search-as-you-type over the JobLocation tree (countries,
// states, and cities alike) — used by CityAutocomplete. Distinct from
// getJobLocations() above, which returns the whole coarse tree at once and
// doesn't scale to city-level row counts.
export interface JobLocationSearchResult {
  id: string;
  name: string;
  country: string | null;
  state: string | null;
}

export function searchJobLocations(q: string) {
  return apiFetch<JobLocationSearchResult[]>(
    `/api/job-locations/search?q=${encodeURIComponent(q)}`,
  );
}

export function getJobTypes() {
  return apiFetch<JobType[]>("/api/job-types");
}

export function getIndustries() {
  return apiFetch<Industry[]>("/api/industries");
}

export interface Qualification {
  id: string;
  name: string;
}

export function getQualifications() {
  return apiFetch<Qualification[]>("/api/qualifications");
}

// Real skills candidates currently have (frequency-sorted), not a fixed
// taxonomy — powers the ATS Skills filter's suggestions.
export interface SkillSuggestion {
  value: string;
  label: string;
}

export function getSkillSuggestions() {
  return apiFetch<SkillSuggestion[]>("/api/ats/skills");
}

// --- Homepage platform stats (real counts, not marketing copy) ---
export interface PlatformStats {
  activeJobs: number;
  candidates: number;
  hiringCompanies: number;
}

export function getPlatformStats() {
  return apiFetch<PlatformStats>("/api/jobs/stats/platform");
}

// --- Testimonials ---
// A candidate's testimonial about the platform itself -- distinct from
// CompanyRating (rateCompany/unrateCompany above), which rates a specific
// employer. One per candidate; submitting again edits it in place.
export interface Testimonial {
  id: string;
  rating: number;
  quote: string;
  isFeatured: boolean;
  createdAt: string;
  updatedAt: string;
  user?: { id: number; full_name: string | null; email?: string };
}

export function getMyTestimonial() {
  return apiFetch<{ testimonial: Testimonial | null }>("/api/testimonials/me");
}

export function submitMyTestimonial(rating: number, quote: string) {
  return apiFetch<{ message: string; testimonial: Testimonial }>(
    "/api/testimonials/me",
    {
      method: "POST",
      body: JSON.stringify({ rating, quote }),
    },
  );
}

export function getFeaturedTestimonials() {
  return apiFetch<{ testimonials: Testimonial[] }>("/api/testimonials/featured");
}

export function getAllTestimonialsAdmin(filters?: AdminListParams) {
  const query = buildQuery({
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<Testimonial>>(`/api/admin/testimonials${query}`);
}

export function updateTestimonialAdmin(id: string, rating: number, quote: string) {
  return apiFetch<{ message: string; testimonial: Testimonial }>(
    `/api/admin/testimonials/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify({ rating, quote }),
    },
  );
}

export function setTestimonialFeatured(id: string, featured: boolean) {
  return apiFetch<{ message: string; isFeatured: boolean }>(
    `/api/admin/testimonials/${id}/featured`,
    {
      method: "PATCH",
      body: JSON.stringify({ featured }),
    },
  );
}

export function deleteTestimonialAdmin(id: string) {
  return apiFetch<{ message: string }>(`/api/admin/testimonials/${id}`, {
    method: "DELETE",
  });
}

// --- Announcements ---
// Admin-authored in-app notice shown to candidates/employers/both via the
// dashboard bell (AnnouncementBell.tsx) -- not email/push. "Active" (live
// right now, for my role, not yet dismissed by me) is computed server-side;
// the frontend never re-derives it from startsAt/endsAt itself.
export type AnnouncementAudience = "candidate" | "employer" | "all";

export interface Announcement {
  id: string;
  title: string;
  message: string;
  audience: AnnouncementAudience;
  buttonText: string | null;
  buttonLink: string | null;
  startsAt: string;
  endsAt: string | null;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementInput {
  title: string;
  message: string;
  audience: AnnouncementAudience;
  buttonText?: string;
  buttonLink?: string;
  startsAt?: string;
  endsAt?: string;
  isPublished?: boolean;
}

export function getActiveAnnouncements() {
  return apiFetch<{ announcements: Announcement[] }>("/api/announcements/active");
}

export function dismissAnnouncement(id: string) {
  return apiFetch<{ message: string }>(`/api/announcements/${id}/dismiss`, {
    method: "POST",
  });
}

export function getAllAnnouncementsAdmin(filters?: AdminListParams) {
  const query = buildQuery({
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
    sortBy: filters?.sortBy,
    sortOrder: filters?.sortOrder,
    all: filters?.all,
  });
  return apiFetch<Paginated<Announcement>>(`/api/admin/announcements${query}`);
}

export function createAnnouncementAdmin(payload: AnnouncementInput) {
  return apiFetch<{ message: string; announcement: Announcement }>(
    "/api/admin/announcements",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateAnnouncementAdmin(id: string, payload: AnnouncementInput) {
  return apiFetch<{ message: string; announcement: Announcement }>(
    `/api/admin/announcements/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function setAnnouncementPublished(id: string, isPublished: boolean) {
  return apiFetch<{ message: string; isPublished: boolean }>(
    `/api/admin/announcements/${id}/publish`,
    {
      method: "PATCH",
      body: JSON.stringify({ isPublished }),
    },
  );
}

export function deleteAnnouncementAdmin(id: string) {
  return apiFetch<{ message: string }>(`/api/admin/announcements/${id}`, {
    method: "DELETE",
  });
}

// --- Billing: plans, credits, subscriptions ---
// FREE never has an EmployerSubscription row -- "no active row" simply
// means Free, whose numbers come live from the PlanTemplate below. A PRO
// row is a frozen snapshot taken at purchase/gift time; editing PlanTemplate
// never changes what an existing subscriber already has.
export type PlanType = "FREE" | "PRO";

export interface PlanTemplate {
  id: string;
  planType: PlanType;
  price: number;
  featuredLimit: number;
  generalLimit: number;
  storiesAllowed: boolean;
  includedCredits: number;
  updatedAt: string;
}

export interface CreditPackage {
  id: string;
  credits: number;
  price: number;
  isActive: boolean;
  createdAt: string;
}

export interface EffectivePlan {
  planType: PlanType;
  subscriptionId: string | null;
  featuredLimit: number;
  generalLimit: number;
  storiesAllowed: boolean;
  includedCredits: number;
  periodStart: string;
  periodEnd: string;
  expiresAt: string | null;
  // True only for a PRO plan an admin gave away free (gift or a top-up
  // created from Free) -- never a real paid subscription. Lets the admin
  // Subscriptions list show a Revert action only where one actually applies.
  isGifted: boolean;
}

export interface EmployerSubscription {
  id: string;
  employerId: number;
  planType: PlanType;
  status: "ACTIVE" | "EXPIRED" | "CANCELLED";
  price: number;
  currency: string;
  featuredLimit: number;
  generalLimit: number;
  storiesAllowed: boolean;
  includedCredits: number;
  startedAt: string;
  expiresAt: string;
  isGifted: boolean;
  giftedByAdminId: number | null;
  note: string | null;
  createdAt: string;
}

export interface BillingPayment {
  id: string;
  userId: number;
  kind: "PLAN" | "CREDIT_PACK";
  amount: number;
  currency: string;
  // REVERTED: a gift/admin top-up's $0 payment, after revertGiftedSubscriptionAdmin --
  // kept for Payment History's audit trail, excluded from "Last Purchase".
  status: "PENDING" | "PAID" | "FAILED" | "REVERTED";
  subscriptionId: string | null;
  subscription: EmployerSubscription | null;
  creditPackageId: string | null;
  creditPackage: CreditPackage | null;
  creditsGranted: number | null;
  createdAt: string;
  paidAt: string | null;
}

export interface MyBilling {
  plan: EffectivePlan;
  usage: {
    featured: { used: number; limit: number };
    general: { used: number; limit: number };
    story: { used: number; allowed: boolean };
  };
  credits: { total: number; used: number; remaining: number };
  payments: BillingPayment[];
}

export function getPlanTemplates() {
  return apiFetch<PlanTemplate[]>("/api/billing/plan-templates");
}

export function getCreditPackages() {
  return apiFetch<CreditPackage[]>("/api/billing/credit-packages");
}

export function getMyBilling() {
  return apiFetch<MyBilling>("/api/billing/me");
}

// Real Razorpay flow: create an order first (no entitlement granted yet),
// open Razorpay's own checkout against it client-side, then call
// verifyRazorpayPayment with what Razorpay's callback hands back. The
// backend recomputes the signature itself -- nothing is ever granted on
// the strength of the client alone reporting success.
export interface RazorpayOrder {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
}

export function createProPlanOrder(currency: BillingCurrency) {
  return apiFetch<RazorpayOrder>("/api/billing/plan/pro/order", {
    method: "POST",
    body: JSON.stringify({ currency }),
  });
}

export function createCreditPackOrder(creditPackageId: string, currency: BillingCurrency) {
  return apiFetch<RazorpayOrder>(`/api/billing/credits/${creditPackageId}/order`, {
    method: "POST",
    body: JSON.stringify({ currency }),
  });
}

export interface RazorpayVerifyPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export function verifyRazorpayPayment(payload: RazorpayVerifyPayload) {
  return apiFetch<{ message: string; subscription?: EmployerSubscription }>("/api/billing/verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Billing: admin ---
export function updatePlanTemplateAdmin(planType: PlanType, data: Partial<Omit<PlanTemplate, "id" | "planType" | "updatedAt">>) {
  return apiFetch<PlanTemplate>(`/api/admin/billing/plan-templates/${planType}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function getAllCreditPackagesAdmin() {
  return apiFetch<CreditPackage[]>("/api/admin/billing/credit-packages");
}

export function createCreditPackageAdmin(credits: number, price: number) {
  return apiFetch<CreditPackage>("/api/admin/billing/credit-packages", {
    method: "POST",
    body: JSON.stringify({ credits, price }),
  });
}

export function updateCreditPackageAdmin(id: string, data: Partial<Pick<CreditPackage, "credits" | "price" | "isActive">>) {
  return apiFetch<CreditPackage>(`/api/admin/billing/credit-packages/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteCreditPackageAdmin(id: string) {
  return apiFetch<{ message: string }>(`/api/admin/billing/credit-packages/${id}`, {
    method: "DELETE",
  });
}

export interface UnlockCosts {
  resumeCost: number;
  profileCost: number;
}

export function getUnlockCostsAdmin() {
  return apiFetch<UnlockCosts>("/api/admin/billing/unlock-costs");
}

export function updateUnlockCostsAdmin(data: Partial<UnlockCosts>) {
  return apiFetch<UnlockCosts>("/api/admin/billing/unlock-costs", {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export interface AdminSubscriptionRow {
  employer: { id: number; full_name: string | null; email: string; created_at: string };
  plan: EffectivePlan;
  usage: { featuredUsed: number; generalUsed: number; storyUsed: number };
  creditsRemaining: number;
  latestPayment: BillingPayment | null;
}

export function getAllSubscriptionsAdmin(filters?: AdminListParams) {
  const query = buildQuery({
    page: filters?.page,
    limit: filters?.limit,
    search: filters?.search,
  });
  return apiFetch<Paginated<AdminSubscriptionRow>>(`/api/admin/billing/subscriptions${query}`);
}

// Full history including PENDING/FAILED attempts (clearly tagged by
// status) -- unlike the subscriptions list's "latest PAID payment" summary,
// this is for actually reviewing everything an employer has tried, useful
// for support/troubleshooting.
export function getEmployerPaymentHistoryAdmin(employerId: number) {
  return apiFetch<BillingPayment[]>(`/api/admin/billing/subscriptions/${employerId}/payments`);
}

export interface AdjustSubscriptionPayload {
  featuredLimit?: number;
  generalLimit?: number;
  storiesAllowed?: boolean;
  extraCredits?: number;
  durationDays?: number;
  note?: string;
}

export function adjustEmployerSubscriptionAdmin(employerId: number, data: AdjustSubscriptionPayload) {
  return apiFetch<{ message: string; subscription: EmployerSubscription }>(
    `/api/admin/billing/subscriptions/${employerId}/adjust`,
    { method: "PATCH", body: JSON.stringify(data) },
  );
}

export interface GiftSubscriptionPayload {
  featuredLimit?: number;
  generalLimit?: number;
  storiesAllowed?: boolean;
  includedCredits?: number;
  durationDays?: number;
  note?: string;
}

export function giftSubscriptionAdmin(employerId: number, data: GiftSubscriptionPayload) {
  return apiFetch<{ message: string; subscription: EmployerSubscription }>(
    `/api/admin/billing/subscriptions/${employerId}/gift`,
    { method: "POST", body: JSON.stringify(data) },
  );
}

// Undoes a gift/admin top-up -- the employer drops back to Free. Refuses
// (400) if their active subscription isn't actually isGifted.
export function revertGiftedSubscriptionAdmin(employerId: number) {
  return apiFetch<{ message: string }>(
    `/api/admin/billing/subscriptions/${employerId}/revert`,
    { method: "POST" },
  );
}

export interface SocialLinks {
  facebook: string;
  instagram: string;
  linkedin: string;
  youtube: string;
  whatsapp: string;
  // Empty by default until a real app exists -- the mobile header shows
  // "Coming soon" for whichever of these is blank.
  androidApp: string;
  iosApp: string;
}

// Public -- used by the footer and homepage for anonymous visitors too.
export function getSocialLinks() {
  return apiFetch<SocialLinks>("/api/settings/social-links");
}

export function updateSocialLinksAdmin(data: Partial<SocialLinks>) {
  return apiFetch<SocialLinks>("/api/admin/settings/social-links", {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export interface CandidateImportRowResult {
  row: number;
  name: string;
  email: string;
  phone: string;
  reason: string;
}

export interface CandidateImportResult {
  totalRows: number;
  imported: number;
  partial: number;
  failed: number;
  failedRows: CandidateImportRowResult[];
  partialRows: CandidateImportRowResult[];
}

export function importCandidatesAdmin(file: File) {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<CandidateImportResult>("/api/candidate/admin/import", {
    method: "POST",
    body: form,
  });
}

// Not apiFetch -- this returns a binary .xlsx, not JSON, so it needs its own
// fetch + Blob handling (same auth-header pattern apiFetch uses internally).
export async function downloadCandidateImportTemplate() {
  const token = getTokenFromDocumentCookie();
  const res = await fetch(`${API_URL}/api/candidate/admin/import-template`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError("Failed to download template", res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "candidate-import-template.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

export { apiFetch, API_URL };
