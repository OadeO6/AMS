"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, Brain, ListChecks } from "@phosphor-icons/react/dist/ssr";

export default function CourseTasksPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Task
  const [createOpen, setCreateOpen] = useState(false);
  const [formData, setFormData] = useState({ title: "", max_score: 100, due_date: "" });

  // AI Settings
  const [aiOpen, setAiOpen] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState("");
  const [aiData, setAiData] = useState({ marking_guide: "", auto_grade: false });

  const fetchTasks = async () => {
    try {
      setLoading(true);
      const { data } = await api.get(`/lecturer/courses/${courseId}/tasks`);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/lecturer/courses/${courseId}/tasks`, formData);
      setCreateOpen(false);
      setFormData({ title: "", max_score: 100, due_date: "" });
      fetchTasks();
    } catch (e) {
      console.error(e);
    }
  };

  const handleAiSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/lecturer/courses/${courseId}/tasks/${activeTaskId}/marking-guide`, { content: aiData.marking_guide });
      await api.patch(`/lecturer/courses/${courseId}/tasks/${activeTaskId}/ai-grading`, { enabled: aiData.auto_grade });
      setAiOpen(false);
      fetchTasks();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <ListChecks weight="duotone" className="text-lasu-blue" />
          Assignments & Tasks
        </h2>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-5 py-2 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> Create Task
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New Task</DialogTitle>
              <DialogDescription>Create a new assignment or quiz.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="title">Task Title</Label>
                <Input 
                  id="title" 
                  value={formData.title} 
                  onChange={e => setFormData({ ...formData, title: e.target.value })} 
                  placeholder="e.g. Midterm Quiz" 
                  required 
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="score">Max Score</Label>
                  <Input 
                    id="score" 
                    type="number"
                    value={formData.max_score} 
                    onChange={e => setFormData({ ...formData, max_score: Number(e.target.value) })} 
                    required 
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="due">Due Date</Label>
                  <Input 
                    id="due" 
                    type="date"
                    value={formData.due_date} 
                    onChange={e => setFormData({ ...formData, due_date: e.target.value })} 
                    required 
                  />
                </div>
              </div>
              <DialogFooter className="mt-6">
                <MagneticButton intensity={0} type="submit" className="w-full">Create</MagneticButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading tasks...</div>
        ) : tasks.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No tasks created yet.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead className="w-full">Task</TableHead>
                <TableHead>Due Date</TableHead>
                <TableHead>Max Score</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium text-lasu-navy dark:text-white">{t.title}</TableCell>
                  <TableCell className="text-slate-500 text-sm">{t.due_date ? new Date(t.due_date).toLocaleDateString() : "N/A"}</TableCell>
                  <TableCell className="font-semibold text-lasu-blue">{t.max_score}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button 
                        onClick={() => {
                          setActiveTaskId(t.id);
                          setAiData({ marking_guide: t.marking_guide || "", auto_grade: !!t.ai_grading_enabled });
                          setAiOpen(true);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-purple-500/10 text-purple-600 rounded-lg hover:bg-purple-500/20 transition-colors"
                      >
                        <Brain weight="bold" /> AI Grading
                      </button>
                      <button className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Trash size={18} />
                      </button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SpatialCard>

      <Dialog open={aiOpen} onOpenChange={setAiOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Brain className="text-purple-500" /> AI Grading Configuration</DialogTitle>
            <DialogDescription>Provide a rubric or marking guide for the AI to auto-grade submissions.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAiSave} className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="guide">Marking Guide / Rubric</Label>
              <textarea 
                id="guide"
                rows={5}
                value={aiData.marking_guide}
                onChange={e => setAiData({ ...aiData, marking_guide: e.target.value })}
                placeholder="e.g. 5 marks for correct formula, 5 marks for final answer..."
                className="flex w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 py-2 text-sm backdrop-blur-sm transition-all focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-700 dark:text-slate-300 resize-none"
              />
            </div>
            <div className="flex items-center gap-3">
              <input 
                type="checkbox" 
                id="auto"
                checked={aiData.auto_grade}
                onChange={e => setAiData({ ...aiData, auto_grade: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-lasu-blue focus:ring-lasu-blue"
              />
              <Label htmlFor="auto" className="cursor-pointer">Enable automatic AI grading on submission</Label>
            </div>
            <DialogFooter className="mt-6">
              <MagneticButton intensity={0} type="submit" className="w-full bg-purple-600 hover:bg-purple-700 shadow-purple-500/20">Save AI Config</MagneticButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
