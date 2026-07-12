"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr";

export default function CourseGradesPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [grades, setGrades] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchGrades = async () => {
      try {
        const { data } = await api.get(`/student/courses/${courseId}/grades`);
        setGrades(data || null);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchGrades();
  }, [courseId]);

  const calculatedMaxScore = grades?.grades?.reduce((acc: number, curr: any) => acc + (curr.max_score || 0), 0) || 100;

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <CheckCircle weight="duotone" className="text-emerald-500" />
          My Grades
        </h2>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading grades...</div>
      ) : !grades ? (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <p>Your grades for this course are not available yet.</p>
          </div>
        </SpatialCard>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <SpatialCard className="p-6">
              <p className="text-sm font-medium text-slate-500">Cumulative Score</p>
              <h3 className="text-3xl font-bold text-lasu-navy dark:text-white mt-2">
                {grades.summary?.total_score || 0}
                <span className="text-lg text-slate-400">/{calculatedMaxScore}</span>
              </h3>
            </SpatialCard>
            <SpatialCard className="p-6 bg-lasu-gradient text-white">
              <p className="text-sm font-medium opacity-80">Percentage</p>
              <h3 className="text-3xl font-bold mt-2">
                {calculatedMaxScore > 0 
                  ? Math.round(((grades.summary?.total_score || 0) / calculatedMaxScore) * 100) 
                  : 0}%
              </h3>
            </SpatialCard>
          </div>

          <SpatialCard className="p-1">
            <h3 className="text-lg font-bold p-4 border-b border-slate-100 dark:border-slate-800">Task Breakdown</h3>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                  <TableHead>Task Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(grades.grades || []).length > 0 ? (
                  grades.grades.map((b: any, i: number) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium text-lasu-navy dark:text-white">{b.task_title}</TableCell>
                      <TableCell className="text-slate-500 text-sm capitalize">Task</TableCell>
                      <TableCell className="text-right font-bold text-lasu-blue">{b.score} / {b.max_score}</TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-slate-500 py-8">No graded tasks available.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </SpatialCard>
        </div>
      )}
    </div>
  );
}
