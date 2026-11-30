import { Crown } from "lucide-react";

// Same pill idiom as TemplatePicker.tsx's "ATS" badge (text-[8px],
// px-1.5 py-0.5, rounded-full, font-black, tracking-wider) -- amber instead
// of emerald so it reads as a distinct, premium signal wherever it shows up:
// ATS search results, the employer applicants list, and the candidate's own
// profile.
export default function ProBadge({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[8px] px-1.5 py-0.5 rounded-full font-black tracking-wider bg-amber-100 text-amber-700 shrink-0 ${className}`}
    >
      <Crown className="w-2.5 h-2.5" /> PRO
    </span>
  );
}
