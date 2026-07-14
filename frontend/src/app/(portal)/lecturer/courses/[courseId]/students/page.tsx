"use client";

import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { User, IdentificationBadge, CheckCircle, Clock } from "@phosphor-icons/react/dist/ssr";

export default function CourseStudentsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStudents = async () => {
      try {
        const { data } = await api.get(`/lecturer/courses/${courseId}/students`);
        setStudents(data.students || []);
      } catch (e) {
        console.error("Error fetching students:", e);
      } finally {
        setLoading(false);
      }
    };
    
    fetchStudents();
  }, [courseId]);

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading enrolled students...</div>;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-lasu-navy dark:text-white flex items-center gap-2">
          <User weight="duotone" className="text-lasu-blue" />
          Enrolled Students ({students.length})
        </h2>
      </div>

      <SpatialCard className="overflow-hidden">
        {students.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            No students are currently enrolled in this course.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Student Name</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Matric Number</th>
                  <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Registration Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                {students.map((student) => (
                  <tr key={student.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-lasu-blue/10 flex items-center justify-center text-lasu-blue font-bold text-xs uppercase">
                          {student.first_name.charAt(0)}{student.last_name.charAt(0)}
                        </div>
                        <span className="font-medium text-lasu-navy dark:text-white">
                          {student.first_name} {student.last_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 font-mono text-sm text-slate-700 dark:text-slate-300">
                        <IdentificationBadge size={16} className="text-lasu-blue shrink-0" />
                        {student.matric_num || <span className="text-slate-400 italic">N/A</span>}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      {student.registration_status === "approved" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                          <CheckCircle weight="fill" />
                          Approved
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                          <Clock weight="fill" />
                          {student.registration_status}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SpatialCard>
    </div>
  );
}
