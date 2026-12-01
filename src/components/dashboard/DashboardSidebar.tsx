"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Briefcase,
  LayoutDashboard,
  Users,
  Settings,
  Building,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Search,
  PlayCircle,
  Flag,
  FileText,
  ScanText,
  Crown,
  MessageSquareQuote,
  CreditCard,
  Megaphone,
  LifeBuoy,
  X,
} from "lucide-react";

import Logo from "@/components/common/Logo";
import { useSidebar } from "@/context/SidebarContext";
import { useAuth } from "@/context/AuthContext";
import { useSupportUnreadCount } from "@/hooks/useSupportUnreadCount";
import type { BackendRole } from "@/lib/api";

interface SidebarLink {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  // Live unread-count pill -- only the admin/sub_admin "Support" link uses
  // this today (see useSupportUnreadCount), not a static per-link number.
  showBadge?: boolean;
}

const LINKS_BY_ROLE: Record<BackendRole, SidebarLink[]> = {
  admin: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "Search Candidates", href: "/dashboard/search-candidates", icon: Search },
    { label: "Employers", href: "/dashboard/admin/employers", icon: Building },
    { label: "Pending Jobs", href: "/dashboard/admin/jobs", icon: Briefcase },
    { label: "All Jobs", href: "/dashboard/admin/all-jobs", icon: ShieldCheck },
    { label: "All Applicants", href: "/dashboard/admin/all-applicants", icon: Users },
    { label: "Candidate Pro", href: "/dashboard/admin/candidate-pro", icon: Crown },
    { label: "Reports", href: "/dashboard/admin/reports", icon: Flag },
    { label: "Support", href: "/dashboard/admin/support", icon: LifeBuoy, showBadge: true },
    { label: "AI Scans", href: "/dashboard/admin/ai-scans", icon: ScanText },
    { label: "Testimonials", href: "/dashboard/admin/testimonials", icon: MessageSquareQuote },
    { label: "Announcements", href: "/dashboard/admin/announcements", icon: Megaphone },
    { label: "Subscriptions", href: "/dashboard/admin/subscriptions", icon: CreditCard },
    { label: "Settings", href: "/dashboard/admin/settings", icon: Settings },
  ],
  employer: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "Manage Jobs", href: "/dashboard/jobs", icon: Briefcase },
    { label: "Search Candidates", href: "/dashboard/search-candidates", icon: Search },
    { label: "Stories", href: "/dashboard/stories", icon: PlayCircle },
    { label: "Contact Leads", href: "/dashboard/jobs?tab=leads", icon: Users },
    { label: "Company Profile", href: "/dashboard/profile", icon: Building },
    { label: "Plans & Billing", href: "/dashboard/billing", icon: CreditCard },
    { label: "Support", href: "/contact", icon: LifeBuoy },
  ],
  // sub_admin has no dedicated nav yet — it's promoted from Employer and
  // gains moderation permissions, not a distinct dashboard (see [[api.ts]]).
  sub_admin: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "Manage Jobs", href: "/dashboard/jobs", icon: Briefcase },
    { label: "Search Candidates", href: "/dashboard/search-candidates", icon: Search },
    { label: "Pending Jobs", href: "/dashboard/admin/jobs", icon: ShieldCheck },
    { label: "All Jobs", href: "/dashboard/admin/all-jobs", icon: ShieldCheck },
    { label: "All Applicants", href: "/dashboard/admin/all-applicants", icon: Users },
    { label: "Candidate Pro", href: "/dashboard/admin/candidate-pro", icon: Crown },
    { label: "Reports", href: "/dashboard/admin/reports", icon: Flag },
    { label: "Support", href: "/dashboard/admin/support", icon: LifeBuoy, showBadge: true },
    { label: "Testimonials", href: "/dashboard/admin/testimonials", icon: MessageSquareQuote },
    { label: "Subscriptions", href: "/dashboard/admin/subscriptions", icon: CreditCard },
    { label: "Settings", href: "/dashboard/admin/settings", icon: Settings },
  ],
  candidate: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "My Profile", href: "/dashboard/my-profile", icon: Users },
    { label: "Browse Jobs", href: "/jobs", icon: Search },
    { label: "My Applications", href: "/dashboard/applications", icon: Briefcase },
    { label: "My Resume", href: "/resume-builder", icon: FileText },
    { label: "Support", href: "/contact", icon: LifeBuoy },
  ],
};

const ROLE_SECTION_LABEL: Record<BackendRole, string> = {
  admin: "Admin",
  employer: "Recruiter",
  sub_admin: "Recruiter",
  candidate: "Candidate",
};

