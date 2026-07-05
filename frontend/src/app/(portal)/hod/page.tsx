"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Users, Books, ChalkboardTeacher, BookBookmark } from "@phosphor-icons/react/dist/ssr";
import { useAuthStore } from "@/store/authStore";

export default function HODDashboardPage() {
  const { user } = useAuthStore();
  const [stats, setStats] = useState({
    students: 0,
    lecturers: 0,
    courses: 0,
  });
  
  const [recentCourses, setRecentCourses] = useState<any[]>([]);
  const [recentLecturers, setRecentLecturers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [studentsRes, lecturersRes, coursesRes, fullCoursesRes, fullLecturersRes] = await Promise.all([
          api.get("/hod/students?limit=1"),
          api.get("/hod/lecturers?limit=1"),
          api.get("/hod/courses?limit=1"),
          api.get("/hod/courses?limit=5"),
          api.get("/hod/lecturers?limit=5")
        ]);

        setStats({
          students: studentsRes.data.pagination?.total || 0,
          lecturers: lecturersRes.data.pagination?.total || 0,
          courses: coursesRes.data.pagination?.total || 0,
        });
        
        setRecentCourses(fullCoursesRes.data.courses || []);
        setRecentLecturers(fullLecturersRes.data.users || []);

      } catch (err) {
        console.error("Failed to load HOD dashboard", err);
      } finally {
        setLoading(false);
      }
    };
    
    fetchData();
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">H.O.D Dashboard</h1>
          <p className="text-slate-500 dark:text-slate-400">Department overview and quick access.</p>
        </div>
        {user?.department?.name && (
          <div className="flex items-center gap-2 px-4 py-2 bg-lasu-blue/10 dark:bg-lasu-blue/20 rounded-full border border-lasu-blue/20">
             <div className="w-2 h-2 rounded-full bg-lasu-blue animate-pulse"></div>
             <span className="text-sm font-semibold text-lasu-blue dark:text-blue-400">{user.department.name} Department</span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="p-12 flex justify-center">
          <div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <SpatialCard className="p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center">
                  <Users weight="duotone" size={24} />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-500">Total Students</p>
                  <h3 className="text-3xl font-bold text-lasu-navy dark:text-white">{stats.students}</h3>
                </div>
              </div>
            </SpatialCard>
            
            <SpatialCard className="p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <ChalkboardTeacher weight="duotone" size={24} />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-500">Total Lecturers</p>
                  <h3 className="text-3xl font-bold text-lasu-navy dark:text-white">{stats.lecturers}</h3>
                </div>
              </div>
            </SpatialCard>
            
            <SpatialCard className="p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-purple-500/10 text-purple-600 flex items-center justify-center">
                  <Books weight="duotone" size={24} />
                </div>
                <div>
                  <p className="text-sm font-medium text-slate-500">Department Courses</p>
                  <h3 className="text-3xl font-bold text-lasu-navy dark:text-white">{stats.courses}</h3>
                </div>
              </div>
            </SpatialCard>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <SpatialCard className="p-6">
              <h3 className="text-lg font-bold text-lasu-navy dark:text-white mb-4 flex items-center gap-2">
                <BookBookmark weight="duotone" className="text-lasu-blue" />
                Recent Courses
              </h3>
              
              <div className="flex flex-col gap-3">
                {recentCourses.length > 0 ? recentCourses.map((course: any, i: number) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-zinc-800/50 rounded-xl border border-slate-100 dark:border-slate-800 flex justify-between items-center">
                    <div>
                      <h4 className="font-semibold text-slate-800 dark:text-slate-200">{course.code}</h4>
                      <p className="text-xs text-slate-500 truncate max-w-[200px]">{course.title}</p>
                    </div>
                    <span className="text-xs px-2 py-1 bg-lasu-blue/10 text-lasu-blue rounded-md font-medium">
                      {course.units} Units
                    </span>
                  </div>
                )) : (
                  <div className="p-4 text-center text-sm text-slate-500">No courses available.</div>
                )}
              </div>
            </SpatialCard>
            
            <SpatialCard className="p-6">
              <h3 className="text-lg font-bold text-lasu-navy dark:text-white mb-4 flex items-center gap-2">
                <ChalkboardTeacher weight="duotone" className="text-emerald-500" />
                Recent Lecturers
              </h3>
              
              <div className="flex flex-col gap-3">
                {recentLecturers.length > 0 ? recentLecturers.map((lecturer: any, i: number) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-zinc-800/50 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-600 font-bold uppercase text-sm">
                      {lecturer.first_name?.[0]}{lecturer.last_name?.[0]}
                    </div>
                    <div>
                      <h4 className="font-medium text-slate-800 dark:text-slate-200">{lecturer.first_name} {lecturer.last_name}</h4>
                      <p className="text-xs text-slate-500">{lecturer.email}</p>
                    </div>
                  </div>
                )) : (
                  <div className="p-4 text-center text-sm text-slate-500">No lecturers available.</div>
                )}
              </div>
            </SpatialCard>
          </div>
        </>
      )}
    </div>
  );
}
