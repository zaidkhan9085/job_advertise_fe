"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import {
  Coins,
  Lock,
  MessageCircle,
  Mail,
  Printer,
  Download,
  X,
  Loader2,
  FileText,
  CheckCircle2,
  ArrowLeft,
  Search,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Pencil,
  Trash2,
  KeyRound,
  UserX,
  ChevronDown,
  ChevronRight,
  Upload,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useTableSelection } from "@/hooks/useTableSelection";
import ProBadge from "@/components/candidate-pro/ProBadge";
import {
  searchCandidates,
  unlockCandidate,
  getMyCredits,
  setCandidateBlocked,
  deleteCandidateUser,
  bulkDeleteCandidateUsers,
  type ATSCandidate,
  type CreditsSummary,
  type PaginatedMeta,
  type IncompleteSignupCandidate,
  type UnlockCandidateResult,
  ApiError,
} from "@/lib/api";
import ComingSoon from "@/components/dashboard/ComingSoon";
import Preview from "@/components/resume-builder/Preview";
import CityAutocomplete, { type LocationValue } from "@/components/common/CityAutocomplete";
import SimpleSelect from "@/components/common/SimpleSelect";
import SearchableSelect from "@/components/common/SearchableSelect";
import { COURSE_OPTIONS, getSpecializationOptions } from "@/lib/courseSpecializations";
import EditCandidateModal from "@/components/dashboard/EditCandidateModal";
import ResetPasswordModal from "@/components/dashboard/ResetPasswordModal";
import CandidateImportModal from "@/components/dashboard/CandidateImportModal";
import { ConfirmDialog } from "@/components/dashboard/ConfirmDialog";
import { buildCsv, downloadCsv } from "@/lib/csv";
import { buildWaMeUrl } from "@/lib/whatsapp";

// Naukri-style min-max range filters, not fixed bands — a plain number
// dropdown for each bound so a recruiter can build any custom range (e.g.
// 2-6 years) instead of being locked into a handful of preset buckets.
const EXPERIENCE_YEAR_OPTIONS = Array.from({ length: 41 }, (_, i) => i);
const AGE_OPTIONS = Array.from({ length: 48 }, (_, i) => i + 18); // 18-65
const COURSE_SELECT_OPTIONS = COURSE_OPTIONS.map((c) => ({ value: c, label: c }));

const PAGE_LIMIT = 20;
const RESUME_UNLOCK_COST = 1;
const PROFILE_UNLOCK_COST = 1;

// Shared by every "More filters" control so they all sit on the same
// visual baseline as CityAutocomplete/MultiSelectCombobox's own built-in
// label styling (text-[11px] font-bold uppercase, same select chrome).
const filterLabelClass = "block text-[11px] font-bold text-muted-foreground uppercase tracking-wide";
const filterSelectClass =
  "w-full px-3 py-2.5 rounded-xl border border-border/60 bg-white focus:ring-2 focus:ring-brand-blue outline-none text-sm font-medium appearance-none cursor-pointer";

