import React from "react";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Student, BookOpen, Clock, CalendarCheck } from "@phosphor-icons/react/dist/ssr";

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">H.O.D Dashboard</h1>
        <p className="text-slate-500 dark:text-slate-400">Overview of the Computer Science department.</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center">
              <Student weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Total Students</p>
              <h3 className="text-2xl font-bold text-lasu-navy">1,248</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center">
              <BookOpen weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Active Courses</p>
              <h3 className="text-2xl font-bold text-lasu-navy">42</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center">
              <Clock weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Pending Approvals</p>
              <h3 className="text-2xl font-bold text-lasu-navy">15</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <CalendarCheck weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Upcoming Exams</p>
              <h3 className="text-2xl font-bold text-lasu-navy">3</h3>
            </div>
          </div>
        </SpatialCard>
      </div>

      {/* Main Content Area Placeholder */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <SpatialCard className="h-96 flex flex-col items-center justify-center text-slate-400">
            <p>Chart / Main Data View goes here</p>
          </SpatialCard>
        </div>
        <div className="lg:col-span-1">
          <SpatialCard className="h-96 flex flex-col items-center justify-center text-slate-400">
            <p>Recent Activity Feed goes here</p>
          </SpatialCard>
        </div>
      </div>

    </div>
  );
}
