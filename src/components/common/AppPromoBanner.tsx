"use client";

import { useState, useEffect } from "react";
import { X } from "lucide-react";
import { contactLinks } from "@/data/socialLinks";
import { getSocialLinks } from "@/lib/api";
import PlayStoreBadge from "@/components/common/PlayStoreBadge";

// Permanent, not per-session -- this is a one-time "we just launched the
// app" announcement, not a recurring nag. A visitor who's already seen or
// dismissed it never sees it again on this browser.
const DISMISSED_KEY = "appPromoDismissed";
const SHOW_DELAY_MS = 1500;

// Android's system WebView marks its user agent with a bare "wv" token
// (e.g. "Mozilla/5.0 (Linux; Android 14; ... Build/...; wv) ...") -- an
// OS-level marker set by WebView itself, not by whichever no-code wrapper
// built the Android app, so this works regardless of which one is in use.
// Telling a visitor to "download our app" while they're already inside it
// would be a dead giveaway bug, so this banner never shows there.
function isLikelyInAppWebView(): boolean {
  if (typeof navigator === "undefined") return false;
  return /\bwv\)/.test(navigator.userAgent);
}

// A small corner banner, not a full-screen modal -- a first version used a
// fixed inset-0 backdrop to dismiss on an outside click, and that backdrop
// sat on top of the entire page (confirmed live: it visibly blocked mouse-
// wheel scrolling behind it, which read as "the site is broken," not "there
// is an app"). This version never covers more than its own small card, so
// the rest of the page stays fully scrollable and clickable the whole time
// it's showing.
export default function AppPromoBanner() {
  const [open, setOpen] = useState(false);
  const [androidHref, setAndroidHref] = useState(contactLinks.androidApp);

  useEffect(() => {
    if (isLikelyInAppWebView()) return;
    try {
      if (localStorage.getItem(DISMISSED_KEY) === "1") return;
    } catch {
      // Private-mode/blocked storage -- fine to just show it once, it
      // simply can't remember being dismissed on this particular visit.
    }
    const t = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    getSocialLinks()
      .then((links) => {
        if (links.androidApp) setAndroidHref(links.androidApp);
      })
      .catch(() => {});
  }, []);

  const dismiss = () => {
    setOpen(false);
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Nothing more to do -- it'll just show again next visit.
    }
  };

  if (!open) return null;

  return (
    // bottom-20 (not bottom-4) on mobile -- MobileBottomNav is its own
    // fixed bar there (h-14 plus a safe-area inset), so a small bottom
    // offset would sit right on top of it. md: matches MobileBottomNav's
    // own md:hidden breakpoint exactly, not sm:, so there's no gap width
    // where both this and that bar disagree about whether it's showing.
    <div className="fixed bottom-20 left-4 right-4 md:left-auto md:right-6 md:bottom-6 md:w-80 z-50 animate-in slide-in-from-bottom-4 fade-in duration-300">
      <div className="relative bg-white rounded-2xl shadow-2xl border border-border/60 p-4">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-foreground text-background flex items-center justify-center shadow-md hover:bg-rose-600 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-3 mb-3">
          <div className="w-11 h-11 rounded-xl bg-brand-blue-muted flex items-center justify-center shrink-0 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static public asset, not worth Next's remote-image pipeline */}
            <img src="/logo-icon.png" alt="" className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black text-foreground">Our app is here!</p>
            <p className="text-xs text-muted-foreground mt-0.5 leading-snug">Browse & apply to jobs even faster.</p>
          </div>
        </div>

        <PlayStoreBadge href={androidHref} className="w-full justify-center" />
      </div>
    </div>
  );
}
