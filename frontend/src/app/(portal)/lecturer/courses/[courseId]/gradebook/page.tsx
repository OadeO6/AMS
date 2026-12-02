"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Table as TableIcon, PencilSimple, X, CircleNotch } from "@phosphor-icons/react/dist/ssr";
import { PaperImportDialog } from "@/components/paper-import-dialog";

export default function CourseGradebookPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [grades, setGrades] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [editingStudent, setEditingStudent] = useState<any>(null);
  const [overrideData, setOverrideData] = useState({ manual_grade: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [tasks, setTasks] = useState<any[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importTaskId, setImportTaskId] = useState<string>("");

  const fetchGradebook = async () => {
    try {
      setLoading(true);
      
      const [studentsRes, tasksRes, gradebookRes] = await Promise.all([
        api.get(`/lecturer/courses/${courseId}/students`),
        api.get(`/lecturer/courses/${courseId}/tasks`),
        api.get(`/lecturer/courses/${courseId}/gradebook`),
      ]);
      
      const allStudents = studentsRes.data.students || [];
      const allTasks = tasksRes.data.tasks || [];
      setTasks(allTasks);
      const overrides = gradebookRes.data.students || [];
      
      const submissionsByTask = await Promise.all(
        allTasks.map(async (t: any) => {
          try {
            const subRes = await api.get(`/lecturer/courses/${courseId}/tasks/${t.id}/submissions`);
            return { taskId: t.id, submissions: subRes.data.submissions || [] };
          } catch (e) {
            return { taskId: t.id, submissions: [] };
          }
        })
      );

      const assembledGrades = allStudents.map((student: any) => {
        const override = overrides.find((o: any) => o.student_id === student.id) || {};
        
        const studentTasks = allTasks.map((task: any) => {
          const taskSubmissions = submissionsByTask.find(st => st.taskId === task.id)?.submissions || [];
          const submission = taskSubmissions.find((s: any) => s.student_id === student.id);
          return {
            taskId: task.id,
            title: task.title,
            hasSubmission: !!submission,
            score: submission && submission.total_score !== null ? submission.total_score : null,
            maxScore: task.total_score || 0
          };
        });
        
        let totalAchieved = 0;
        let totalMax = 0;
        studentTasks.forEach((t: any) => {
          if (t.score !== null) totalAchieved += t.score;
          totalMax += t.maxScore;
        });
        
        const average = totalMax > 0 ? (totalAchieved / totalMax) * 100 : 0;
        const grade = average >= 70 ? "A" : average >= 60 ? "B" : average >= 50 ? "C" : "F";
        
        return {
          student_id: student.id,
          matric_num: student.matric_num,
          name: `${student.first_name || ''} ${student.last_name || ''}`.trim() || 'Unknown',
          tasks: studentTasks,
          total_score: average,
          average: average,
          grade: grade,
          manual_grade: override.manual_grade,
          notes: override.notes
        };
      });

      setGrades(assembledGrades);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGradebook();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  const handleOpenOverride = (student: any) => {
    setEditingStudent(student);
    setOverrideData({
      manual_grade: student.manual_grade || "",
      notes: student.notes || ""
    });
  };

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    try {
      setSaving(true);
      const payload = {
        manual_grade: overrideData.manual_grade || null,
        notes: overrideData.notes || null
      };
      await api.patch(`/lecturer/courses/${courseId}/gradebook/${editingStudent.student_id}`, payload);
      setEditingStudent(null);
      await fetchGradebook();
    } catch (error) {
      console.error("Failed to update gradebook entry", error);
      alert("Failed to save grade override.");
    } finally {
      setSaving(false);
    }
  };

  // Dynamically extract unique tasks across all students to form table headers
  const taskMap = new Map();
  grades.forEach(g => {
    g.tasks?.forEach((t: any) => {
      if (!taskMap.has(t.taskId)) {
        taskMap.set(t.taskId, t.title);
      }
    });
  });
  const taskCols = Array.from(taskMap.entries()).map(([id, title]) => ({ id, title }));

  const handleExportCSV = () => {
    if (!grades.length) return;
    
    const headers = ["Student Name", "Matric Number"];
    taskCols.forEach(col => headers.push(col.title));
    headers.push("Calculated Average", "Calculated Grade", "Manual Grade", "Notes");

    const rows = grades.map(g => {
      const rowData = [
        g.name || "Unknown",
        g.matric_num || "N/A",
      ];
      
      taskCols.forEach(col => {
        const taskData = g.tasks?.find((t: any) => t.taskId === col.id);
        if (!taskData) {
          rowData.push("-");
        } else if (!taskData.hasSubmission) {
          rowData.push("Missing");
        } else if (taskData.score === null) {
          rowData.push("Ungraded");
        } else {
          rowData.push(taskData.score);
        }
      });
      
      rowData.push(
        g.average.toFixed(1),
        g.grade || "-",
        g.manual_grade || "-",
        g.notes ? g.notes.replace(/"/g, '""') : "-"
      );
      
      return rowData.map(val => `"${val}"`).join(",");
    });

    const csvContent = [headers.map(h => `"${h}"`).join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `Gradebook_${courseId}.csv`);
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <TableIcon weight="duotone" className="text-lasu-blue" />
          Master Gradebook
        </h2>
        <div className="flex gap-2">
        <button
          onClick={() => setImportOpen(true)}
          className="px-5 py-2 text-sm font-semibold rounded-xl border border-lasu-blue text-lasu-blue hover:bg-lasu-blue/5 transition-colors"
        >
          Import Paper Mark Sheet
        </button>
        <button 
          onClick={handleExportCSV}
          className="px-5 py-2 text-sm font-semibold rounded-xl bg-lasu-blue/10 text-lasu-blue hover:bg-lasu-blue/20 transition-colors"
        >
          Export to CSV
        </button>
        </div>
      </div>

      <PaperImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import paper CA mark sheet"
        description="Upload marks recorded offline as a CSV/Excel file (matric number + score columns), or a scan/photo of the paper mark sheet. Imported scores are saved as lecturer-finalised scores for the selected task."
        previewUrl={importTaskId ? `/lecturer/courses/${courseId}/tasks/${importTaskId}/marks/import/preview` : null}
        confirmLabel="Save marks"
        onConfirm={async (_preview, rows) => {
          await api.post(`/lecturer/courses/${courseId}/tasks/${importTaskId}/marks/import`, {
            records: rows.map(r => ({ student_id: r.student_id, score: r.score })),
          });
          await fetchGradebook();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Assessment / task these marks belong to</span>
          <select
            value={importTaskId}
            onChange={e => setImportTaskId(e.target.value)}
            className="px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950"
          >
            <option value="">Select a task…</option>
            {tasks.map(t => (
              <option key={t.id} value={t.id}>
                {t.title}{t.total_score ? ` (max ${t.total_score})` : ""}
              </option>
            ))}
          </select>
          {tasks.length === 0 && (
            <span className="text-xs text-slate-500">Create a task for this CA first (e.g. &quot;CA Test 1&quot;), then import its marks.</span>
          )}
        </label>
      </PaperImportDialog>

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
                {taskCols.map(col => (
                  <TableHead key={col.id} className="text-right">{col.title}</TableHead>
                ))}
                <TableHead className="text-right">Total Score</TableHead>
                <TableHead className="text-right">Average</TableHead>
                <TableHead className="text-center">Final Grade</TableHead>
                <TableHead className="text-center w-[100px]">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grades.map((g, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <div className="font-medium text-lasu-navy dark:text-white">{g.name || "Unknown"}</div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5">{g.matric_num || <span className="italic text-slate-400">N/A</span>}</div>
                  </TableCell>
                  
                  {taskCols.map(col => {
                    const taskData = g.tasks?.find((t: any) => t.taskId === col.id);
                    if (!taskData) return <TableCell key={col.id} className="text-right">-</TableCell>;
                    
                    if (!taskData.hasSubmission) {
                      return <TableCell key={col.id} className="text-right text-slate-400 dark:text-slate-500 text-xs">Missing</TableCell>;
                    }
                    
                    if (taskData.score === null) {
                      return <TableCell key={col.id} className="text-right text-orange-500 dark:text-orange-400 text-xs italic">Ungraded</TableCell>;
                    }
                    
                    return (
                      <TableCell key={col.id} className="text-right text-slate-600 dark:text-slate-300 font-medium">
                        {taskData.score} <span className="text-slate-400 text-xs font-normal">/ {taskData.maxScore}</span>
                      </TableCell>
                    );
                  })}
                  
                  <TableCell className="text-right font-bold text-lasu-navy dark:text-white">
                    {g.total_score.toFixed(1)}
                  </TableCell>
                  <TableCell className="text-right font-medium text-slate-600 dark:text-slate-300">
                    {g.average.toFixed(1)}%
                  </TableCell>
                  <TableCell className="text-center">
                    <span className={`inline-flex items-center justify-center min-w-[2rem] px-2 h-8 rounded-full text-xs font-bold ${
                      g.manual_grade 
                        ? "bg-purple-500/10 text-purple-600 ring-1 ring-purple-500/30" 
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}>
                      {g.manual_grade || g.grade || "-"}
                    </span>
                    {g.manual_grade && (
                      <div className="text-[10px] text-purple-500 font-medium mt-1">Overridden</div>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    <button 
                      onClick={() => handleOpenOverride(g)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-lasu-blue hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      title="Override Grade"
                    >
                      <PencilSimple size={16} weight="bold" />
                    </button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SpatialCard>

      {/* Override Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden ring-1 ring-slate-200 dark:ring-slate-800">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-lg text-lasu-navy dark:text-white">Override Grade</h3>
              <button 
                onClick={() => setEditingStudent(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-md transition-colors"
              >
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleOverrideSubmit} className="p-5 flex flex-col gap-4">
              <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-100 dark:border-slate-800 mb-2">
                <div className="text-xs text-slate-500 mb-1">Student</div>
                <div className="font-semibold text-lasu-navy dark:text-white">{editingStudent.name}</div>
                <div className="flex gap-4 mt-2">
                  <div>
                    <span className="text-xs text-slate-500">Calculated Total: </span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">{editingStudent.total_score.toFixed(1)}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500">Calculated Grade: </span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">{editingStudent.grade || "-"}</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Manual Grade <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <select
                  value={overrideData.manual_grade}
                  onChange={(e) => setOverrideData({...overrideData, manual_grade: e.target.value})}
                  className="w-full px-3 py-2.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-lasu-blue/50"
                >
                  <option value="">-- Use Calculated Grade --</option>
                  <option value="A">A (70-100)</option>
                  <option value="B">B (60-69)</option>
                  <option value="C">C (50-59)</option>
                  <option value="F">F (0-49)</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Lecturer Notes
                </label>
                <textarea
                  value={overrideData.notes}
                  onChange={(e) => setOverrideData({...overrideData, notes: e.target.value})}
                  className="w-full px-3 py-2.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-lasu-blue/50 min-h-[80px] resize-none"
                  placeholder="Reason for override or general notes..."
                />
              </div>

              <div className="mt-2 flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {saving ? <CircleNotch size={16} className="animate-spin" /> : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
