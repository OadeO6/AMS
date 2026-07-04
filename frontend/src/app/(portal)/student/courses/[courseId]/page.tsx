"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { BookOpen, CalendarCheck } from "@phosphor-icons/react/dist/ssr";

export default function CourseOverviewPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [course, setCourse] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCourse = async () => {
      try {
        const { data } = await api.get(`/student/courses`);
        const found = (data.courses || data || []).find((c: any) => c.id === courseId);
        setCourse(found || { id: courseId, title: "Course Details", code: "---", level: 0 });

        try {
          const annRes = await api.get(`/student/courses/${courseId}/announcements?limit=3`);
          setAnnouncements(annRes.data.announcements || []);
        } catch (err) {
          console.error("Failed to fetch announcements", err);
        }

        try {
          const statsRes = await api.get(`/student/courses/${courseId}/analytics`);
          setStats(statsRes.data);
        } catch (err) {
          console.error("Failed to fetch stats", err);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchCourse();
  }, [courseId]);

  if (loading) return <div className="p-8 text-center text-slate-500">Loading course...</div>;
  if (!course) return <div className="p-8 text-center text-red-500">Course not found.</div>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <div className="md:col-span-2 flex flex-col gap-6">
        <SpatialCard className="p-8 bg-lasu-gradient text-white">
          <h2 className="text-3xl font-display font-bold mb-2">{course.title}</h2>
          <p className="opacity-80">Course Code: {course.code} • Level {course.level}</p>
        </SpatialCard>

        <SpatialCard className="p-6">
          <h3 className="font-bold text-lg mb-4 text-lasu-navy dark:text-white">Recent Announcements</h3>
          {announcements.length > 0 ? (
            <div className="flex flex-col gap-4">
              {announcements.map((ann) => (
                <div key={ann.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between items-start mb-2">
                    <h4 className="font-bold text-lasu-navy dark:text-white">{ann.title}</h4>
                    <span className="text-xs text-slate-400">{new Date(ann.created_at || new Date()).toLocaleDateString()}</span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{ann.body}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-slate-500 text-sm py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No announcements yet.
            </div>
          )}
        </SpatialCard>
      </div>

      <div className="flex flex-col gap-6">
        <SpatialCard className="p-6">
          <h3 className="font-bold text-lg mb-4 text-lasu-navy dark:text-white">Quick Stats</h3>
          <div className="space-y-4">
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-500/10 text-purple-500 rounded-lg"><BookOpen size={20} /></div>
                <span className="font-medium text-slate-700 dark:text-slate-300">Total Assignments</span>
              </div>
              <span className="font-bold text-lasu-navy dark:text-white">{stats?.total_assignments || 0}</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-lg"><CalendarCheck size={20} /></div>
                <span className="font-medium text-slate-700 dark:text-slate-300">My Attendance</span>
              </div>
              <span className="font-bold text-lasu-navy dark:text-white">
                {stats?.attendance_percentage !== undefined && stats?.attendance_percentage !== null 
                  ? `${Math.round(stats.attendance_percentage)}%` 
                  : "--"}
              </span>
            </div>
          </div>
        </SpatialCard>
      </div>
    </div>
  );
}
