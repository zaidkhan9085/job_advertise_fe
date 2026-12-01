"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import { Crown, ExternalLink, Upload, X, Check, CheckCircle2, Clock, XCircle, ShieldCheck, Sparkles, Target } from "lucide-react";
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return selected ? URL.createObjectURL(selected) : null;
    });
    setFile(selected);
  };

  const handleRemoveFile = () => {
    handleFileChange(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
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
        <p className="text-muted-foreground mt-1">One simple step gets you a year of Pro.</p>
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

          {/* Both steps shown together from the start, not revealed one at a
              time -- a short, all-at-once checklist reads as an easy couple
              of taps rather than a multi-stage wizard. The numbered/checked
              circle is the only thing that changes as each step is done. */}
          <div className="flex items-start gap-3">
            <div
              className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold mt-0.5 ${
                hasOpenedStore ? "bg-emerald-100 text-emerald-700" : "bg-brand-blue-muted text-brand-blue"
              }`}
            >
              {hasOpenedStore ? <Check className="w-3.5 h-3.5" /> : "1"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground mb-2">Open our Play Store page</p>
              <button
                type="button"
                onClick={handleOpenStore}
                className={buttonClass({ variant: hasOpenedStore ? "outline" : "primary" })}
              >
                <ExternalLink className="w-4 h-4" /> Open Play Store
              </button>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div
              className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold mt-0.5 ${
                file ? "bg-emerald-100 text-emerald-700" : "bg-brand-blue-muted text-brand-blue"
              }`}
            >
              {file ? <Check className="w-3.5 h-3.5" /> : "2"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground mb-2">Upload a screenshot</p>
              {preview ? (
                <div className="relative inline-block">
                  <button type="button" onClick={() => fileInputRef.current?.click()} title="Choose a different screenshot">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a transient local object URL, not a remote image Next's optimizer should handle */}
                    <img src={preview} alt="Screenshot preview" className="max-h-56 rounded-xl border border-border/60" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    title="Remove screenshot"
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-foreground text-background flex items-center justify-center shadow-md hover:bg-rose-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex flex-col items-center justify-center gap-2 border-2 border-dashed border-border rounded-2xl p-6 hover:border-brand-blue/40 transition-colors"
                >
                  <Upload className="w-6 h-6 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Tap to choose a screenshot</span>
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>

          {file && (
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
