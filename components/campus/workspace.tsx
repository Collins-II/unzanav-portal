"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { ArrowUpRight, BookOpen, Building2, CalendarDays, ChevronRight, ClipboardList, GraduationCap, LayoutDashboard, LogOut, Mail, Megaphone, Menu, Search, Settings2, ShieldCheck, Users } from "lucide-react";
import BrandLogo from "@/components/brand-logo";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { StaffSession } from "@/lib/server/auth";

const groups = [
  { title: "Workspace", items: [
    { label: "Overview", href: "/", icon: LayoutDashboard },
    { label: "Registration review", href: "/admissions", icon: ClipboardList, admin: true },
    { label: "Student directory", href: "/?section=students", icon: Users },
  ] },
  { title: "Teaching & learning", items: [
    { label: "Schools", href: "/?section=departments", icon: Building2 },
    { label: "Study programmes", href: "/?section=programmes", icon: GraduationCap },
    { label: "Courses", href: "/?section=courses", icon: BookOpen },
    { label: "Timetable", href: "/?section=timetable", icon: CalendarDays },
    { label: "Quizzes & examinations", href: "/assessments", icon: ClipboardList },
    { label: "Academic records", href: "/academic-records", icon: GraduationCap, admin: true },
  ] },
  { title: "Campus operations", items: [
    { label: "Rooms & locations", href: "/?section=rooms", icon: Building2 },
    { label: "Room bookings", href: "/?section=bookings", icon: CalendarDays },
    { label: "Announcements", href: "/?section=announcements", icon: Megaphone },
    { label: "Lecturer messages", href: "/messages", icon: Mail },
    { label: "Learning & sponsorships", href: "/campus-content", icon: BookOpen, admin: true },
    { label: "Campus sponsors", href: "/employers", icon: Building2, admin: true },
  ] },
  { title: "Administration", items: [
    { label: "Staff & lecturer access", href: "/staff", icon: Users, admin: true },
    { label: "Account & settings", href: "/admin/settings", icon: Settings2 },
  ] },
];

export function CampusWorkspace({ children, account, activeHref = "/", title }: {
  children: React.ReactNode; account: StaffSession; activeHref?: string; title: string;
}) {
  const pathname = usePathname();
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const links = groups.flatMap((group) => group.items).filter((item) => !("admin" in item && item.admin) || account.role === "admin");
  const matches = links.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const initials = account.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const navigation = <>
    <Link href="/" className="central-brand" onClick={() => setMobile(false)}><BrandLogo inverse /></Link>
    <div className="central-workspace-label"><ShieldCheck size={14} /> Central administration</div>
    <nav aria-label="University administration" className="central-navigation">
      {groups.map((group) => {
        const items = group.items.filter((item) => !("admin" in item && item.admin) || account.role === "admin");
        return <div className="central-nav-group" key={group.title}><h2>{group.title}</h2>
          {items.map(({ label, href, icon: Icon }) => <Link key={href} href={href} onClick={() => setMobile(false)}
            aria-current={href === activeHref ? "page" : undefined} className={`central-nav-link ${href === activeHref ? "is-active" : ""}`}>
            <Icon size={18} /><span>{label}</span>{href === activeHref && <ChevronRight size={14} />}
          </Link>)}
        </div>;
      })}
    </nav>
    <div className="central-sidebar-footer">
      <a href={process.env.NEXT_PUBLIC_CLIENT_URL || "http://localhost:3000"} target="_blank" rel="noreferrer" className="central-student-link">Open student application <ArrowUpRight size={16} /></a>
      <div className="central-profile"><span className="central-avatar">{initials}</span><div><strong>{account.name}</strong><small>{account.role === "admin" ? "Administrator" : "Campus staff"}</small></div>
        <button type="button" className="icon-button" aria-label="Sign out" onClick={() => void signOut({ callbackUrl: "/login" })}><LogOut size={18} /></button>
      </div>
    </div>
  </>;
  return <div className="dealer-app unza-app">
    <a className="central-skip" href="#main-content">Skip to main content</a>
    <aside className="central-sidebar" aria-label="Workspace navigation">{navigation}</aside>
    <Dialog open={mobile} onOpenChange={setMobile}>
      <DialogContent className="central-mobile-nav" onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
        <DialogTitle className="sr-only">University navigation</DialogTitle>
        <DialogDescription className="sr-only">Choose a university administration workspace.</DialogDescription>
        {navigation}
      </DialogContent>
    </Dialog>
    <div className="central-workspace">
      <header className="central-topbar">
        <div className="central-breadcrumb"><button ref={trigger} type="button" className="icon-button central-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={21} /></button><span>UNZA Central</span><ChevronRight size={14} /><strong>{title}</strong></div>
        <div className="central-topbar-actions">
          <div className="central-module-search"><Search size={16} /><input type="search" aria-label="Find a workspace" placeholder="Find a workspace..." value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setSearch(""); }} />
            {search && <div className="central-search-results"><p>Workspaces</p>{matches.length ? matches.map((item) => <Link href={item.href} key={item.href} onClick={() => setSearch("")}>{item.label}<ChevronRight size={14} /></Link>) : <p>No matching workspaces.</p>}</div>}
          </div>
          <span className="central-role"><ShieldCheck size={14} />{account.role === "admin" ? "Administrator" : "Staff"}</span>
          <Link href="/admin/settings" className="central-avatar" aria-label="Account settings">{initials}</Link>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="dealer-main central-main" key={pathname}>{children}</main>
      <footer className="central-footer"><span>University of Zambia <span aria-hidden="true">/</span> Central administration</span><span>Africa/Lusaka · Authorized staff access</span></footer>
    </div>
  </div>;
}
