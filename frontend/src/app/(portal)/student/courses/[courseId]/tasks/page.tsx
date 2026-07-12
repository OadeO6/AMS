"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Label } from "@/components/ui/label";
import { ListChecks, UploadSimple, TextAa } from "@phosphor-icons/react/dist/ssr";

export default function CourseTasksPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Submit
  const [submitOpen, setSubmitOpen] = useState(false);
  const [activeTask, setActiveTask] = useState<any>(null);
  const [submissionType, setSubmissionType] = useState<"text" | "file">("text");
  const [submitData, setSubmitData] = useState({ text: "", file: null as File | null });
  const [submitting, setSubmitting] = useState(false);

  const fetchTasks = async () => {
    try {
      setLoading(true);
      const { data } = await api.get(`/student/courses/${courseId}/tasks`);
      setTasks(data.tasks || data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [courseId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask) return;
    
    try {
      setSubmitting(true);
      // Mocking submission since we don't have a real file upload backend yet
      await api.post(`/student/courses/${courseId}/tasks/${activeTask.id}/submit`, { 
        type: submissionType,
        content: submissionType === "text" ? submitData.text : submitData.file?.name
      });
      setSubmitOpen(false);
      setSubmitData({ text: "", file: null });
      fetchTasks();
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <ListChecks weight="duotone" className="text-lasu-blue" />
          Pending Assignments
        </h2>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading assignments...</div>
      ) : tasks.length === 0 ? (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <ListChecks size={48} weight="duotone" className="opacity-50" />
            <p>You have no pending assignments for this course.</p>
          </div>
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {tasks.map((t) => (
            <SpatialCard key={t.id} className="p-6 flex flex-col justify-between gap-6">
              <div>
                <div className="flex justify-between items-start mb-2">
                  <h3 className="font-bold text-lg text-lasu-navy dark:text-white leading-tight">{t.title}</h3>
                  <span className="px-2 py-1 bg-slate-100 dark:bg-slate-800 text-xs font-semibold rounded-md text-slate-500 shrink-0">
                    {t.max_score} pts
                  </span>
                </div>
                <p className="text-sm text-slate-500">
                  Due: {t.due_date ? new Date(t.due_date).toLocaleString() : "No deadline"}
                </p>
              </div>

              {t.status === "submitted" ? (
                <div className="w-full py-2.5 text-center text-sm font-semibold rounded-lg bg-emerald-500/10 text-emerald-600">
                  Submitted
                </div>
              ) : (
                <MagneticButton 
                  intensity={5} 
                  className="w-full text-sm"
                  onClick={() => {
                    setActiveTask(t);
                    setSubmitOpen(true);
                  }}
                >
                  Submit Work
                </MagneticButton>
              )}
            </SpatialCard>
          ))}
        </div>
      )}

      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Submit Assignment</DialogTitle>
            <DialogDescription>Submit your work for: <span className="font-semibold text-lasu-navy dark:text-white">{activeTask?.title}</span></DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-6 py-4">
            <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-1">
              <button 
                type="button"
                onClick={() => setSubmissionType("text")}
                className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-md transition-colors ${submissionType === "text" ? "bg-white dark:bg-slate-700 text-lasu-navy dark:text-white shadow-sm" : "text-slate-500"}`}
              >
                <TextAa size={18} /> Text Entry
              </button>
              <button 
                type="button"
                onClick={() => setSubmissionType("file")}
                className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-md transition-colors ${submissionType === "file" ? "bg-white dark:bg-slate-700 text-lasu-navy dark:text-white shadow-sm" : "text-slate-500"}`}
              >
                <UploadSimple size={18} /> File Upload
              </button>
            </div>

            {submissionType === "text" ? (
              <div className="space-y-2">
                <Label htmlFor="answer">Your Answer</Label>
                <textarea 
                  id="answer"
                  rows={6}
                  value={submitData.text}
                  onChange={e => setSubmitData({ ...submitData, text: e.target.value })}
                  placeholder="Type your answer here..."
                  className="flex w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 py-2 text-sm backdrop-blur-sm transition-all focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-700 dark:text-slate-300 resize-none"
                  required
                />
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Upload File</Label>
                <div className="border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center flex flex-col items-center justify-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                  <UploadSimple size={32} weight="duotone" className="text-slate-400 mb-2" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Click to browse or drag and drop</p>
                  <p className="text-xs text-slate-500 mt-1">PDF, DOCX, ZIP up to 50MB</p>
                  <input 
                    type="file" 
                    className="hidden" 
                    id="file-upload" 
                    onChange={e => setSubmitData({ ...submitData, file: e.target.files?.[0] || null })}
                  />
                  <label htmlFor="file-upload" className="absolute inset-0 cursor-pointer opacity-0"></label>
                </div>
                {submitData.file && (
                  <p className="text-sm text-emerald-600 font-medium text-center mt-2 flex items-center justify-center gap-1">
                    Selected: {submitData.file.name}
                  </p>
                )}
              </div>
            )}

            <DialogFooter>
              <MagneticButton intensity={0} type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Submitting..." : "Submit Assignment"}
              </MagneticButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
