"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, Clock, Books, Users, ArrowRight, UserCheck, CheckSquareOffset, WarningCircle, ListChecks, PlusCircle, UploadSimple, CalendarPlus, Megaphone } from "@phosphor-icons/react/dist/ssr";

export default function LecturerDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [analyticsRes, coursesRes] = await Promise.all([
          api.get("/lecturer/analytics").catch(() => ({ data: {} })),
          api.get("/lecturer/courses").catch(() => ({ data: { courses: [] } }))
        ]);
        
        setData(analyticsRes.data);

        const courses = coursesRes.data.courses || [];
        
        // Fetch announcements and sessions for all active courses
        const announcementsPromises = courses.map((c: any) => 
          api.get(`/lecturer/courses/${c.id}/announcements`)
             .then(res => ({ courseId: c.id, courseName: c.code, ...res.data }))
             .catch(() => ({ courseId: c.id, announcements: [] }))
        );
        const sessionsPromises = courses.map((c: any) => 
          api.get(`/lecturer/courses/${c.id}/sessions`)
             .then(res => ({ courseId: c.id, courseName: c.code, ...res.data }))
             .catch(() => ({ courseId: c.id, sessions: [] }))
        );
        
        const announcementsResults = await Promise.all(announcementsPromises);
        const sessionsResults = await Promise.all(sessionsPromises);
        
        const allAnnouncements = announcementsResults.flatMap((res: any) => 
          (res.announcements || []).map((a: any) => ({ ...a, courseId: res.courseId, courseName: res.courseName }))
        );
        const allSessions = sessionsResults.flatMap((res: any) => 
          (res.sessions || []).map((s: any) => ({ ...s, courseId: res.courseId, courseName: res.courseName }))
        );
        
        // Sort by date (descending for announcements)
        allAnnouncements.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        // Sort by date (ascending for upcoming sessions)
        allSessions.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
        
        const upcomingSessions = allSessions.filter((s: any) => s.status === "upcoming");
        
        setAnnouncements(allAnnouncements.slice(0, 5)); // show latest 5
        setSessions(upcomingSessions.slice(0, 5)); // show next 5
      } catch (e) {
        console.error("Error fetching lecturer dashboard data:", e);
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
          Lecturer Portal
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Welcome back. Here is an overview of your active courses and schedule.</p>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading dashboard...</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6">
          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <Books weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Active Courses</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.active_courses ?? 0}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <Users weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Total Students</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.total_students_across_courses ?? 0}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <ChartBar weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Avg. Class Score</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.overall_average_score !== null && data?.overall_average_score !== undefined 
                  ? `${data.overall_average_score.toFixed(1)}%` 
                  : 'N/A'}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center">
              <UserCheck weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Avg. Attendance</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.overall_average_attendance !== null && data?.overall_average_attendance !== undefined 
                  ? `${data.overall_average_attendance.toFixed(1)}%` 
                  : 'N/A'}
              </h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
              <CheckSquareOffset weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Classes Taken</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">
                {data?.total_classes_taken ?? 0}
              </h3>
            </div>
          </SpatialCard>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Link href="/lecturer/courses" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-lasu-blue/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center group-hover:scale-110 group-hover:bg-lasu-blue group-hover:text-white transition-all">
            <PlusCircle size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Create New Task</span>
        </Link>
        <Link href="/lecturer/courses" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-emerald-500/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center group-hover:scale-110 group-hover:bg-emerald-500 group-hover:text-white transition-all">
            <UploadSimple size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Upload Material</span>
        </Link>
        <Link href="/lecturer/courses" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-purple-500/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-purple-500/10 text-purple-500 flex items-center justify-center group-hover:scale-110 group-hover:bg-purple-500 group-hover:text-white transition-all">
            <CalendarPlus size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Schedule Class</span>
        </Link>
        <Link href="/lecturer/courses" className="bg-white dark:bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-md hover:border-orange-500/30 transition-all flex flex-col items-center justify-center gap-3 group text-center">
          <div className="w-10 h-10 rounded-full bg-orange-500/10 text-orange-500 flex items-center justify-center group-hover:scale-110 group-hover:bg-orange-500 group-hover:text-white transition-all">
            <Megaphone size={20} weight="duotone" />
          </div>
          <span className="font-semibold text-slate-700 dark:text-slate-200 text-sm">Make Announcement</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Action Center</h3>
          <div className="flex flex-col gap-4">
            {(data?.pending_ai_approvals === 0 && data?.ungraded_submissions === 0 && data?.pending_registrations === 0) ? (
              <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
                You're all caught up! No pending actions.
              </div>
            ) : (
              <>
                {data?.pending_ai_approvals > 0 && (
                  <div className="p-4 flex items-center justify-between rounded-xl border border-purple-100 dark:border-purple-900/50 bg-purple-50/50 dark:bg-purple-900/20 group">
                    <div>
                      <h4 className="font-semibold text-purple-700 dark:text-purple-400 flex items-center gap-2">
                        <WarningCircle size={18} weight="bold" /> AI Approvals
                      </h4>
                      <p className="text-sm text-slate-500 mt-1">
                        {data.pending_ai_approvals} AI grade(s) waiting for review.
                      </p>
                    </div>
                  </div>
                )}
                {data?.ungraded_submissions > 0 && (
                  <div className="p-4 flex items-center justify-between rounded-xl border border-orange-100 dark:border-orange-900/50 bg-orange-50/50 dark:bg-orange-900/20 group">
                    <div>
                      <h4 className="font-semibold text-orange-700 dark:text-orange-400 flex items-center gap-2">
                        <ListChecks size={18} weight="bold" /> Manual Grading
                      </h4>
                      <p className="text-sm text-slate-500 mt-1">
                        {data.ungraded_submissions} submission(s) pending grading.
                      </p>
                    </div>
                  </div>
                )}
                {data?.pending_registrations > 0 && (
                  <div className="p-4 flex items-center justify-between rounded-xl border border-blue-100 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-900/20 group">
                    <div>
                      <h4 className="font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-2">
                        <Users size={18} weight="bold" /> Registrations
                      </h4>
                      <p className="text-sm text-slate-500 mt-1">
                        {data.pending_registrations} student(s) awaiting approval.
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Recent Announcements</h3>
          {announcements.length > 0 ? (
            <div className="flex flex-col gap-4">
              {announcements.map((ann, idx) => (
                <div key={idx} className="p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h4 className="font-semibold text-lasu-navy dark:text-white">{ann.title}</h4>
                      <p className="text-xs font-medium text-lasu-blue">{ann.courseName}</p>
                    </div>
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
              No recent announcements broadcasted.
            </div>
          )}
        </SpatialCard>
        
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Upcoming Schedule</h3>
          {sessions.length > 0 ? (
            <div className="flex flex-col gap-4">
              {sessions.map((session, idx) => (
                <div key={idx} className="p-4 flex items-center justify-between rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 group">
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
                  <div className="flex items-center gap-3">
                    {session.venue && (
                      <div className="px-3 py-1 bg-white dark:bg-slate-800 rounded-full text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hidden sm:block">
                        {session.venue}
                      </div>
                    )}
                    <Link 
                      href={`/lecturer/courses/${session.courseId}`}
                      className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 hover:bg-lasu-blue hover:text-white transition-colors"
                      title="View Course"
                    >
                      <ArrowRight size={14} weight="bold" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
              Your schedule is clear. No upcoming classes.
            </div>
          )}
        </SpatialCard>
      </div>
    </div>
  );
}
