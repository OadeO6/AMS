"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Table as TableIcon } from "@phosphor-icons/react/dist/ssr";

export default function CourseGradebookPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [grades, setGrades] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchGradebook = async () => {
      try {
        setLoading(true);
        const { data } = await api.get(`/lecturer/courses/${courseId}/gradebook`);
        setGrades(data.gradebook || data || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchGradebook();
  }, [courseId]);

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <TableIcon weight="duotone" className="text-lasu-blue" />
          Master Gradebook
        </h2>
        <button className="px-5 py-2 text-sm font-semibold rounded-xl bg-lasu-blue/10 text-lasu-blue hover:bg-lasu-blue/20 transition-colors">
          Export to CSV
        </button>
      </div>

      <SpatialCard className="p-1 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading gradebook...</div>
        ) : grades.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No grades available yet.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>Student</TableHead>
                <TableHead>Matric No.</TableHead>
                <TableHead>Assignments (40%)</TableHead>
                <TableHead>Exams (60%)</TableHead>
                <TableHead className="text-right">Total Score</TableHead>
                <TableHead className="text-right">Grade</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grades.map((g, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium text-lasu-navy dark:text-white">{g.student_name}</TableCell>
                  <TableCell className="text-slate-500 font-mono text-sm">{g.matric_no}</TableCell>
                  <TableCell>{g.assignments_score || 0}</TableCell>
                  <TableCell>{g.exam_score || 0}</TableCell>
                  <TableCell className="text-right font-bold text-lasu-navy dark:text-white">{g.total_score || 0}%</TableCell>
                  <TableCell className="text-right">
                    <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold ${
                      (g.total_score || 0) >= 70 ? "bg-emerald-500/10 text-emerald-600" :
                      (g.total_score || 0) >= 60 ? "bg-blue-500/10 text-blue-600" :
                      (g.total_score || 0) >= 50 ? "bg-orange-500/10 text-orange-600" :
                      "bg-red-500/10 text-red-600"
                    }`}>
                      {(g.total_score || 0) >= 70 ? "A" : (g.total_score || 0) >= 60 ? "B" : (g.total_score || 0) >= 50 ? "C" : "F"}
                    </span>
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
