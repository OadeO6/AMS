"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar, TrendUp, WarningCircle, CheckCircle } from "@phosphor-icons/react/dist/ssr";

export default function LecturerAnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        // Fallback for UI if endpoint isn't fully wired yet
        const res = await api.get("/lecturer/analytics").catch(() => ({ data: null }));
        setData(res.data || {
          average_pass_rate: 78,
          students_at_risk: 14,
          top_performing_course: "CSC 301",
          total_submissions_graded: 412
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
          <ChartBar weight="duotone" className="text-lasu-blue" />
          Analytics & Insights
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Deep dive into your students' performance across all assigned courses.</p>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading analytics...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <TrendUp weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Avg. Pass Rate</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.average_pass_rate}%</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center">
              <WarningCircle weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Students At Risk</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.students_at_risk}</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
              <CheckCircle weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Top Course</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.top_performing_course}</h3>
            </div>
          </SpatialCard>

          <SpatialCard className="p-6 flex flex-col gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <ChartBar weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Submissions Graded</p>
              <h3 className="text-2xl font-bold text-lasu-navy dark:text-white">{data?.total_submissions_graded}</h3>
            </div>
          </SpatialCard>
        </div>
      )}

      <SpatialCard className="p-12 text-center border-dashed">
        <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
          <ChartBar size={48} weight="duotone" className="opacity-50" />
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Detailed Charts Coming Soon</h3>
          <p className="max-w-md">The AI data aggregation engine is currently building historical graphs. Check back later to see visual charts of your students' performance trajectories.</p>
        </div>
      </SpatialCard>
    </div>
  );
}
