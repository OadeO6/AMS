"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserCircle, CheckCircle } from "@phosphor-icons/react/dist/ssr";

export default function CourseStudentsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchStudents = async () => {
    try {
      setLoading(true);
      const { data } = await api.get(`/lecturer/courses/${courseId}/students`);
      setStudents(data.students || data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, [courseId]);

  const handleApprove = async (studentId: string) => {
    try {
      await api.patch(`/lecturer/courses/${courseId}/students/${studentId}/approve`);
      fetchStudents();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4">
      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading enrolled students...</div>
        ) : students.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No students are currently enrolled in this course.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>Student</TableHead>
                <TableHead>Matric No.</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                        <UserCircle size={24} weight="duotone" />
                      </div>
                      <span className="font-medium text-lasu-navy dark:text-white">
                        {s.first_name} {s.last_name}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-slate-600 dark:text-slate-400 font-mono text-sm">{s.matric_no}</TableCell>
                  <TableCell>
                    {s.status === "approved" ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-xs font-semibold">
                        <CheckCircle weight="fill" /> Approved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-500/10 text-orange-600 text-xs font-semibold">
                        Pending
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {s.status !== "approved" && (
                      <button onClick={() => handleApprove(s.id)} className="px-3 py-1.5 text-xs font-medium bg-lasu-blue/10 text-lasu-blue rounded-lg hover:bg-lasu-blue/20 transition-colors">
                        Approve
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SpatialCard>
    </div>
  );
}