// The nav-links list + support box, shared verbatim between the desktop
// rail and the mobile drawer -- only the outer chrome around this (fixed
// rail vs full-width slide-in panel) differs, so the role-based link data
// and its rendering stay defined once here instead of duplicated per layout.
function SidebarNavContent({
  links,
  role,
  pathname,
  isCollapsed,
  onLinkClick,
  supportUnreadCount,
}: {
  links: SidebarLink[];
  role: BackendRole;
  pathname: string;
  isCollapsed: boolean;
  onLinkClick?: () => void;
  supportUnreadCount: number;
}) {
  return (
    <>
      <nav className={`flex-1 overflow-y-auto py-6 space-y-1 transition-all duration-300 ${isCollapsed ? "px-2" : "px-4"}`}>
        {!isCollapsed && (
          <div className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.2em] px-3 mb-4 opacity-60 flex items-center gap-1.5">
            {role === "admin" && <ShieldCheck className="w-3 h-3" />}
            {ROLE_SECTION_LABEL[role]}
          </div>
        )}

        {links.map((link, index) => {
          const isActive = pathname === link.href;
          const Icon = link.icon;
          const badgeCount = link.showBadge ? supportUnreadCount : 0;

          return (
            <Link
              key={`${link.href}-${index}`}
              href={link.href}
              onClick={onLinkClick}
              title={isCollapsed ? link.label : ""}
              className={`flex items-center gap-3 py-3 rounded-xl text-sm font-bold transition-all relative group ${
                isCollapsed ? "px-0 justify-center" : "px-4"
              } ${
                isActive
                  ? "bg-brand-blue/10 text-brand-blue"
                  : "text-foreground/70 hover:bg-secondary hover:text-foreground"
              }`}
            >
              <span className="relative shrink-0">
                <Icon className={`w-5 h-5 ${isActive ? "text-brand-blue" : "text-muted-foreground group-hover:text-foreground"}`} />
                {isCollapsed && badgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[14px] h-3.5 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold leading-[14px] text-center ring-2 ring-white">
                    {badgeCount > 9 ? "9+" : badgeCount}
                  </span>
                )}
              </span>
              {!isCollapsed && (
                <span className="flex-1 flex items-center justify-between gap-2 whitespace-nowrap transition-opacity duration-300">
                  {link.label}
                  {badgeCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-[18px] text-center">
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  )}
                </span>
              )}
              {isActive && !isCollapsed && !badgeCount && (
                <div className="absolute right-2 w-1.5 h-1.5 rounded-full bg-brand-blue" />
              )}
            </Link>
          );
        })}
      </nav>

    </>
  );
}

export default function DashboardSidebar() {
  const pathname = usePathname();
  const { isCollapsed, toggleSidebar, isMobileOpen, closeMobileSidebar } = useSidebar();
  const { user } = useAuth();

  const role = user?.role ?? "candidate";
  const sidebarLinks = LINKS_BY_ROLE[role];
  const supportUnreadCount = useSupportUnreadCount();

  // Same body-scroll-lock pattern as MobileNav.tsx/ApplyDialog.tsx -- the
  // mobile drawer below is a fixed-position overlay, so the page behind it
  // shouldn't keep scrolling while it's open.
  useEffect(() => {
    if (isMobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileOpen]);

  return (
    <>
      <aside
        className={`bg-white border-r border-border/60 hidden md:flex flex-col h-full shrink-0 transition-all duration-300 relative ${
          isCollapsed ? "w-20" : "w-72"
        }`}
      >
        {/* Toggle Button */}
        <button
          onClick={toggleSidebar}
          className="absolute -right-3 top-20 w-6 h-6 bg-white border border-border/60 rounded-full flex items-center justify-center hover:bg-brand-blue hover:text-white transition-all shadow-sm z-50 text-muted-foreground"
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>

        {/* Logo Section */}
        <div className={`h-16 flex items-center border-b border-border/60 shrink-0 transition-all duration-300 ${
          isCollapsed ? "px-0 justify-center" : "px-6"
        }`}>
          <Link href="/" className="flex items-center gap-2" title="Back to the main site">
            <Logo size="md" showText={!isCollapsed} />
          </Link>
        </div>

        <SidebarNavContent links={sidebarLinks} role={role} pathname={pathname} isCollapsed={isCollapsed} supportUnreadCount={supportUnreadCount} />
      </aside>

      {/* Mobile drawer -- same proven pattern as components/layout/MobileNav.tsx
          (fixed backdrop + slide-in panel), since DashboardSidebar is fully
          hidden below md and had no mobile equivalent before this. */}
      {isMobileOpen && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-brand-blue/30 backdrop-blur-md md:hidden animate-in fade-in-0 duration-300"
            onClick={closeMobileSidebar}
          />
          <div className="fixed inset-y-0 left-0 z-[70] w-full max-w-[300px] bg-white shadow-2xl flex flex-col md:hidden animate-in slide-in-from-left duration-300">
            <div className="h-16 flex items-center justify-between border-b border-border/60 shrink-0 px-4">
              <Link href="/" onClick={closeMobileSidebar} className="flex items-center gap-2" title="Back to the main site">
                <Logo size="md" />
              </Link>
              <button
                onClick={closeMobileSidebar}
                className="p-2 -mr-2 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <SidebarNavContent
              links={sidebarLinks}
              role={role}
              pathname={pathname}
              isCollapsed={false}
              onLinkClick={closeMobileSidebar}
              supportUnreadCount={supportUnreadCount}
            />
          </div>
        </>
      )}
    </>
  );
}
