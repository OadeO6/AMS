"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, CheckCircle, Clock, GraduationCap, Compass, ListChecks } from "@phosphor-icons/react/dist/ssr";

export default function StudentDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [analyticsRes, coursesRes] = await Promise.all([
          api.get("/student/analytics"),
          api.get("/student/courses")
        ]);
        setData(analyticsRes.data);

        const courses = coursesRes.data.courses || [];
        
        // Fetch announcements and sessions for all enrolled courses
        const announcementsPromises = courses.map((c: any) => 
          api.get(`/student/courses/${c.id}/announcements`).catch(() => ({ data: { announcements: [] } }))
        );
        const sessionsPromises = courses.map((c: any) => 
          api.get(`/student/courses/${c.id}/sessions`)
             .then(res => {
               const sessionsWithCourse = (res.data.sessions || []).map((s: any) => ({ ...s, courseName: c.code }));
               return { data: { sessions: sessionsWithCourse } };
             })
             .catch(() => ({ data: { sessions: [] } }))
        );
        
        const announcementsResults = await Promise.all(announcementsPromises);
        const sessionsResults = await Promise.all(sessionsPromises);
        
        const allAnnouncements = announcementsResults.flatMap((res: any) => res.data.announcements || []);
        const allSessions = sessionsResults.flatMap((res: any) => res.data.sessions || []);
        
        // Sort by date (descending for announcements)
        allAnnouncements.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        // Sort by date (ascending for upcoming sessions)
        allSessions.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
        
        const upcomingSessions = allSessions.filter((s: any) => s.status === "upcoming");
        
        setAnnouncements(allAnnouncements.slice(0, 5)); // show latest 5
        setSessions(upcomingSessions.slice(0, 5)); // show next 5
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2 flex items-center gap-3">
          Student Portal
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Welcome back. Here is an overview of your academic progress.</p>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading dashboard...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <GraduationCap weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Average Score</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.overall_average_score !== null && data?.overall_average_score !== undefined ? data.overall_average_score : 'N/A'}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <CheckCircle weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Courses Enrolled</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.courses_enrolled ?? 0}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <ChartBar weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Attendance Rate</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.overall_attendance_percentage !== null && data?.overall_attendance_percentage !== undefined ? `${data.overall_attendance_percentage}%` : 'N/A'}
              </h3>
            </div>
          </SpatialCard>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Link href="/student/explore" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-lasu-blue/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center group-hover:scale-110 group-hover:bg-lasu-blue group-hover:text-white transition-all">
            <Compass size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Explore Courses</span>
        </Link>
        <Link href="/student/courses" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-orange-500/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-orange-500/10 text-orange-500 flex items-center justify-center group-hover:scale-110 group-hover:bg-orange-500 group-hover:text-white transition-all">
            <ListChecks size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Upcoming Tasks</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Announcements</h3>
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
                  <p className="text-sm text-slate-500">{ann.body}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
              No recent announcements from your department.
            </div>
          )}
        </SpatialCard>
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Schedule</h3>
          {sessions.length > 0 ? (
            <div className="flex flex-col gap-4">
              {sessions.map((session, idx) => (
                <div key={idx} className="p-4 flex items-center justify-between rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                  <div>
                    <h4 className="font-semibold text-lasu-navy dark:text-white">
                      {session.title} <span className="text-lasu-blue text-sm ml-1">({session.courseName})</span>
                    </h4>
                    <p className="text-sm text-slate-500 flex items-center gap-1 mt-1">
                      <Clock size={14} /> 
                      {new Date(session.scheduled_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                    {session.notes && (
                      <p className="text-xs text-slate-400 mt-2 line-clamp-1 border-l-2 border-slate-200 dark:border-slate-700 pl-2">
                        {session.notes}
                      </p>
                    )}
                  </div>
                  {session.venue && (
                    <div className="px-3 py-1 bg-white dark:bg-slate-800 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hidden sm:block">
                      {session.venue}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
              Your schedule for today is clear.
            </div>
          )}
        </SpatialCard>
      </div>
    </div>
  );
}
