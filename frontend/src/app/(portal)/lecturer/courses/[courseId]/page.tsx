"use client";

import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, Users, WarningCircle, Clock, CheckCircle } from "@phosphor-icons/react/dist/ssr";

export default function LecturerCourseOverviewPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [course, setCourse] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [courseRes, analyticsRes, announcementsRes, sessionsRes] = await Promise.all([
          api.get(`/lecturer/courses/${courseId}`),
          api.get(`/lecturer/courses/${courseId}/analytics`).catch(() => ({ data: {} })),
          api.get(`/lecturer/courses/${courseId}/announcements`).catch(() => ({ data: { announcements: [] } })),
          api.get(`/lecturer/courses/${courseId}/sessions`).catch(() => ({ data: { sessions: [] } }))
        ]);
        
        setCourse(courseRes.data);
        setAnalytics(analyticsRes.data);
        
        const sortedAnnouncements = (announcementsRes.data.announcements || []).sort(
          (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        setAnnouncements(sortedAnnouncements.slice(0, 3)); // show top 3
        
        const sortedSessions = (sessionsRes.data.sessions || [])
          .filter((s: any) => s.status === "upcoming" || new Date(s.scheduled_at) > new Date())
          .sort((a: any, b: any) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
        setSessions(sortedSessions.slice(0, 5));
        
      } catch (e) {
        console.error("Error fetching course overview:", e);
      } finally {
        setLoading(false);
      }
    };
    
    fetchData();
  }, [courseId]);

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading course overview...</div>;
  }

  if (!course) {
    return (
      <SpatialCard className="p-8 text-center text-slate-500">
        Course not found or you don't have access.
      </SpatialCard>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Course Header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="px-3 py-1 bg-lasu-blue/10 text-lasu-blue font-bold rounded-lg text-sm">
            {course.code}
          </span>
          <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white">
            {course.title}
          </h2>
        </div>
        {course.description && (
          <p className="text-slate-500 dark:text-slate-400 mt-2 max-w-3xl">
            {course.description}
          </p>
        )}
      </div>

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <SpatialCard className="p-6 flex flex-col gap-4">
          <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
            <Users weight="duotone" size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-500">Total Students</p>
            <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
              {analytics?.total_students ?? course.total_students ?? 0}
            </h3>
          </div>
        </SpatialCard>

        <SpatialCard className="p-6 flex flex-col gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
            <ChartBar weight="duotone" size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-500">Average Class Score</p>
            <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
              {analytics?.average_class_score !== null && analytics?.average_class_score !== undefined 
                ? `${analytics.average_class_score.toFixed(1)}%` 
                : 'N/A'}
            </h3>
          </div>
        </SpatialCard>

        <SpatialCard className="p-6 flex flex-col gap-4">
          <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
            <CheckCircle weight="duotone" size={24} />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-500">Average Attendance</p>
            <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
              {analytics?.average_class_attendance !== null && analytics?.average_class_attendance !== undefined 
                ? `${analytics.average_class_attendance.toFixed(1)}%` 
                : 'N/A'}
            </h3>
          </div>
        </SpatialCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Alerts & Announcements */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          {/* Low Performing Students Alert */}
          {analytics?.low_performing_students && analytics.low_performing_students.length > 0 && (
            <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-2xl p-6">
              <div className="flex items-center gap-3 mb-4 text-red-600 dark:text-red-400">
                <WarningCircle size={24} weight="fill" />
                <h3 className="text-lg font-bold">Students Requiring Attention</h3>
              </div>
              <div className="flex flex-col gap-3">
                {analytics.low_performing_students.map((student: any, idx: number) => (
                  <div key={idx} className="flex items-center justify-between bg-white/60 dark:bg-black/20 p-3 rounded-xl border border-red-100 dark:border-red-900/20">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center text-red-600 dark:text-red-400 font-bold text-xs">
                        {student.student_name.charAt(0)}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-lasu-navy dark:text-white">{student.student_name}</p>
                        <p className="text-xs text-red-600/80 dark:text-red-400/80">{student.reason}</p>
                      </div>
                    </div>
                    {student.current_score !== null && (
                      <div className="text-sm font-bold text-red-600 dark:text-red-400">
                        {student.current_score.toFixed(1)}%
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <SpatialCard className="p-6">
            <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Recent Announcements</h3>
            {announcements.length > 0 ? (
              <div className="flex flex-col gap-4">
                {announcements.map((ann, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                    <div className="flex justify-between items-start mb-2">
                      <h4 className="font-semibold text-lasu-navy dark:text-white">{ann.title}</h4>
                      <span className="text-xs text-slate-400">
                        {new Date(ann.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm text-slate-500 line-clamp-2">{ann.body}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
                No recent announcements for this course.
              </div>
            )}
          </SpatialCard>
        </div>

        {/* Right Column: Upcoming Sessions */}
        <div className="lg:col-span-1">
          <SpatialCard className="p-6 h-full">
            <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Upcoming Schedule</h3>
            {sessions.length > 0 ? (
              <div className="flex flex-col gap-4">
                {sessions.map((session, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                    <h4 className="font-semibold text-lasu-navy dark:text-white">
                      {session.title}
                    </h4>
                    <p className="text-sm text-slate-500 flex items-center gap-1 mt-2">
                      <Clock size={14} /> 
                      {new Date(session.scheduled_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                    {session.venue && (
                      <div className="mt-3 inline-block px-3 py-1 bg-white dark:bg-slate-800 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {session.venue}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
                No upcoming classes scheduled.
              </div>
            )}
          </SpatialCard>
        </div>
      </div>
    </div>
  );
}
