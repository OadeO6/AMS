"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Books, Users, ChalkboardTeacher } from "@phosphor-icons/react/dist/ssr";

export default function LecturerCoursesPage() {
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const { data } = await api.get("/lecturer/courses");
        setCourses(data.courses || data || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchCourses();
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">My Courses</h1>
        <p className="text-slate-500 dark:text-slate-400">Courses you are currently assigned to teach.</p>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading courses...</div>
      ) : courses.length === 0 ? (
        <SpatialCard className="p-8 text-center text-slate-500">
          You are not currently assigned to any active courses.
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map(course => (
            <Link key={course.id} href={`/lecturer/courses/${course.id}`}>
              <SpatialCard className="p-6 h-full hover:border-lasu-blue/50 transition-all cursor-pointer group flex flex-col justify-between gap-4 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-lasu-blue/5 rounded-bl-full -z-10 group-hover:scale-110 transition-transform"></div>
                <div>
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Books weight="duotone" size={24} />
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold rounded-md">
                        {course.code}
                      </span>
                      {!course.is_active && (
                        <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 text-[10px] font-bold rounded uppercase tracking-wider">
                          Inactive
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="text-xl font-bold text-lasu-navy dark:text-white line-clamp-2">
                    {course.title}
                  </h3>
                </div>
                
                <div className="flex flex-col gap-2 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/50 text-sm text-slate-500">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Users size={16} /> 
                      <span>{course.total_students} {course.total_students === 1 ? 'Student' : 'Students'}</span>
                    </div>
                  </div>
                  
                  {course.lecturers && course.lecturers.length > 1 && (
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <ChalkboardTeacher size={14} />
                      <span>Co-taught with {course.lecturers.length - 1} other{course.lecturers.length - 1 > 1 ? 's' : ''}</span>
                    </div>
                  )}
                </div>
              </SpatialCard>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
