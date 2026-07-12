"use client";
import React, { use } from "react";
import Link from "next/link";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import { CourseSubnav } from "@/components/lecturer/course-subnav";

export default function LecturerCourseLayout({ children, params }: { children: React.ReactNode, params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <Link href="/lecturer/courses" className="p-2 bg-white/40 dark:bg-black/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 hover:bg-white dark:hover:bg-slate-900 transition-colors text-slate-500">
          <CaretLeft size={20} weight="bold" />
        </Link>
        <div>
          <h1 className="text-2xl font-display font-bold text-lasu-navy dark:text-white">Course Workspace</h1>
        </div>
      </div>

      <CourseSubnav courseId={courseId} />

      <div className="pt-2">
        {children}
      </div>
    </div>
  );
}
