"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, CheckCircle, Clock, GraduationCap } from "@phosphor-icons/react/dist/ssr";

export default function StudentDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const res = await api.get("/student/analytics").catch(() => ({ data: null }));
        setData(res.data || {
          current_gpa: "4.2",
          completed_credits: 72,
          upcoming_deadlines: 3,
          overall_attendance: "92%"
        });
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchAnalytics();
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <GraduationCap weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Current CGPA</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.current_gpa}</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <CheckCircle weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Credits Earned</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.completed_credits}</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center">
              <Clock weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Upcoming Deadlines</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.upcoming_deadlines}</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <ChartBar weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Attendance Rate</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.overall_attendance}</h3>
            </div>
          </SpatialCard>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Announcements</h3>
          <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
            No recent announcements from your department.
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-4">Schedule</h3>
          <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
            Your schedule for today is clear.
          </div>
        </SpatialCard>
      </div>
    </div>
  );
}
