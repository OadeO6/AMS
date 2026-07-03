"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { ChartBar } from "@phosphor-icons/react/dist/ssr";

export default function StudentAnalyticsPage() {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2 flex items-center gap-3">
          Performance Analytics
        </h1>
        <p className="text-slate-500 dark:text-slate-400">Detailed insights into your academic performance.</p>
      </div>

      <SpatialCard className="p-12 text-center border-dashed">
        <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
          <ChartBar size={48} weight="duotone" className="opacity-50" />
          <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Detailed Charts Coming Soon</h3>
          <p className="max-w-md">Your historical performance graphs are being compiled. Check back later to see visual charts of your CGPA trajectory.</p>
        </div>
      </SpatialCard>
    </div>
  );
}
