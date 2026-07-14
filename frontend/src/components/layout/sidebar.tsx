"use client";
import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { 
  CaretDoubleLeft, 
  CaretDoubleRight, 
  ArrowsLeftRight,
  House, 
  Users, 
  Books, 
  GearSix, 
  SignOut,
  GraduationCap,
  Buildings,
  CalendarBlank,
  ChartBar,
  UserCircle,
  Sparkle,
  Compass
} from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/authStore";

interface SidebarProps {
  isCollapsed: boolean;
  setIsCollapsed: (value: boolean) => void;
}

export function Sidebar({ isCollapsed, setIsCollapsed }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, setActiveRole } = useAuthStore();

  // Admin Links
  const adminMenuItems = [
    { name: "Dashboard", href: "/admin", icon: House },
    { name: "Faculties", href: "/admin/faculties", icon: Buildings },
    { name: "Departments", href: "/admin/departments", icon: Books },
    { name: "Academic Calendar", href: "/admin/academic-calendar", icon: CalendarBlank },
    { name: "Users", href: "/admin/users", icon: Users },
  ];

  const hodMenuItems = [
    { name: "Dashboard", href: "/hod", icon: House },
    { name: "Courses", href: "/hod/courses", icon: Books },
    { name: "Users", href: "/hod/users", icon: Users },
  ];

  const lecturerMenuItems = [
    { name: "Dashboard", href: "/lecturer", icon: House },
    { name: "My Courses", href: "/lecturer/courses", icon: Books },
    { name: "Analytics", href: "/lecturer/analytics", icon: ChartBar },
  ];

  const studentMenuItems = [
    { name: "Dashboard", href: "/student", icon: House },
    { name: "My Courses", href: "/student/courses", icon: Books },
    { name: "Explore Courses", href: "/student/explore", icon: Compass },
    { name: "Analytics", href: "/student/analytics", icon: ChartBar },
    { name: "AI Tutor", href: "/student/ai-tutor", icon: Sparkle, isAI: true },
  ];

  const menuItems = user?.role === "admin" ? adminMenuItems : user?.role === "hod" ? hodMenuItems : user?.role === "lecturer" ? lecturerMenuItems : user?.role === "student" ? studentMenuItems : [];

  const bottomItems = [
    { name: "Profile", href: "/profile", icon: UserCircle },
    { name: "Settings", href: "/settings", icon: GearSix },
  ];

  return (
    <motion.aside
      initial={{ width: 280 }}
      animate={{ width: isCollapsed ? 80 : 280 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      className="h-full bg-white/60 dark:bg-black/60 backdrop-blur-2xl border-r border-slate-200 dark:border-slate-800 flex flex-col relative z-20 shadow-xl"
    >
      {/* Toggle Button */}
      <button 
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="absolute -right-4 top-8 w-8 h-8 rounded-full bg-white dark:bg-zinc-800 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center text-slate-500 hover:text-lasu-blue transition-colors z-30"
      >
        {isCollapsed ? <CaretDoubleRight weight="bold" size={14} /> : <CaretDoubleLeft weight="bold" size={14} />}
      </button>

      {/* Logo Area */}
      <div className="h-20 flex items-center px-6 border-b border-slate-100 dark:border-slate-800/50">
        <div className="flex items-center gap-3 overflow-hidden whitespace-nowrap">
          <div className="w-10 h-10 min-w-[40px] flex items-center justify-center rounded-xl bg-lasu-gradient text-white shadow-md shadow-lasu-blue/20">
            <GraduationCap weight="duotone" size={24} />
          </div>
          {!isCollapsed && (
            <motion.span 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.1 }}
              className="font-display font-bold text-xl tracking-tight text-lasu-navy dark:text-white"
            >
              AMS.
            </motion.span>
          )}
        </div>
      </div>

      {/* Main Menu */}
      <nav className="flex-1 overflow-y-auto py-6 px-4 flex flex-col gap-2">
        {menuItems.map((item, index) => {
          const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
          const isAI = (item as any).isAI;
          return (
            <Link
              key={index}
              href={item.href}
              className={cn(
                "flex items-center gap-4 px-3 py-3 rounded-xl transition-all duration-200 group w-full",
                isAI
                  ? isActive
                    ? "bg-lasu-gradient text-white font-semibold shadow-md shadow-lasu-blue/20"
                    : "bg-lasu-blue/10 text-lasu-blue hover:bg-lasu-blue/20 font-semibold"
                  : isActive 
                    ? "bg-lasu-blue/10 text-lasu-blue font-semibold" 
                    : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-lasu-navy dark:hover:text-white"
              )}
              title={isCollapsed ? item.name : undefined}
            >
              <item.icon size={22} weight={isActive || isAI ? "fill" : "duotone"} className="min-w-[22px]" />
              {!isCollapsed && (
                <span className="whitespace-nowrap overflow-hidden text-sm">
                  {item.name}
                </span>
              )}
              {!isCollapsed && isAI && (
                <span className="ml-auto text-[10px] font-bold tracking-widest uppercase px-1.5 py-0.5 bg-white/30 dark:bg-white/10 rounded-full">New</span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Menu */}
      <div className="p-4 border-t border-slate-100 dark:border-slate-800/50 flex flex-col gap-2">
        {user?.roles && user.roles.length > 1 && (
          <div className="mb-2">
            {!isCollapsed ? (
              <select 
                value={user.role} 
                onChange={(e) => {
                  const newRole = e.target.value;
                  setActiveRole(newRole);
                  router.push(`/${newRole}`);
                }}
                className="w-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl px-3 py-2.5 text-sm font-semibold outline-none border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                {user.roles.map(r => {
                  const formatRole = (role: string) => role.toLowerCase() === "hod" ? "HOD" : role.charAt(0).toUpperCase() + role.slice(1);
                  return (
                    <option key={r} value={r} className="bg-white dark:bg-slate-900">
                      {formatRole(r)} Portal
                    </option>
                  );
                })}
              </select>
            ) : (
              <div 
                className="flex items-center justify-center w-full bg-slate-100 dark:bg-slate-800 text-lasu-blue rounded-xl py-3 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                title="You have multiple roles. Expand sidebar to switch."
                onClick={() => setIsCollapsed(false)}
              >
                <ArrowsLeftRight size={20} weight="bold" />
              </div>
            )}
          </div>
        )}

        {bottomItems.map((item, index) => (
          <Link
            key={index}
            href={item.href}
            className="flex items-center gap-4 px-3 py-3 rounded-xl transition-all duration-200 group w-full text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-lasu-navy dark:hover:text-white"
            title={isCollapsed ? item.name : undefined}
          >
            <item.icon size={22} weight="duotone" className="min-w-[22px]" />
            {!isCollapsed && (
              <span className="whitespace-nowrap overflow-hidden text-sm font-medium">
                {item.name}
              </span>
            )}
          </Link>
        ))}

        <button 
          onClick={() => logout()}
          className="flex items-center gap-4 px-3 py-3 rounded-xl transition-all duration-200 group w-full text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10" 
          title={isCollapsed ? "Logout" : undefined}
        >
          <SignOut size={22} weight="duotone" className="min-w-[22px]" />
          {!isCollapsed && (
            <span className="whitespace-nowrap overflow-hidden text-sm font-medium">
              Logout
            </span>
          )}
        </button>
      </div>
    </motion.aside>
  );
}
