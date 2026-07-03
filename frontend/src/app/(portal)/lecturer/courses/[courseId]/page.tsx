"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Users, BookOpen, CheckCircle } from "@phosphor-icons/react/dist/ssr";

export default function CourseOverviewPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [course, setCourse] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCourse = async () => {
      try {
        const { data } = await api.get(`/lecturer/courses/${courseId}`);
        setCourse(data.course || data);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchCourse();
  }, [courseId]);

  if (loading) return <div className="p-8 text-center text-slate-500">Loading overview...</div>;
  if (!course) return <div className="p-8 text-center text-red-500">Course not found.</div>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <div className="md:col-span-2 flex flex-col gap-6">
        <SpatialCard className="p-8 bg-lasu-gradient text-white">
          <h2 className="text-3xl font-display font-bold mb-2">{course.title}</h2>
          <p className="opacity-80">Course Code: {course.code} • Level {course.level}</p>
        </SpatialCard>

        <SpatialCard className="p-6">
          <h3 className="font-bold text-lg mb-4 text-lasu-navy dark:text-white">Recent Activity</h3>
          <div className="text-slate-500 text-sm py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No recent activity to display.
          </div>
        </SpatialCard>
      </div>

      <div className="flex flex-col gap-6">
        <SpatialCard className="p-6">
          <h3 className="font-bold text-lg mb-4 text-lasu-navy dark:text-white">Quick Stats</h3>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-500/10 text-blue-500 rounded-lg"><Users size={20} /></div>
                <span className="font-medium text-slate-700 dark:text-slate-300">Enrolled</span>
              </div>
              <span className="font-bold text-lasu-navy dark:text-white">{course.student_count || 0}</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-500/10 text-purple-500 rounded-lg"><BookOpen size={20} /></div>
                <span className="font-medium text-slate-700 dark:text-slate-300">Materials</span>
              </div>
              <span className="font-bold text-lasu-navy dark:text-white">0</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-lg"><CheckCircle size={20} /></div>
                <span className="font-medium text-slate-700 dark:text-slate-300">Avg. Score</span>
              </div>
              <span className="font-bold text-lasu-navy dark:text-white">--</span>
            </div>
          </div>
        </SpatialCard>
      </div>
    </div>
  );
}
