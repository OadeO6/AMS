"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Buildings, Users, Books, CalendarBlank, CircleNotch } from "@phosphor-icons/react/dist/ssr";

export default function AdminDashboardPage() {
  const [stats, setStats] = useState({
    faculties: 0,
    departments: 0,
    totalUsers: 0,
    activeSession: "None",
  });
  const [recentUsers, setRecentUsers] = useState<any[]>([]);
  const [pendingLecturers, setPendingLecturers] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAdminStats = async () => {
      try {
        const [facultiesRes, usersRes, sessionsRes, recentUsersRes, pendingLecturersRes] = await Promise.all([
          api.get("/admin/faculties"),
          api.get("/admin/users?limit=1"),
          api.get("/admin/academic-sessions"),
          api.get("/admin/users?limit=5"),
          api.get("/admin/users?role=lecturer&is_authorized=false&limit=1"),
        ]);

        const faculties = facultiesRes.data.faculties || [];
        
        // Fetch departments for each faculty concurrently
        const deptPromises = faculties.map((f: any) => 
          api.get(`/admin/faculties/${f.id}/departments`)
        );
        const deptResponses = await Promise.all(deptPromises);
        const totalDepartments = deptResponses.reduce((acc, res) => acc + (res.data.departments?.length || 0), 0);

        const activeSessionObj = (sessionsRes.data.sessions || sessionsRes.data || []).find((s: any) => 
          s.semesters?.some((sem: any) => sem.is_active)
        );

        setStats({
          faculties: faculties.length,
          departments: totalDepartments,
          totalUsers: usersRes.data.pagination?.total || 0,
          activeSession: activeSessionObj ? activeSessionObj.name : "None",
        });
        setRecentUsers(recentUsersRes.data.users || []);
        setPendingLecturers(pendingLecturersRes.data.pagination?.total || 0);
      } catch (e) {
        console.error("Failed to fetch admin stats", e);
      } finally {
        setLoading(false);
      }
    };
    fetchAdminStats();
  }, []);
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Admin Dashboard</h1>
        <p className="text-slate-500 dark:text-slate-400">System overview and quick management links.</p>
      </div>

      {/* Pending Actions Section */}
      {(!loading && (pendingLecturers > 0 || stats.activeSession === "None")) && (
        <div className="flex flex-col gap-4">
          <h2 className="text-xl font-bold text-lasu-navy dark:text-white flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></div>
            Pending Actions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingLecturers > 0 && (
              <Link href="/admin/users?tab=lecturers" className="flex items-start justify-between p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/20 hover:shadow-md transition-all group">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 flex items-center justify-center shrink-0">
                    <Users weight="duotone" size={20} />
                  </div>
                  <div>
                    <h4 className="font-bold text-red-700 dark:text-red-400">Authorize Lecturers</h4>
                    <p className="text-sm text-red-600/80 dark:text-red-300/80 mt-0.5">
                      {pendingLecturers} {pendingLecturers === 1 ? "lecturer is" : "lecturers are"} waiting for system access.
                    </p>
                  </div>
                </div>
              </Link>
            )}
            
            {stats.activeSession === "None" && (
              <Link href="/admin/academic-calendar" className="flex items-start justify-between p-4 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-100 dark:border-orange-500/20 hover:shadow-md transition-all group">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-orange-100 dark:bg-orange-500/20 text-orange-600 flex items-center justify-center shrink-0">
                    <CalendarBlank weight="duotone" size={20} />
                  </div>
                  <div>
                    <h4 className="font-bold text-orange-700 dark:text-orange-400">No Active Session</h4>
                    <p className="text-sm text-orange-600/80 dark:text-orange-300/80 mt-0.5">
                      The academic calendar requires an active session and semester.
                    </p>
                  </div>
                </div>
              </Link>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SpatialCard className="p-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center">
              <Buildings weight="duotone" size={24} />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Faculties</p>
              <h3 className="text-2xl font-bold text-lasu-navy">
                {loading ? <CircleNotch size={24} className="animate-spin text-slate-300" /> : stats.faculties}
              </h3>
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
              <h3 className="text-2xl font-bold text-lasu-navy">
                {loading ? <CircleNotch size={24} className="animate-spin text-slate-300" /> : stats.departments}
              </h3>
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
              <h3 className="text-2xl font-bold text-lasu-navy">
                {loading ? <CircleNotch size={24} className="animate-spin text-slate-300" /> : stats.totalUsers >= 1000 ? `${(stats.totalUsers / 1000).toFixed(1)}k` : stats.totalUsers}
              </h3>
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
              <h3 className="text-lg font-bold text-lasu-navy mt-1">
                {loading ? <CircleNotch size={20} className="animate-spin text-slate-300" /> : stats.activeSession}
              </h3>
            </div>
          </div>
        </SpatialCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Quick Links */}
        <SpatialCard className="p-6 lg:col-span-2">
          <h2 className="text-xl font-bold text-lasu-navy dark:text-white mb-6">Quick Links</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link href="/admin/faculties" className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <div className="w-10 h-10 rounded-lg bg-lasu-blue/10 text-lasu-blue flex items-center justify-center">
                <Buildings size={20} weight="duotone" />
              </div>
              <div>
                <p className="font-semibold text-lasu-navy dark:text-white">Manage Faculties</p>
                <p className="text-xs text-slate-500 mt-0.5">View and edit faculties</p>
              </div>
            </Link>
            
            <Link href="/admin/departments" className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <div className="w-10 h-10 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center">
                <Books size={20} weight="duotone" />
              </div>
              <div>
                <p className="font-semibold text-lasu-navy dark:text-white">Manage Departments</p>
                <p className="text-xs text-slate-500 mt-0.5">View and edit departments</p>
              </div>
            </Link>
            
            <Link href="/admin/users" className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <div className="w-10 h-10 rounded-lg bg-orange-500/10 text-orange-600 flex items-center justify-center">
                <Users size={20} weight="duotone" />
              </div>
              <div>
                <p className="font-semibold text-lasu-navy dark:text-white">Manage Users</p>
                <p className="text-xs text-slate-500 mt-0.5">Admins, HODs, Lecturers, Students</p>
              </div>
            </Link>
            
            <Link href="/admin/academic-calendar" className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <div className="w-10 h-10 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <CalendarBlank size={20} weight="duotone" />
              </div>
              <div>
                <p className="font-semibold text-lasu-navy dark:text-white">Academic Calendar</p>
                <p className="text-xs text-slate-500 mt-0.5">Sessions & Semesters</p>
              </div>
            </Link>
          </div>
        </SpatialCard>

        {/* Recent Users */}
        <SpatialCard className="p-6">
          <h2 className="text-xl font-bold text-lasu-navy dark:text-white mb-6">Recent Users</h2>
          <div className="flex flex-col gap-4">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <CircleNotch size={24} className="animate-spin text-lasu-blue" />
              </div>
            ) : recentUsers.length > 0 ? (
              recentUsers.map((user: any) => (
                <div key={user.id} className="flex items-center gap-3 p-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-lg transition-colors">
                  <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 font-bold text-sm uppercase">
                    {user.first_name?.[0]}{user.last_name?.[0]}
                  </div>
                  <div className="flex-1 overflow-hidden">
                    <p className="text-sm font-semibold text-lasu-navy dark:text-white truncate">
                      {user.first_name} {user.last_name}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{user.email}</p>
                  </div>
                  <div className="text-[10px] font-bold px-2 py-1 rounded-md bg-lasu-blue/10 text-lasu-blue uppercase tracking-wider">
                    {user.roles?.[0] || "User"}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-sm text-slate-500 text-center py-8">No users found.</div>
            )}
          </div>
        </SpatialCard>
      </div>
    </div>
  );
}