// One "Min – Max" pair of <select>s for a numeric range filter (experience
// years, age) — a real min-max range like Naukri's, not a fixed band, so a
// recruiter can build any custom range.
function RangeSelectPair<T extends number>({
  min,
  max,
  onMinChange,
  onMaxChange,
  options,
  formatOption,
}: {
  min: T | "";
  max: T | "";
  onMinChange: (value: T | "") => void;
  onMaxChange: (value: T | "") => void;
  options: readonly T[];
  formatOption: (value: T) => string;
}) {
  const selectOptions = options.map((o) => ({ value: String(o), label: formatOption(o) }));
  const rangeTriggerClass =
    "w-full flex items-center justify-between gap-1 px-2.5 py-2.5 rounded-xl border border-border/60 bg-white focus:ring-2 focus:ring-brand-blue outline-none text-sm font-medium cursor-pointer";
  return (
    <div className="flex items-center gap-1.5">
      <SimpleSelect
        value={min === "" ? "" : String(min)}
        onChange={(v) => onMinChange(v === "" ? "" : (Number(v) as T))}
        options={selectOptions}
        placeholder="Min"
        className={rangeTriggerClass}
      />
      <span className="text-muted-foreground text-xs shrink-0">–</span>
      <SimpleSelect
        value={max === "" ? "" : String(max)}
        onChange={(v) => onMaxChange(v === "" ? "" : (Number(v) as T))}
        options={selectOptions}
        placeholder="Max"
        className={rangeTriggerClass}
      />
    </div>
  );
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

function formatFreshness(candidate: ATSCandidate): string {
  if (!candidate.hasResume || !candidate.resumeUpdatedAt) return "No resume uploaded yet";
  const days = Math.floor((Date.now() - new Date(candidate.resumeUpdatedAt).getTime()) / 86_400_000);
  if (days <= 0) return "Resume updated today";
  if (days === 1) return "Resume updated yesterday";
  if (days < 30) return `Resume updated ${days} days ago`;
  const months = Math.floor(days / 30);
  return `Resume updated ${months} month${months > 1 ? "s" : ""} ago`;
}

function ResumeModal({
  candidate,
  resume,
  uploadedResumeUrl,
  onClose,
}: {
  candidate: ATSCandidate;
  resume: UnlockCandidateResult["resume"];
  uploadedResumeUrl: string | null;
  onClose: () => void;
}) {
  const previewRef = useRef<HTMLDivElement>(null);
  const handlePrint = useReactToPrint({ contentRef: previewRef, documentTitle: `Resume_${candidate.name}` });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 border-b border-border/60 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-foreground">{candidate.name}</h3>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground mt-1">
              {candidate.whatsapp && (
                <a
                  href={buildWaMeUrl(candidate.whatsapp)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-600 font-bold hover:underline"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> {candidate.whatsapp}
                </a>
              )}
              {candidate.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> {candidate.email}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center flex-wrap gap-2 shrink-0">
            {uploadedResumeUrl && (
              <a
                href={uploadedResumeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-blue text-white text-sm font-bold hover:bg-brand-blue/90"
              >
                <Download className="w-4 h-4" /> Download Resume
              </a>
            )}
            {resume && (
              <button
                onClick={() => handlePrint()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-blue text-white text-sm font-bold hover:bg-brand-blue/90"
              >
                <Printer className="w-4 h-4" /> Print
              </button>
            )}
            <button onClick={onClose} className="p-2 text-muted-foreground hover:text-foreground">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto bg-secondary/30 p-6 flex justify-center">
          {resume ? (
            <Preview ref={previewRef} data={{ theme: resume.theme, sections: resume.sections, templateId: resume.template }} />
          ) : uploadedResumeUrl ? (
            <div className="text-center text-muted-foreground py-20">
              <FileText className="w-10 h-10 mx-auto mb-3 opacity-40" />
              <p className="mb-4">This candidate uploaded a resume file.</p>
              <a
                href={uploadedResumeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-blue text-white text-sm font-bold hover:bg-brand-blue/90"
              >
                <Download className="w-4 h-4" /> Download Resume
              </a>
            </div>
          ) : (
            <div className="text-center text-muted-foreground py-20">
              <FileText className="w-10 h-10 mx-auto mb-3 opacity-40" />
              This candidate hasn&apos;t uploaded or built a resume yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// A roster candidate (via selected.account) and an Incomplete Signups row
// are differently-shaped objects that both need the exact same Edit/Block/
// Delete/Reset-Password actions -- this is the minimal common shape either
// side can build so one set of handlers/modals serves both surfaces.
interface StaffManageable {
  userId: number;
  displayName: string;
  account: NonNullable<ATSCandidate["account"]>;
}

function fromCandidate(c: ATSCandidate): StaffManageable | null {
  if (!c.account) return null;
  return { userId: c.userId, displayName: c.name, account: c.account };
}

function fromIncompleteSignup(u: IncompleteSignupCandidate): StaffManageable {
  return {
    userId: u.userId,
    displayName: u.fullName || u.email,
    account: {
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      jobLocationId: u.jobLocationId,
      jobLocation: u.jobLocation,
      registeredAt: u.registeredAt,
      isVerified: u.isVerified,
      isBlocked: u.isBlocked,
    },
  };
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white border border-border/60 rounded-2xl px-4 py-3.5 shadow-sm">
      <div className="text-xs font-bold text-muted-foreground mb-1.5">{label}</div>
      <div className="text-xl font-black text-foreground tabular-nums">
        {value}
        {sub && <span className="text-xs font-bold text-emerald-600 ml-2">{sub}</span>}
      </div>
    </div>
  );
}

export default function SearchCandidatesPage() {
  const { user } = useAuth();
  const isStaff = user?.role === "admin" || user?.role === "sub_admin";

  const [candidates, setCandidates] = useState<ATSCandidate[]>([]);
  const [meta, setMeta] = useState<PaginatedMeta | null>(null);
  const [stats, setStats] = useState<{ totalCandidates: number } | null>(null);
  const [credits, setCredits] = useState<CreditsSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [keywordMode, setKeywordMode] = useState<"all" | "any">("any");
  const [location, setLocation] = useState<LocationValue | null>(null);
  const [course, setCourse] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [expMin, setExpMin] = useState<number | "">("");
  const [expMax, setExpMax] = useState<number | "">("");
  const [fresherOnly, setFresherOnly] = useState(false);
  const [ageMax, setAgeMax] = useState<number | "">("");
  const [nationality, setNationality] = useState("");
  const [gender, setGender] = useState("");
  const [resumeWithinDays, setResumeWithinDays] = useState<number | undefined>(undefined);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [page, setPage] = useState(1);

  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [unlockingId, setUnlockingId] = useState<number | null>(null);
  const [viewing, setViewing] = useState<{
    candidate: ATSCandidate;
    resume: UnlockCandidateResult["resume"];
    uploadedResumeUrl: string | null;
  } | null>(null);

  // Staff-only account management (Edit/Block/Delete/Reset Password) --
  // shared between roster candidates (via .account) and Incomplete Signups
  // rows via the StaffManageable shape (see fromCandidate/fromIncompleteSignup).
  const [incompleteSignups, setIncompleteSignups] = useState<IncompleteSignupCandidate[]>([]);
  const [signupsExpanded, setSignupsExpanded] = useState(false);
  const [editingCandidate, setEditingCandidate] = useState<StaffManageable | null>(null);
  const [resettingPasswordFor, setResettingPasswordFor] = useState<StaffManageable | null>(null);
  const [blockingId, setBlockingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffManageable | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Bulk delete -- two independent Gmail-style selections (same
  // useTableSelection hook the table-based admin pages use for "select all
  // matching filters"): one for the roster, which supports selecting every
  // candidate matching the current ATS search across every page, and one
  // for Incomplete Signups, which is always small/unpaginated so a plain
  // page-scoped "select all" is enough there.
  const rosterSelection = useTableSelection<number>();
  const signupSelection = useTableSelection<number>();
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, keywordMode, location, course, specialization, expMin, expMax, fresherOnly, ageMax, nationality, gender, resumeWithinDays]);

  const filters = useMemo(
    () => ({
      search: search || undefined,
      keywordMode,
      jobLocationId: location?.id || undefined,
      course: course || undefined,
      specialization: course && specialization ? specialization : undefined,
      expMin: expMin === "" ? undefined : expMin,
      expMax: expMax === "" ? undefined : expMax,
      fresherOnly: fresherOnly || undefined,
      ageMax: ageMax === "" ? undefined : ageMax,
      nationality: nationality || undefined,
      gender: gender || undefined,
      resumeWithinDays,
    }),
    [search, keywordMode, location, course, specialization, expMin, expMax, fresherOnly, ageMax, nationality, gender, resumeWithinDays]
  );

  const loadCredits = useCallback(async () => {
    if (isStaff) return;
    try {
      setCredits(await getMyCredits());
    } catch {
      // non-fatal — the balance just won't show
    }
  }, [isStaff]);

  const loadCandidates = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [result] = await Promise.all([searchCandidates({ ...filters, page, limit: PAGE_LIMIT }), loadCredits()]);
      setCandidates(result.data);
      setMeta(result.meta);
      setStats(result.stats);
      setIncompleteSignups(result.incompleteSignups ?? []);
      setSelectedUserId((prev) =>
        prev && result.data.some((c) => c.userId === prev) ? prev : result.data[0]?.userId ?? null
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to search candidates.");
    } finally {
      setIsLoading(false);
    }
  }, [filters, page, loadCredits]);

  useEffect(() => {
    if (user && (user.role === "employer" || user.role === "sub_admin" || user.role === "admin")) {
      loadCandidates();
    }
  }, [user, loadCandidates]);

  const rosterSelectedCount = rosterSelection.count(meta?.total ?? 0);
  const signupSelectedCount = signupSelection.count(incompleteSignups.length);
  const totalSelectedCount = rosterSelectedCount + signupSelectedCount;

  const selected = candidates.find((c) => c.userId === selectedUserId) ?? null;
  // Course/Specialization replaced the old free-text Qualification field
  // (see backend courseSpecializations.js) -- derive the detail panel's
  // summary from structured education entries, falling back to the legacy
  // string for rows saved before this existed.
  const selectedCourses = [...new Set((selected?.education ?? []).map((e) => e.course).filter((c): c is string => Boolean(c)))];
  const selectedCourseSummary = selectedCourses.length > 0 ? selectedCourses.join(", ") : selected?.qualification ?? null;

  const handleSelect = (c: ATSCandidate) => {
    setSelectedUserId(c.userId);
    setMobileDetailOpen(true);
  };

  const handleUnlock = async (candidate: ATSCandidate, type: "resume" | "profile", openResume = true) => {
    setUnlockingId(candidate.userId);
    try {
      const result = await unlockCandidate(candidate.userId, type);
      const alreadyHadTier = type === "resume" ? candidate.isResumeUnlocked : candidate.isUnlocked;
      toast.success(alreadyHadTier ? "Resume opened" : `Unlocked — ${result.creditsRemaining} credit(s) remaining`);
      // Refetch rather than patching local state piecemeal — once
      // isUnlocked/isResumeUnlocked flip server-side, searchCandidates also
      // reveals summary/skills/experience/education/certifications/projects
      // (see atsController.js), which unlockCandidate's own response
      // doesn't carry back. loadCandidates already refreshes credits too.
      await loadCandidates();
      if (openResume)
        setViewing({
          candidate: { ...candidate, isResumeUnlocked: true, ...result.candidate },
          resume: result.resume,
          uploadedResumeUrl: result.uploadedResumeUrl,
        });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to unlock candidate.");
    } finally {
      setUnlockingId(null);
    }
  };

  // Staff-only: same endpoints/behavior as Admin > Candidates, just reached
  // from here too now. Block/unblock has no confirm step there either
  // (reversible, low-risk); only delete does.
  const handleToggleBlock = async (candidate: StaffManageable) => {
    setBlockingId(candidate.userId);
    try {
      const result = await setCandidateBlocked(candidate.userId, !candidate.account.isBlocked);
      toast.success(result.message);
      await loadCandidates();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to update candidate.");
    } finally {
      setBlockingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const result = await deleteCandidateUser(deleteTarget.userId);
      toast.success(result.message);
      setDeleteTarget(null);
      await loadCandidates();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to delete candidate.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleClearSelection = () => {
    rosterSelection.clear();
    signupSelection.clear();
  };

  const handleBulkDelete = async () => {
    setIsBulkDeleting(true);
    try {
      const calls = [];
      if (rosterSelectedCount > 0) calls.push(bulkDeleteCandidateUsers(rosterSelection.toBulkDeletePayload(filters)));
      if (signupSelectedCount > 0) calls.push(bulkDeleteCandidateUsers({ ids: Array.from(signupSelection.selectedIds) }));
      const results = await Promise.all(calls);
      const deleted = results.flatMap((r) => r.deleted);
      const failed = results.flatMap((r) => r.failed);
      if (deleted.length > 0) toast.success(`Deleted ${deleted.length} candidate(s)`);
      if (failed.length > 0) {
        toast.error(`${failed.length} couldn't be deleted (${failed.map((f) => f.reason).join(", ")})`);
      }
      handleClearSelection();
      setIsBulkDeleteOpen(false);
      await loadCandidates();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to delete candidates.");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Full parity with the old Admin > Candidates export: every candidate
  // matching the current filters, plus every Incomplete Signup (which have
  // no profile to filter by anyway, so they're always included as-is).
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const result = await searchCandidates({ ...filters, all: true });
      const qualificationOf = (c: ATSCandidate) => {
        const edu = c.education?.[0];
        if (!edu?.course) return c.qualification ?? "";
        return edu.specialization ? `${edu.course} - ${edu.specialization}` : edu.course;
      };
      const experienceOf = (c: ATSCandidate) => (c.isFresher ? "Fresher" : c.experienceYears != null ? `${c.experienceYears} Years` : "");

      const rows: string[][] = [
        ...result.data.map((c) => [
          c.account?.fullName ?? c.name,
          c.position,
          c.account?.email ?? "",
          c.account?.phone ?? "",
          qualificationOf(c),
          experienceOf(c),
          c.industry ?? "",
          c.gender ?? "",
          c.currentLocation ?? "",
          c.preferredLocation ?? "",
          c.hasResume ? "Yes" : "No",
          c.account?.isVerified ? "Yes" : "No",
          c.account?.isBlocked ? "Yes" : "No",
          c.account?.registeredAt ?? "",
        ]),
        ...incompleteSignups.map((u) => [
          u.fullName ?? "",
          "",
          u.email,
          u.phone ?? "",
          "",
          "",
          "",
          "",
          u.jobLocation?.name ?? "",
          "",
          "No",
          u.isVerified ? "Yes" : "No",
          u.isBlocked ? "Yes" : "No",
          u.registeredAt,
        ]),
      ];
      downloadCsv(
        buildCsv(
          ["Name", "Position", "Email", "Phone", "Qualification", "Experience", "Industry", "Gender", "Current Location", "Preferred Location", "Has Resume", "Verified", "Blocked", "Registered"],
          rows
        ),
        "candidates"
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to export candidates.");
    } finally {
      setIsExporting(false);
    }
  };

  // Drives both the "Reset" button's visibility and the removable chips row
  // below the filter bar — each chip clears just that one filter, derived
  // straight from the same state the filter controls themselves use.
  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (searchInput) chips.push({ key: "search", label: `"${searchInput}"`, onRemove: () => setSearchInput("") });
    if (location) {
      chips.push({
        key: "location",
        // A state-level pick (e.g. "Maharashtra") has no state of its own —
        // showing its country suffix ("India (All States)") on the chip is
        // clutter; only show the fuller label for city-level picks.
        label: location.state && location.country
          ? [location.name, location.state, location.country].filter(Boolean).join(", ")
          : location.name,
        onRemove: () => setLocation(null),
      });
    }
    if (course) {
      chips.push({
        key: "course",
        label: course && specialization ? `${course} · ${specialization}` : course,
        onRemove: () => {
          setCourse("");
          setSpecialization("");
        },
      });
    }
    if (expMin !== "" || expMax !== "") {
      chips.push({
        key: "exp",
        label: `Experience: ${expMin === "" ? "0" : expMin}-${expMax === "" ? "40+" : expMax} yrs`,
        onRemove: () => {
          setExpMin("");
          setExpMax("");
        },
      });
    }
    if (fresherOnly) chips.push({ key: "fresherOnly", label: "Fresher only", onRemove: () => setFresherOnly(false) });
    if (ageMax !== "") {
      chips.push({ key: "age", label: `Age: up to ${ageMax}`, onRemove: () => setAgeMax("") });
    }
    if (gender) chips.push({ key: "gender", label: gender, onRemove: () => setGender("") });
    if (nationality) chips.push({ key: "nationality", label: nationality, onRemove: () => setNationality("") });
    if (resumeWithinDays) {
      chips.push({
        key: "resumeWithinDays",
        label: `Updated in ${resumeWithinDays}d`,
        onRemove: () => setResumeWithinDays(undefined),
      });
    }
    return chips;
  }, [searchInput, location, course, specialization, expMin, expMax, fresherOnly, ageMax, gender, nationality, resumeWithinDays]);

  // Every hook this component calls must run above this line -- a candidate
  // (or any other non-employer role) landing here on a direct URL used to
  // trip a real "rendered fewer hooks than expected" React error, not just
  // a lint warning, because this early return sat before the useMemo above.
  if (user && user.role !== "employer" && user.role !== "sub_admin" && user.role !== "admin") {
    return <ComingSoon title="Search Candidates" />;
  }

  const hasActiveFilters = activeFilterChips.length > 0;
  const resetFilters = () => {
    setSearchInput("");
    setKeywordMode("any");
    setLocation(null);
    setCourse("");
    setSpecialization("");
    setExpMin("");
    setExpMax("");
    setFresherOnly(false);
    setAgeMax("");
    setNationality("");
    setGender("");
    setResumeWithinDays(undefined);
  };

  return (
    <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-black text-foreground">Search Candidates</h1>
          <p className="text-muted-foreground mt-1 text-sm font-medium">
            {isStaff
              ? "Admin access — every candidate's contact info and resume is visible directly, no unlock needed."
              : "Scan the roster on the left, then unlock a profile on the right to reveal contact info and resume."}
          </p>
        </div>
        {credits && !isStaff && (
          <div className="inline-flex items-center gap-2 bg-white border border-border/60 rounded-xl px-4 py-2.5 shadow-sm shrink-0">
            <Coins className="w-4 h-4 text-brand-blue-light" />
            <span className="font-black text-foreground">{credits.creditsRemaining}</span>
            <span className="text-xs text-muted-foreground font-medium">credits remaining</span>
          </div>
        )}
        {isStaff && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleExport}
              disabled={isExporting || candidates.length === 0}
              className="inline-flex items-center justify-center gap-2 bg-white border border-border/60 text-foreground hover:bg-secondary/60 px-4 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-colors disabled:opacity-60 shrink-0"
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Export CSV
            </button>
            <button
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center justify-center gap-2 bg-brand-blue text-white hover:bg-brand-blue-medium px-4 py-2.5 rounded-xl font-bold text-sm shadow-sm transition-colors shrink-0"
            >
              <Upload className="w-4 h-4" />
              Import Candidates
            </button>
          </div>
        )}
      </div>

      {isImportOpen && (
        <CandidateImportModal onClose={() => setIsImportOpen(false)} onImported={() => loadCandidates()} />
      )}

      {isStaff && totalSelectedCount > 0 && (
        <div className="flex flex-col gap-2 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-rose-700">
              {rosterSelection.selectAllMatching ? `All ${totalSelectedCount} matching candidate(s) selected` : `${totalSelectedCount} candidate(s) selected`}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleClearSelection}
                className="px-3 py-2 rounded-xl text-xs font-bold text-muted-foreground hover:bg-white/60"
              >
                Clear
              </button>
              <button
                onClick={() => setIsBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Selected
              </button>
            </div>
          </div>
          {/* Gmail-style: checking "select all on this page" when more results
              exist elsewhere offers to expand the selection to every candidate
              matching the current search, not just what's visible right now.
              A real button, not inline text -- easy to miss otherwise. */}
          {!rosterSelection.selectAllMatching &&
            rosterSelection.isPageFullySelected(candidates.map((c) => c.userId)) &&
            meta &&
            meta.total > candidates.length && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-rose-700">
                  All {candidates.length} candidates on this page are selected.
                </span>
                <button
                  onClick={() => rosterSelection.selectAll()}
                  className="inline-flex items-center px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition-colors shadow-sm"
                >
                  Select all {meta.total.toLocaleString()} candidates that match your search
                </button>
              </div>
            )}
        </div>
      )}

      {!isStaff && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <StatCard label="Total candidates" value={stats ? stats.totalCandidates.toLocaleString() : "—"} />
          <StatCard label="Matching current filters" value={meta ? meta.total.toLocaleString() : "—"} />
        </div>
      )}

      {/* Registered but never finished their profile (or uploaded a resume)
          -- invisible to the search below since nothing there applies to an
          account with no profile, so they get their own small, collapsible
          spot instead. */}
      {isStaff && incompleteSignups.length > 0 && (
        <div className="bg-white border border-border/60 rounded-2xl shadow-sm overflow-hidden">
          <button
            onClick={() => setSignupsExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-4 py-3.5 text-left"
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold text-foreground">
              <UserX className="w-4 h-4 text-amber-600" />
              Incomplete Signups ({incompleteSignups.length})
            </span>
            {signupsExpanded ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
          </button>
          {signupsExpanded && (
            <div className="border-t border-border/60 divide-y divide-border/60">
              {incompleteSignups.length > 0 && (
                <div className="flex items-center gap-3 px-4 py-2.5 bg-secondary/20">
                  <input
                    type="checkbox"
                    title="Select all"
                    checked={signupSelection.isPageFullySelected(incompleteSignups.map((u) => u.userId))}
                    onChange={() => signupSelection.togglePage(incompleteSignups.map((u) => u.userId))}
                    className="w-4 h-4 rounded border-border/60 accent-brand-blue shrink-0"
                  />
                  <span className="text-xs font-bold text-muted-foreground">Select all</span>
                </div>
              )}
              {incompleteSignups.map((u) => {
                const manageable = fromIncompleteSignup(u);
                return (
                  <div key={u.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={signupSelection.isSelected(u.userId)}
                        onChange={() => signupSelection.toggleRow(u.userId)}
                        className="w-4 h-4 rounded border-border/60 accent-brand-blue shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-foreground truncate">{u.fullName || "(no name)"}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {u.email} &middot; Registered {formatDistanceToNow(new Date(u.registeredAt), { addSuffix: true })}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        onClick={() => setEditingCandidate(manageable)}
                        title="Edit"
                        className="p-2 rounded-lg bg-secondary text-foreground hover:bg-secondary/80"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setResettingPasswordFor(manageable)}
                        title="Reset Password"
                        className="p-2 rounded-lg bg-secondary text-foreground hover:bg-secondary/80"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        disabled={blockingId === u.userId}
                        onClick={() => handleToggleBlock(manageable)}
                        title={u.isBlocked ? "Unblock" : "Block"}
                        className={`p-2 rounded-lg disabled:opacity-60 ${
                          u.isBlocked ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                        }`}
                      >
                        {blockingId === u.userId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : u.isBlocked ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        onClick={() => setDeleteTarget(manageable)}
                        title="Delete"
                        className="p-2 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="bg-white border border-border/60 rounded-2xl p-3 shadow-sm space-y-3">
        {/* Every control shares the same "small uppercase label + input"
            shape (matching CityAutocomplete/MultiSelectCombobox's own
            built-in label styling) so the whole bar sits on one visual
            baseline instead of some controls floating higher than others. */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px] space-y-1.5">
            <label className={filterLabelClass}>Keyword</label>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Name, position, industry..."
                className="w-full pl-9 pr-24 py-3 rounded-xl border-[1.5px] border-border bg-white shadow-sm hover:border-brand-blue/40 focus:ring-2 focus:ring-brand-blue focus:border-brand-blue outline-none transition-all text-sm font-medium"
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex bg-secondary/60 rounded-full p-0.5">
                <button
                  onClick={() => setKeywordMode("all")}
                  className={`text-[10px] font-bold px-2.5 py-1 rounded-full transition-colors ${
                    keywordMode === "all" ? "bg-white shadow-sm text-foreground" : "text-muted-foreground"
                  }`}
                >
                  All
                </button>
                <button
                  onClick={() => setKeywordMode("any")}
                  className={`text-[10px] font-bold px-2.5 py-1 rounded-full transition-colors ${
                    keywordMode === "any" ? "bg-white shadow-sm text-foreground" : "text-muted-foreground"
                  }`}
                >
                  Any
                </button>
              </div>
            </div>
          </div>
          <div className="w-full sm:w-64">
            <CityAutocomplete label="Location" placeholder="Any location" value={location} onChange={setLocation} />
          </div>
          <button
            onClick={() => setShowMoreFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-3 rounded-xl border text-sm font-bold transition-colors shrink-0 ${
              showMoreFilters ? "border-brand-blue bg-brand-blue/5 text-brand-blue" : "border-border/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" /> More filters
          </button>
          {hasActiveFilters && (
            <button
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground px-2 py-3 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>

        {showMoreFilters && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 pt-3 border-t border-border/60">
            <div className="space-y-1.5">
              <SearchableSelect
                label="Course"
                placeholder="Any course"
                value={course}
                onChange={(next) => {
                  setCourse(next);
                  setSpecialization("");
                }}
                options={COURSE_SELECT_OPTIONS}
              />
            </div>
            <div className="space-y-1.5">
              {course && course !== "Other" ? (
                <SearchableSelect
                  label="Specialization"
                  placeholder="Any specialization"
                  value={specialization}
                  onChange={setSpecialization}
                  options={getSpecializationOptions(course).map((s) => ({ value: s, label: s }))}
                />
              ) : (
                <div>
                  <label className={filterLabelClass}>Specialization</label>
                  {/* Matches SearchableSelect's own trigger classes exactly
                      (pl-4 pr-9 py-3 border-2) so this placeholder is the
                      same height as the real dropdown next to it. */}
                  <div className="w-full pl-4 pr-9 py-3 rounded-xl bg-secondary/30 border-2 border-transparent text-sm font-medium text-muted-foreground flex items-center cursor-not-allowed">
                    {course === "Other" ? "Not applicable" : "Pick a course first"}
                  </div>
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <label className={filterLabelClass}>Experience</label>
              <RangeSelectPair
                min={expMin}
                max={expMax}
                onMinChange={setExpMin}
                onMaxChange={setExpMax}
                options={EXPERIENCE_YEAR_OPTIONS}
                formatOption={(y) => `${y} yr${y === 1 ? "" : "s"}`}
              />
              <label className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground cursor-pointer w-fit">
                <input
                  type="checkbox"
                  checked={fresherOnly}
                  onChange={(e) => setFresherOnly(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-brand-blue"
                />
                Fresher only
              </label>
            </div>
            <div className="space-y-1.5">
              <label className={filterLabelClass}>Age (up to)</label>
              <SimpleSelect
                value={ageMax === "" ? "" : String(ageMax)}
                onChange={(v) => setAgeMax(v === "" ? "" : Number(v))}
                options={AGE_OPTIONS.map((a) => ({ value: String(a), label: String(a) }))}
                placeholder="Any age"
              />
            </div>
            <div className="space-y-1.5">
              <label className={filterLabelClass}>Gender</label>
              <SimpleSelect
                value={gender}
                onChange={setGender}
                options={[
                  { value: "Male", label: "Male" },
                  { value: "Female", label: "Female" },
                  { value: "Other", label: "Other" },
                ]}
                placeholder="All"
              />
            </div>
            <div className="space-y-1.5">
              <label className={filterLabelClass}>Resume Updated</label>
              <SimpleSelect
                value={resumeWithinDays ? String(resumeWithinDays) : ""}
                onChange={(v) => setResumeWithinDays(v ? Number(v) : undefined)}
                options={[
                  { value: "7", label: "In 7 days" },
                  { value: "30", label: "In 30 days" },
                  { value: "90", label: "In 90 days" },
                ]}
                placeholder="Any time"
              />
            </div>
            <div className="space-y-1.5">
              <label className={filterLabelClass}>Nationality</label>
              <input
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                placeholder="Any nationality"
                className={filterSelectClass}
              />
            </div>
          </div>
        )}

        {activeFilterChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/60">
            {activeFilterChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 text-xs font-bold text-brand-blue bg-brand-blue/10 rounded-full pl-2.5 pr-1.5 py-1"
              >
                {chip.label}
                <button onClick={chip.onRemove} className="p-0.5 rounded-full hover:bg-brand-blue/20 transition-colors">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {error && <div className="bg-red-50 text-red-800 text-sm p-4 rounded-2xl border border-red-100">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 items-start">
        {/* ── Roster ──
            The dashboard shell's own sidebar reserves ~80-288px (collapsed/
            expanded), so at `lg` (1024px) worst case that leaves ~736px --
            enough for a 300px roster + a usable detail pane. Below `lg`,
            both panels are full-width and one is hidden, same collapsing
            behavior as phone. (Previously gated at `xl`/1280px, which left
            tablet and small-laptop widths stuck in phone-style single
            column for no real reason.) */}
        <div className={`bg-white border border-border/60 rounded-2xl shadow-sm overflow-hidden ${mobileDetailOpen ? "hidden lg:block" : ""}`}>
          <div className="px-4 py-3 border-b border-border/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              {isStaff && candidates.length > 0 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0 bg-secondary/60 hover:bg-secondary rounded-lg pl-2 pr-2.5 py-1.5 transition-colors">
                  <input
                    type="checkbox"
                    checked={rosterSelection.isPageFullySelected(candidates.map((c) => c.userId))}
                    onChange={() => rosterSelection.togglePage(candidates.map((c) => c.userId))}
                    className="w-4 h-4 rounded border-border/60 accent-brand-blue shrink-0"
                  />
                  <span className="text-xs font-bold text-foreground whitespace-nowrap">Select all</span>
                </label>
              )}
              <h2 className="text-sm font-bold text-foreground">
                {isLoading ? "Searching…" : `Showing ${candidates.length}`}
              </h2>
            </div>
            <span className="text-xs text-muted-foreground font-medium">{meta ? `of ${meta.total.toLocaleString()}` : ""}</span>
          </div>

          <div className="max-h-[460px] lg:max-h-[600px] overflow-y-auto divide-y divide-border/60">
            {isLoading && candidates.length === 0 ? (
              <div className="p-8 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              </div>
            ) : candidates.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground font-medium">No candidates match your search yet.</div>
            ) : (
              candidates.map((c) => (
                <div
                  key={c.userId}
                  className={`flex items-center gap-2 px-2.5 transition-colors ${
                    c.userId === selectedUserId ? "bg-brand-blue/5 border-l-2 border-l-brand-blue" : "border-l-2 border-l-transparent hover:bg-secondary/40"
                  }`}
                >
                  {isStaff && (
                    <input
                      type="checkbox"
                      checked={rosterSelection.isSelected(c.userId)}
                      onChange={() => rosterSelection.toggleRow(c.userId)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-4 h-4 rounded border-border/60 accent-brand-blue shrink-0"
                    />
                  )}
                  <button
                    onClick={() => handleSelect(c)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 py-2.5 text-left"
                  >
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-brand-blue to-brand-blue-light text-white text-[11px] font-black flex items-center justify-center shrink-0">
                      {initials(c.name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-foreground truncate flex items-center gap-1.5">
                        <span className="truncate">{c.name}</span>
                        {c.isPro && <ProBadge />}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{c.position}</div>
                    </div>
                    {c.isUnlocked ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    )}
                  </button>
                </div>
              ))
            )}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="px-4 py-2.5 border-t border-border/60 flex items-center justify-between text-xs font-bold">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1.5 rounded-lg text-muted-foreground disabled:opacity-30 hover:bg-secondary/60"
              >
                Prev
              </button>
              <span className="text-muted-foreground">Page {meta.page} of {meta.totalPages}</span>
              <button
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1.5 rounded-lg text-muted-foreground disabled:opacity-30 hover:bg-secondary/60"
              >
                Next
              </button>
            </div>
          )}
        </div>

        {/* ── Detail ── */}
        {/* DashboardHeader is a normal flex sibling above <main>, not sticky/fixed
            itself, so it never overlaps <main>'s scrolled content — this only
            needs a small breathing-room offset, not clearance for a header.
            Capped to the viewport (minus DashboardHeader's h-16 and <main>'s
            own p-4/md:p-8) with its own overflow-y-auto so a candidate with a
            long summary/many skills/lots of experience entries scrolls inside
            this panel instead of growing the whole page — the roster column
            alongside it is unaffected either way since grid items size
            independently. min-h-0 isn't needed here since max-height is set
            directly on this scrolling element rather than derived from a
            flex/grid ancestor squeezing it. */}
        <div
          className={`bg-white border border-border/60 rounded-2xl shadow-sm overflow-hidden lg:overflow-y-auto lg:sticky lg:top-0 lg:max-h-[calc(100vh-8rem)] ${!mobileDetailOpen ? "hidden lg:block" : ""}`}
        >
          <button
            onClick={() => setMobileDetailOpen(false)}
            className="lg:hidden flex items-center gap-1.5 px-4 py-3 text-xs font-bold text-muted-foreground border-b border-border/60"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to list
          </button>

          {!selected ? (
            <div className="p-12 text-center text-sm text-muted-foreground font-medium">Select a candidate to view their profile.</div>
          ) : (
            <>
              <div className="p-5 sm:p-6 border-b border-border/60 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-14 h-14 rounded-full bg-gradient-to-br from-brand-blue to-brand-blue-light text-white text-lg font-black flex items-center justify-center shrink-0">
                      {initials(selected.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-black text-foreground truncate flex items-center gap-2">
                        <span className="truncate">{selected.name}</span>
                        {selected.isPro && <ProBadge />}
                      </div>
                      <div className="text-sm text-muted-foreground font-medium truncate">{selected.position}</div>
                      <div className="text-xs text-muted-foreground font-medium mt-1">{formatFreshness(selected)}</div>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {selected.isUnlocked ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 whitespace-nowrap">
                        {isStaff ? <ShieldCheck className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {isStaff ? "Admin access" : "Full profile unlocked"}
                      </span>
                    ) : selected.isResumeUnlocked ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Resume unlocked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground whitespace-nowrap">
                        <Lock className="w-3.5 h-3.5" /> Locked
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selected.isUnlocked && selected.whatsapp && (
                    <a
                      href={buildWaMeUrl(selected.whatsapp)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                    </a>
                  )}
                  {selected.isResumeUnlocked && (
                    <button
                      onClick={() => handleUnlock(selected, "resume", true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary text-foreground text-xs font-bold hover:bg-secondary/80"
                    >
                      <FileText className="w-3.5 h-3.5" /> View Resume
                    </button>
                  )}
                  {selected.hasResume && !selected.isResumeUnlocked && (
                    <button
                      disabled={unlockingId === selected.userId}
                      onClick={() => handleUnlock(selected, "resume", true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary text-foreground text-xs font-bold hover:bg-secondary/80 disabled:opacity-60"
                    >
                      {unlockingId === selected.userId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                      Unlock Resume &middot; {RESUME_UNLOCK_COST} credit
                    </button>
                  )}
                  {!selected.isUnlocked && (
                    <button
                      disabled={unlockingId === selected.userId}
                      onClick={() => handleUnlock(selected, "profile", false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 disabled:opacity-60"
                    >
                      {unlockingId === selected.userId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                      Unlock Full Profile &middot; {PROFILE_UNLOCK_COST} credit
                    </button>
                  )}
                  {isStaff && selected.account && (
                    <>
                      <button
                        onClick={() => setEditingCandidate(fromCandidate(selected))}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary text-foreground text-xs font-bold hover:bg-secondary/80"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        onClick={() => setResettingPasswordFor(fromCandidate(selected))}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-secondary text-foreground text-xs font-bold hover:bg-secondary/80"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Reset Password
                      </button>
                      <button
                        disabled={blockingId === selected.userId}
                        onClick={() => handleToggleBlock(fromCandidate(selected)!)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-60 ${
                          selected.account.isBlocked
                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                        }`}
                      >
                        {blockingId === selected.userId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : selected.account.isBlocked ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldOff className="w-3.5 h-3.5" />
                        )}
                        {selected.account.isBlocked ? "Unblock" : "Block"}
                      </button>
                      <button
                        onClick={() => setDeleteTarget(fromCandidate(selected))}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isStaff && selected.account && (
                <div className="p-5 sm:p-6 grid grid-cols-2 sm:grid-cols-3 gap-4 border-b border-border/60 bg-secondary/20">
                  {[
                    ["Login Email", selected.account.email],
                    ["Phone", selected.account.phone],
                    ["Registered", formatDistanceToNow(new Date(selected.account.registeredAt), { addSuffix: true })],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">{label}</div>
                      <div className="text-sm font-semibold text-foreground truncate">{value || "—"}</div>
                    </div>
                  ))}
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">Verified</div>
                    <div className={`text-sm font-semibold ${selected.account.isVerified ? "text-emerald-600" : "text-muted-foreground"}`}>
                      {selected.account.isVerified ? "Yes" : "No"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">Account Status</div>
                    <div className={`text-sm font-semibold ${selected.account.isBlocked ? "text-rose-600" : "text-emerald-600"}`}>
                      {selected.account.isBlocked ? "Blocked" : "Active"}
                    </div>
                  </div>
                </div>
              )}

              <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 border-b border-border/60">
                {[
                  ["Qualification", selectedCourseSummary],
                  ["Industry", selected.industry],
                  ["Experience", selected.isFresher ? "Fresher" : selected.experienceYears != null ? `${selected.experienceYears} yrs` : null],
                  ["Age", selected.age != null ? `${selected.age}` : null],
                  ["Nationality", [selected.nationality, selected.gender].filter(Boolean).join(" · ")],
                  ["Current location", selected.currentLocation || selected.region?.name],
                  ["Preferred location", selected.preferredLocation],
                ].map(([label, value]) => (
                  <div key={label}>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground mb-1">{label}</div>
                    <div className="text-sm font-semibold text-foreground">{value || "—"}</div>
                  </div>
                ))}
              </div>

              {selected.summary && (
                <div className="p-5 sm:p-6 border-b border-border/60">
                  <div className="text-xs font-bold text-muted-foreground mb-2">Summary</div>
                  <p className="text-sm text-foreground leading-relaxed">{selected.summary}</p>
                </div>
              )}

              {selected.skills && selected.skills.length > 0 && (
                <div className="p-5 sm:p-6 border-b border-border/60">
                  <div className="text-xs font-bold text-muted-foreground mb-2.5">Skills</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.skills.map((skill) => (
                      <span key={skill} className="text-xs font-bold text-foreground bg-secondary/50 border border-border/60 rounded-full px-2.5 py-1">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {selected.experience && selected.experience.length > 0 && (
                <div className="p-5 sm:p-6 border-b border-border/60 space-y-3">
                  <div className="text-xs font-bold text-muted-foreground">Experience</div>
                  {selected.experience.map((entry, i) => (
                    <div key={entry.id || i} className="text-sm">
                      <div className="font-bold text-foreground">
                        {entry.title}
                        {entry.subtitle ? ` · ${entry.subtitle}` : ""}
                      </div>
                      {entry.date && <div className="text-xs text-muted-foreground">{entry.date}</div>}
                      {entry.content && <div className="text-muted-foreground mt-0.5">{entry.content}</div>}
                    </div>
                  ))}
                </div>
              )}

              {selected.education && selected.education.length > 0 && (
                <div className="p-5 sm:p-6 border-b border-border/60 space-y-3">
                  <div className="text-xs font-bold text-muted-foreground">Education</div>
                  {selected.education.map((entry, i) => (
                    <div key={entry.id || i} className="text-sm">
                      <div className="font-bold text-foreground">
                        {entry.title}
                        {entry.specialization ? ` - ${entry.specialization}` : ""}
                        {entry.subtitle ? ` · ${entry.subtitle}` : ""}
                      </div>
                      {entry.date && <div className="text-xs text-muted-foreground">{entry.date}</div>}
                      {entry.content && <div className="text-muted-foreground mt-0.5">{entry.content}</div>}
                    </div>
                  ))}
                </div>
              )}

              {selected.projects && selected.projects.length > 0 && (
                <div className="p-5 sm:p-6 border-b border-border/60 space-y-3">
                  <div className="text-xs font-bold text-muted-foreground">Projects</div>
                  {selected.projects.map((entry, i) => (
                    <div key={entry.id || i} className="text-sm">
                      <div className="font-bold text-foreground">
                        {entry.title}
                        {entry.subtitle ? ` · ${entry.subtitle}` : ""}
                      </div>
                      {entry.date && <div className="text-xs text-muted-foreground">{entry.date}</div>}
                      {entry.content && <div className="text-muted-foreground mt-0.5">{entry.content}</div>}
                    </div>
                  ))}
                </div>
              )}

              {selected.certifications && selected.certifications.length > 0 && (
                <div className="p-5 sm:p-6 border-b border-border/60">
                  <div className="text-xs font-bold text-muted-foreground mb-2.5">Certifications</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.certifications.map((cert) => (
                      <span key={cert} className="text-xs font-bold text-foreground bg-secondary/50 border border-border/60 rounded-full px-2.5 py-1">
                        {cert}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-5 sm:p-6">
                <div className="text-xs font-bold text-muted-foreground mb-2.5">Resume</div>
                {!selected.hasResume ? (
                  <div className="rounded-xl border border-dashed border-border/60 p-5 flex items-center gap-3 text-sm text-muted-foreground font-medium">
                    <FileText className="w-5 h-5 opacity-40 shrink-0" />
                    This candidate hasn&apos;t uploaded a resume yet.
                  </div>
                ) : selected.isResumeUnlocked ? (
                  <button
                    onClick={() => handleUnlock(selected, "resume", true)}
                    className="w-full rounded-xl border border-border/60 bg-secondary/30 p-5 flex items-center gap-3 text-left hover:bg-secondary/50 transition-colors"
                  >
                    <FileText className="w-5 h-5 text-brand-blue shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-foreground">Resume on file</div>
                      <div className="text-xs text-muted-foreground">Click to view or download</div>
                    </div>
                  </button>
                ) : (
                  <button
                    disabled={unlockingId === selected.userId}
                    onClick={() => handleUnlock(selected, "resume", true)}
                    className="relative w-full rounded-xl border border-border/60 bg-secondary/30 p-5 overflow-hidden text-left disabled:opacity-60"
                  >
                    <div className="space-y-2.5 blur-[3px] opacity-70">
                      <div className="h-2 rounded bg-border w-2/5" />
                      <div className="h-2 rounded bg-border w-4/5" />
                      <div className="h-2 rounded bg-border w-3/5" />
                      <div className="h-2 rounded bg-border w-2/3" />
                      <div className="h-2 rounded bg-border w-1/3" />
                    </div>
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-secondary/50 backdrop-blur-[1px]">
                      <Lock className="w-6 h-6 text-muted-foreground" />
                      <span className="text-xs font-bold text-muted-foreground">
                        Unlock Resume &middot; {RESUME_UNLOCK_COST} credit to view
                      </span>
                    </div>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {viewing && (
        <ResumeModal
          candidate={viewing.candidate}
          resume={viewing.resume}
          uploadedResumeUrl={viewing.uploadedResumeUrl}
          onClose={() => setViewing(null)}
        />
      )}

      {editingCandidate && (
        <EditCandidateModal
          candidate={{
            id: editingCandidate.userId,
            full_name: editingCandidate.account.fullName,
            email: editingCandidate.account.email,
            phone: editingCandidate.account.phone,
            jobLocation: editingCandidate.account.jobLocation,
          }}
          onClose={() => setEditingCandidate(null)}
          onSaved={() => {
            setEditingCandidate(null);
            loadCandidates();
          }}
        />
      )}

      {resettingPasswordFor && (
        <ResetPasswordModal
          targetLabel={resettingPasswordFor.displayName}
          userId={resettingPasswordFor.userId}
          onClose={() => setResettingPasswordFor(null)}
        />
      )}

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="Delete Candidate"
        message={`Permanently delete ${deleteTarget?.displayName ?? "this candidate"}'s account?\n\nThis will also delete their profile, resume, job applications, saved jobs, company follows and ratings, and every other record tied to this account.\n\nThis cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        isConfirming={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        isOpen={isBulkDeleteOpen}
        title="Delete Selected Candidates"
        message={`Permanently delete ${totalSelectedCount} candidate account(s)?\n\nThis will also delete their profiles, resumes, job applications, saved jobs, company follows and ratings, and every other record tied to these accounts.\n\nThis cannot be undone.`}
        confirmLabel="Delete All"
        variant="danger"
        isConfirming={isBulkDeleting}
        onConfirm={handleBulkDelete}
        onCancel={() => setIsBulkDeleteOpen(false)}
      />
    </div>
  );
}
