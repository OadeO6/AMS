"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, Books, GraduationCap, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

export default function StudentAnalyticsPage() {
  const [analytics, setAnalytics] = useState<any>(null);
  const [chartData, setChartData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const { data } = await api.get("/student/analytics");
        setAnalytics(data);

        // Fetch course breakdown for the charts
        const { data: coursesData } = await api.get("/student/courses");
        const courses = coursesData.courses || coursesData || [];
        
        const breakdownPromises = courses.map(async (c: any) => {
          try {
            const { data: stats } = await api.get(`/student/courses/${c.id}/analytics`);
            return {
              name: c.code,
              Score: stats.average_score ? Math.round(stats.average_score) : 0,
              Attendance: stats.attendance_percentage ? Math.round(stats.attendance_percentage) : 0,
            };
          } catch (e) {
            return { name: c.code, Score: 0, Attendance: 0 };
          }
        });
        
        const breakdown = await Promise.all(breakdownPromises);
        setChartData(breakdown);

      } catch (err) {
        console.error(err);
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
          Performance Analytics
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Detailed insights into your academic performance.</p>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading analytics...</div>
      ) : !analytics ? (
        <div className="p-8 text-center text-red-500">Failed to load analytics.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-500/10 text-blue-500 rounded-lg"><Books size={24} weight="duotone" /></div>
              <h3 className="font-medium text-slate-500">Courses Enrolled</h3>
            </div>
            <h2 className="text-4xl font-bold text-lasu-navy dark:text-white">{analytics.courses_enrolled || 0}</h2>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-500/10 text-emerald-500 rounded-lg"><CheckCircle size={24} weight="duotone" /></div>
              <h3 className="font-medium text-slate-500">Overall Attendance</h3>
            </div>
            <h2 className="text-4xl font-bold text-lasu-navy dark:text-white">
              {analytics.overall_attendance_percentage !== null ? `${Math.round(analytics.overall_attendance_percentage)}%` : "--"}
            </h2>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-purple-500/10 text-purple-500 rounded-lg"><GraduationCap size={24} weight="duotone" /></div>
              <h3 className="font-medium text-slate-500">Overall Average Score</h3>
            </div>
            <h2 className="text-4xl font-bold text-lasu-navy dark:text-white">
              {analytics.overall_average_score !== null ? `${Math.round(analytics.overall_average_score)}%` : "--"}
            </h2>
          </SpatialCard>
        </div>
      )}

      {chartData.length > 0 ? (
        <SpatialCard className="p-8">
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-6">Course Performance Breakdown</h3>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.2} />
                <XAxis dataKey="name" tick={{fill: '#64748b'}} axisLine={false} tickLine={false} />
                <YAxis tick={{fill: '#64748b'}} axisLine={false} tickLine={false} />
                <Tooltip 
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  cursor={{fill: '#f1f5f9', opacity: 0.4}}
                />
                <Legend iconType="circle" wrapperStyle={{ paddingTop: '20px' }} />
                <Bar dataKey="Score" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={50} />
                <Bar dataKey="Attendance" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={50} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SpatialCard>
      ) : (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <ChartBar size={48} weight="duotone" className="opacity-50" />
            <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Detailed Charts Coming Soon</h3>
            <p className="max-w-md">Your historical performance graphs are being compiled. Check back later to see visual charts of your CGPA trajectory.</p>
          </div>
        </SpatialCard>
      )}
    </div>
  );
}
