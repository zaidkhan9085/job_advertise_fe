import AndroidIcon from "@/components/icons/AndroidIcon";

// Same official "Get it on Google Play" badge treatment the sister site's
// AppStoreBadges.tsx already uses (black rounded pill, real 4-color Play
// triangle, two-line label) -- built here as its own small reusable piece
// since both the Footer and the new app-download popup need it.
export default function PlayStoreBadge({
  href,
  className = "",
}: {
  href: string;
  className?: string;
}) {
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Get thejobs4u on Google Play"
      className={`inline-flex items-center gap-2.5 rounded-xl bg-black px-4 py-2.5 text-white shadow-lg transition-transform hover:scale-105 active:scale-95 ${className}`}
    >
      <AndroidIcon className="w-6 h-6 shrink-0" />
      <span className="flex flex-col leading-tight text-left">
        <span className="text-[9px] uppercase tracking-wide opacity-70">Get it on</span>
        <span className="text-sm font-semibold">Google Play</span>
      </span>
    </a>
  );
}
