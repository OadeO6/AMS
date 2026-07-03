"use client";

import React from "react";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Buildings, Users, Books, CalendarBlank } from "@phosphor-icons/react/dist/ssr";

export default function AdminDashboardPage() {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Admin Dashboard</h1>
        <p className="text-slate-500 dark:text-slate-400">System overview and quick management links.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center">
              <Buildings weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Faculties</p>
              <h3 className="text-2xl font-bold text-lasu-navy">8</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center">
              <Books weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Departments</p>
              <h3 className="text-2xl font-bold text-lasu-navy">34</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-600 flex items-center justify-center">
              <Users weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Total Users</p>
              <h3 className="text-2xl font-bold text-lasu-navy">15.2k</h3>
            </div>
          </div>
        </SpatialCard>
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <CalendarBlank weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Active Session</p>
              <h3 className="text-lg font-bold text-lasu-navy mt-1">2024/2025</h3>
            </div>
          </div>
        </SpatialCard>
      </div>
    </div>
  );
}
