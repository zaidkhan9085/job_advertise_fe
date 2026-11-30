"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Crown, Loader2, X, CheckCircle2, XCircle, ShieldOff, Clock, Users, ImageOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  getCandidateProReviews,
  getCandidateProStats,
  getCandidateProDetail,
  approveCandidatePro,
  rejectCandidatePro,
  revokeCandidatePro,
  type CandidateProListRow,
  type CandidateProStats,
  type CandidateProDetail,
  type CandidateProStatus,
  type PaginatedMeta,
  ApiError,
} from "@/lib/api";
import ComingSoon from "@/components/dashboard/ComingSoon";
import CommonTable, { type CommonTableColumn } from "@/components/dashboard/CommonTable";
import StatCard from "@/components/dashboard/StatCard";
import { ConfirmDialog } from "@/components/dashboard/ConfirmDialog";

const PAGE_LIMIT = 20;

type StatusFilter = CandidateProStatus | "all";

const STATUS_LABELS: Record<CandidateProStatus, string> = {
  not_submitted: "Not submitted",
  pending: "Pending",
  active: "Active",
  expired: "Expired",
  rejected: "Rejected",
  revoked: "Revoked",
};

const STATUS_BADGE_CLASS: Record<CandidateProStatus, string> = {
  not_submitted: "bg-secondary text-muted-foreground border-border/60",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  expired: "bg-secondary text-muted-foreground border-border/60",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
  revoked: "bg-rose-50 text-rose-700 border-rose-200",
};

const FILTERS: StatusFilter[] = ["all", "pending", "active", "expired", "rejected", "revoked", "not_submitted"];
const FILTER_LABELS: Record<StatusFilter, string> = { all: "All candidates", ...STATUS_LABELS };

