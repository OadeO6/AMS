"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { House, BookOpen, ListChecks, Users, ChartLineUp, ChartBar, CalendarCheck, Sparkle } from "@phosphor-icons/react/dist/ssr";

export function CourseSubnav({ courseId }: { courseId: string }) {
  const pathname = usePathname();

  const links = [
    { name: "Overview", href: `/lecturer/courses/${courseId}`, icon: House, exact: true },
    { name: "Students", href: `/lecturer/courses/${courseId}/students`, icon: Users },
    { name: "Class Session", href: `/lecturer/courses/${courseId}/sessions`, icon: CalendarCheck },
    { name: "Materials", href: `/lecturer/courses/${courseId}/materials`, icon: BookOpen },
    { name: "Tasks", href: `/lecturer/courses/${courseId}/tasks`, icon: ListChecks },
    { name: "Gradebook", href: `/lecturer/courses/${courseId}/gradebook`, icon: ChartLineUp },
    { name: "Analytics", href: `/lecturer/courses/${courseId}/analytics`, icon: ChartBar },
    { name: "AI Tutor", href: `/lecturer/courses/${courseId}/ai-tutor`, icon: Sparkle, isAI: true },
  ];


  return (
    <div className="flex items-center gap-1 bg-white/40 dark:bg-black/40 backdrop-blur-md p-1 rounded-xl border border-slate-200/50 dark:border-slate-800/50 overflow-x-auto w-fit">
      {links.map((link) => {
        const isActive = link.exact 
          ? pathname === link.href 
          : pathname.startsWith(link.href);
        const isAI = (link as any).isAI;

        return (
          <Link
            key={link.name}
            href={link.href}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap",
              isAI
                ? isActive
                  ? "bg-lasu-gradient text-white shadow-sm shadow-lasu-blue/30"
                  : "text-lasu-blue bg-lasu-blue/10 hover:bg-lasu-blue/20"
                : isActive 
                  ? "bg-white dark:bg-slate-900 text-lasu-blue shadow-sm" 
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/50 dark:hover:bg-slate-800/50"
            )}
          >
            <link.icon size={18} weight={isActive || isAI ? "fill" : "duotone"} />
            {link.name}
          </Link>
        );
      })}
    </div>
  );
}

