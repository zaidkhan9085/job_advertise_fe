"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Crown, ExternalLink, Upload, CheckCircle2, Clock, XCircle, ShieldCheck, Sparkles, Target } from "lucide-react";
import { getMyCandidateProStatus, submitCandidateProClaim, ApiError, type MyCandidateProStatus } from "@/lib/api";
import { compressForScan } from "@/lib/compressImage";
import { buttonClass } from "@/lib/ui";

// Not actually verifiable server-side -- there's no way to confirm an
// external store review happened. The screenshot + a human admin's
// judgment IS the verification, by design, same honest limitation the
// reference implementation we modeled this on has. This link opening (and
// the session-only "I've done this" flag below) is purely a UI nudge
// through the flow, not a security boundary.
const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.thejobs4u.app";
const STORE_OPENED_KEY = "candidateProStoreOpened";

const BENEFITS = [
  { icon: ShieldCheck, title: "Verified Pro badge", desc: "A badge on your profile, visible to every recruiter." },
  { icon: Target, title: "Recruiter search visibility", desc: "Your profile shows near the top of employer candidate search." },
  { icon: Sparkles, title: "Premium Resume Builder", desc: "Unlock the Sidebar, Executive and Timeline templates." },
  { icon: CheckCircle2, title: "Highlighted applications", desc: "Your job applications stand out to employers." },
];

function formatExpiry(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

export default function CandidateProPage() {
  const [status, setStatus] = useState<MyCandidateProStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasOpenedStore, setHasOpenedStore] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await getMyCandidateProStatus());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't load your Candidate Pro status.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    setHasOpenedStore(typeof window !== "undefined" && sessionStorage.getItem(STORE_OPENED_KEY) === "1");
  }, [load]);

  const handleOpenStore = () => {
    window.open(PLAY_STORE_URL, "_blank", "noopener,noreferrer");
    sessionStorage.setItem(STORE_OPENED_KEY, "1");
    setHasOpenedStore(true);
  };

  const handleFileChange = (selected: File | null) => {
    setFile(selected);
    setPreview(selected ? URL.createObjectURL(selected) : null);
  };

  const handleSubmit = async () => {
    if (!file) return;
    setIsSubmitting(true);
    try {
      const compressed = await compressForScan(file);
      await submitCandidateProClaim(compressed);
      toast.success("Submitted! We'll review it and let you know.");
      setFile(null);
      setPreview(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't submit your screenshot.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || !status) return null;

  const needsAction =
    status.status === "not_submitted" ||
    status.status === "rejected" ||
    status.status === "expired" ||
    status.status === "revoked";

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in fade-in duration-500">
      <div className="text-center">
        <div className="w-14 h-14 rounded-2xl bg-amber-400/15 flex items-center justify-center mx-auto mb-3">
          <Crown className="w-7 h-7 text-amber-600" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Candidate Pro</h1>
        <p className="text-muted-foreground mt-1">One year of Pro. Five benefits. Just one review.</p>
      </div>

      <div className="bg-white rounded-2xl border border-border/60 shadow-[var(--shadow-card)] p-6">
        <div className="grid sm:grid-cols-2 gap-5">
          {BENEFITS.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-brand-blue-muted flex items-center justify-center shrink-0">
                <Icon className="w-4.5 h-4.5 text-brand-blue" />
              </div>
              <div>
                <p className="font-semibold text-sm text-foreground">{title}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {status.status === "active" && status.proExpiresAt && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
          <p className="font-bold text-emerald-900">You&apos;re a Pro member</p>
          <p className="text-sm text-emerald-800 mt-1">
            All benefits are active until {formatExpiry(status.proExpiresAt)}.
          </p>
        </div>
      )}

      {status.status === "pending" && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center">
          <Clock className="w-8 h-8 text-amber-600 mx-auto mb-2" />
          <p className="font-bold text-amber-900">Awaiting approval</p>
          <p className="text-sm text-amber-800 mt-1">We&apos;re reviewing your submission -- this usually doesn&apos;t take long.</p>
        </div>
      )}

      {needsAction && (
        <div className="bg-white rounded-2xl border border-border/60 shadow-[var(--shadow-card)] p-6 space-y-5">
          {status.status === "rejected" && status.note && (
            <div className="flex items-start gap-2.5 bg-red-50 text-red-800 text-sm p-3 rounded-lg border border-red-100">
              <XCircle className="w-4.5 h-4.5 shrink-0 mt-px" />
              <span>
                <strong>Not approved:</strong> {status.note} -- you can submit a new screenshot below.
              </span>
            </div>
          )}

          <div>
            <p className="text-sm font-semibold text-foreground mb-2">Step 1: Rate the app</p>
            <button
              type="button"
              onClick={handleOpenStore}
              className={buttonClass({ variant: hasOpenedStore ? "outline" : "primary" })}
            >
              <ExternalLink className="w-4 h-4" /> Open Play Store &amp; leave a review
            </button>
          </div>

          {hasOpenedStore && (
            <div className="animate-in fade-in duration-300">
              <p className="text-sm font-semibold text-foreground mb-2">Step 2: Upload a screenshot of your review</p>
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-border rounded-2xl p-6 cursor-pointer hover:border-brand-blue/40 transition-colors">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a transient local object URL, not a remote image Next's optimizer should handle
                  <img src={preview} alt="Screenshot preview" className="max-h-56 rounded-lg" />
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Tap to choose a screenshot</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          )}

          {hasOpenedStore && file && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting}
              className={buttonClass({ variant: "primary", fullWidth: true })}
            >
              {isSubmitting ? "Submitting..." : "Submit for Approval"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