function StatusBadge({ status }: { status: CandidateProStatus }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${STATUS_BADGE_CLASS[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

// Candidate detail + screenshot + the three review actions (Approve/Reject
// while pending, Revoke while active) -- fetched fresh on open rather than
// reused from the list row, since the list only carries summary fields.
function ReviewDetailModal({
  userId,
  onClose,
  onChanged,
}: {
  userId: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<CandidateProDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isActing, setIsActing] = useState(false);
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [isRevokeConfirmOpen, setIsRevokeConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setDetail(await getCandidateProDetail(userId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load this submission.");
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async () => {
    setIsActing(true);
    try {
      await approveCandidatePro(userId);
      toast.success(`${detail?.fullName || "Candidate"} is now Candidate Pro for a year.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to approve this submission.");
    } finally {
      setIsActing(false);
    }
  };

  const handleReject = async () => {
    setIsActing(true);
    try {
      await rejectCandidatePro(userId, rejectNote.trim());
      toast.success("Submission rejected. The candidate can resubmit any time.");
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to reject this submission.");
    } finally {
      setIsActing(false);
    }
  };

  const handleRevoke = async () => {
    setIsActing(true);
    try {
      await revokeCandidatePro(userId);
      toast.success("Pro status revoked.");
      setIsRevokeConfirmOpen(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Failed to revoke Pro status.");
    } finally {
      setIsActing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-border/60">
          <h3 className="font-bold text-lg text-foreground flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-500" /> Candidate Pro Submission
          </h3>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        {isLoading ? (
          <div className="p-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : error || !detail ? (
          <div className="p-6 text-sm text-rose-700 bg-rose-50 m-5 rounded-xl">{error || "Not found."}</div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-black text-foreground">{detail.fullName || detail.email}</div>
                <div className="text-sm text-muted-foreground">{detail.email}</div>
                {detail.phone && <div className="text-sm text-muted-foreground">{detail.phone}</div>}
              </div>
              <StatusBadge status={detail.computedStatus} />
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">Joined</div>
                <div className="font-semibold text-foreground">{formatDistanceToNow(new Date(detail.joinedAt), { addSuffix: true })}</div>
              </div>
              {detail.review && (
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">Submitted</div>
                  <div className="font-semibold text-foreground">{formatDistanceToNow(new Date(detail.review.submittedAt), { addSuffix: true })}</div>
                </div>
              )}
              {detail.proExpiresAt && (
                <div>
                  <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-1">
                    {detail.computedStatus === "active" ? "Pro until" : "Pro expired"}
                  </div>
                  <div className="font-semibold text-foreground">{format(new Date(detail.proExpiresAt), "d MMM yyyy")}</div>
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-muted-foreground mb-2">Screenshot</div>
              {detail.review ? (
                // eslint-disable-next-line @next/next/no-img-element -- an authenticated backend-served URL, not a Next-optimizable remote asset
                <img
                  src={detail.review.screenshotUrl}
                  alt="Play Store review screenshot"
                  className="w-full rounded-xl border border-border/60 max-h-80 object-contain bg-secondary/30"
                />
              ) : (
                <div className="flex items-center gap-2 text-sm text-muted-foreground p-4 rounded-xl bg-secondary/30">
                  <ImageOff className="w-4 h-4" /> No screenshot submitted yet.
                </div>
              )}
            </div>

            {detail.review?.status === "REJECTED" && detail.review.note && (
              <div className="text-sm bg-rose-50 text-rose-800 p-3 rounded-xl border border-rose-100">
                <strong>Rejection note:</strong> {detail.review.note}
              </div>
            )}

            {detail.computedStatus === "pending" && !showRejectForm && (
              <div className="flex gap-3">
                <button
                  onClick={handleApprove}
                  disabled={isActing}
                  className="flex-1 py-3 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  {isActing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve
                </button>
                <button
                  onClick={() => setShowRejectForm(true)}
                  disabled={isActing}
                  className="flex-1 py-3 rounded-xl bg-rose-50 text-rose-700 font-bold hover:bg-rose-100 transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  <XCircle className="w-4 h-4" /> Reject
                </button>
              </div>
            )}

            {detail.computedStatus === "pending" && showRejectForm && (
              <div className="space-y-3">
                <textarea
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  placeholder="Reason (shown to the candidate, optional)"
                  rows={3}
                  className="w-full px-4 py-3 rounded-xl bg-secondary/30 border-2 border-transparent focus:border-brand-blue focus:bg-white transition-all outline-none text-sm font-medium"
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowRejectForm(false)}
                    disabled={isActing}
                    className="flex-1 py-3 rounded-xl border border-border/60 text-foreground font-bold hover:bg-secondary transition-colors disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleReject}
                    disabled={isActing}
                    className="flex-1 py-3 rounded-xl bg-rose-600 text-white font-bold hover:bg-rose-700 transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    {isActing && <Loader2 className="w-4 h-4 animate-spin" />} Confirm Reject
                  </button>
                </div>
              </div>
            )}

            {detail.computedStatus === "active" && (
              <button
                onClick={() => setIsRevokeConfirmOpen(true)}
                disabled={isActing}
                className="w-full py-3 rounded-xl bg-rose-50 text-rose-700 font-bold hover:bg-rose-100 transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <ShieldOff className="w-4 h-4" /> Revoke Pro Status
              </button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={isRevokeConfirmOpen}
        title="Revoke Pro status?"
        message="This immediately removes the Pro badge, search priority, and premium templates. The candidate's review stays on file and they can submit a new screenshot any time."
        confirmLabel="Revoke"
        variant="danger"
        isConfirming={isActing}
        onConfirm={handleRevoke}
        onCancel={() => setIsRevokeConfirmOpen(false)}
      />
    </div>
  );
}

export default function AdminCandidateProPage() {
  const { user } = useAuth();

  const [rows, setRows] = useState<CandidateProListRow[]>([]);
  const [meta, setMeta] = useState<PaginatedMeta | null>(null);
  const [stats, setStats] = useState<CandidateProStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [page, setPage] = useState(1);
  const [detailUserId, setDetailUserId] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, filter]);

  const isModerator = user?.role === "admin" || user?.role === "sub_admin";

  const loadStats = useCallback(async () => {
    try {
      setStats(await getCandidateProStats());
    } catch {
      // the list + its own error state are the primary surface here
    }
  }, []);

  const loadRows = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await getCandidateProReviews({
        search: search || undefined,
        status: filter === "all" ? undefined : filter,
        page,
        limit: PAGE_LIMIT,
      });
      setRows(result.data);
      setMeta(result.meta);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load submissions.");
    } finally {
      setIsLoading(false);
    }
  }, [search, filter, page]);

  useEffect(() => {
    if (isModerator) loadStats();
  }, [isModerator, loadStats]);
  useEffect(() => {
    if (isModerator) loadRows();
  }, [isModerator, loadRows]);

  const refreshAll = useMemo(
    () => () => {
      loadRows();
      loadStats();
    },
    [loadRows, loadStats]
  );

  if (user && !isModerator) {
    return <ComingSoon title="Candidate Pro" />;
  }

  const columns: CommonTableColumn<CandidateProListRow>[] = [
    {
      key: "candidate",
      title: "Candidate",
      minWidth: 220,
      render: (_, row) => (
        <div>
          <div className="font-bold text-foreground">{row.fullName || row.email}</div>
          <div className="text-xs text-muted-foreground">{row.email}</div>
        </div>
      ),
    },
    {
      key: "submitted",
      title: "Submitted",
      minWidth: 140,
      render: (_, row) =>
        row.submittedAt ? (
          <span className="text-muted-foreground font-medium">{formatDistanceToNow(new Date(row.submittedAt), { addSuffix: true })}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "proUntil",
      title: "Pro until",
      minWidth: 120,
      render: (_, row) =>
        row.proExpiresAt ? (
          <span className="text-muted-foreground font-medium">{format(new Date(row.proExpiresAt), "d MMM yyyy")}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "status",
      title: "Status",
      minWidth: 120,
      render: (_, row) => <StatusBadge status={row.computedStatus} />,
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div>
        <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
          <Crown className="w-6 h-6 text-amber-500" /> Candidate Pro
        </h1>
        <p className="text-muted-foreground mt-1 text-sm font-medium">
          Review Play Store screenshots and approve, reject, or revoke Candidate Pro status.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard title="Submitted" value={stats ? String(stats.totalSubmitted) : "—"} icon={Users} color="bg-brand-blue/10 text-brand-blue" />
        <StatCard title="Pending review" value={stats ? String(stats.pending) : "—"} icon={Clock} color="bg-amber-50 text-amber-600" />
        <StatCard title="Active Pro" value={stats ? String(stats.active) : "—"} icon={CheckCircle2} color="bg-emerald-50 text-emerald-600" />
        <StatCard title="Revoked" value={stats ? String(stats.revoked) : "—"} icon={ShieldOff} color="bg-rose-50 text-rose-600" />
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wide transition-colors ${
              filter === f ? "bg-brand-blue text-white" : "bg-secondary text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            {FILTER_LABELS[f]}
          </button>
        ))}
      </div>

      {error && <div className="bg-red-50 text-red-800 text-sm p-4 rounded-2xl border border-red-100">{error}</div>}

      <CommonTable<CandidateProListRow, number>
        columns={columns}
        data={rows}
        rowKey={(r) => r.id}
        loading={isLoading}
        emptyMessage="No submissions match these filters."
        onRowClick={(row) => setDetailUserId(row.id)}
        search={{ value: searchInput, onChange: setSearchInput, placeholder: "Search by name, email or phone..." }}
        resetFilters={{
          onReset: () => {
            setSearchInput("");
            setFilter("all");
          },
          hasActiveFilters: !!searchInput || filter !== "all",
        }}
        pagination={
          meta
            ? { page: meta.page, totalPages: meta.totalPages, total: meta.total, limit: meta.limit, onPageChange: setPage }
            : undefined
        }
      />

      {detailUserId !== null && (
        <ReviewDetailModal userId={detailUserId} onClose={() => setDetailUserId(null)} onChanged={refreshAll} />
      )}
    </div>
  );
}
