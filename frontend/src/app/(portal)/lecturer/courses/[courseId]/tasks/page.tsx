"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  ListChecks, Plus, X, CalendarBlank, Robot, CircleNotch, ArrowRight
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerCourseTasksPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    due_date: "",
    ai_grading: false
  });

  const fetchTasks = async () => {
    try {
      const { data } = await api.get(`/lecturer/courses/${courseId}/tasks`);
      const tasksData = data.tasks || data || [];
      
      const tasksWithCounts = await Promise.all(
        tasksData.map(async (t: any) => {
          try {
            const subRes = await api.get(`/lecturer/courses/${courseId}/tasks/${t.id}/submissions`);
            return {
              ...t,
              submission_count: subRes.data.submissions ? subRes.data.submissions.length : 0
            };
          } catch (e) {
            return { ...t, submission_count: 0 };
          }
        })
      );
      setTasks(tasksWithCounts);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [courseId]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.due_date) {
      alert("Please provide a title and due date.");
      return;
    }

    try {
      setCreating(true);
      const payload = {
        ...formData,
        due_date: new Date(formData.due_date).toISOString(),
        questions: []
      };

      await api.post(`/lecturer/courses/${courseId}/tasks`, payload);
      
      // Reset form and close
      setFormData({ title: "", description: "", due_date: "", ai_grading: false });
      setIsModalOpen(false);
      
      // Refresh list
      setLoading(true);
      await fetchTasks();
    } catch (e) {
      console.error("Failed to create task", e);
      alert("Failed to create task. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4 relative">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <ListChecks weight="duotone" className="text-lasu-blue" />
          Course Tasks
        </h2>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="bg-lasu-blue hover:bg-lasu-blue/90 text-white px-4 py-2 rounded-lg font-medium text-sm transition-colors flex items-center gap-2"
        >
          <Plus size={16} weight="bold" />
          Create Task
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading tasks...</div>
      ) : tasks.length === 0 ? (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <ListChecks size={48} weight="duotone" className="opacity-50" />
            <p>You haven't created any tasks for this course yet.</p>
            <button 
              onClick={() => setIsModalOpen(true)}
              className="mt-2 text-lasu-blue hover:underline text-sm font-medium"
            >
              Create your first task
            </button>
          </div>
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {tasks.map((t) => {
            const isOverdue = new Date(t.due_date) < new Date();
            
            return (
              <SpatialCard key={t.id} className="p-6 flex flex-col justify-between gap-6 hover:border-lasu-blue/50 group transition-all">
                <div>
                  <div className="flex justify-between items-start mb-3">
                    <h3 className="font-bold text-lg text-lasu-navy dark:text-white leading-tight line-clamp-2">{t.title}</h3>
                    {t.ai_grading && (
                      <div className="flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 text-[10px] uppercase font-bold rounded shrink-0">
                        <Robot size={12} weight="fill" />
                        AI Grading
                      </div>
                    )}
                  </div>
                  {t.description && (
                    <p className="text-sm text-slate-500 dark:text-slate-400 line-clamp-2 mb-4">
                      {t.description}
                    </p>
                  )}
                  <div className="flex items-center gap-2 text-sm">
                    <CalendarBlank size={16} className={isOverdue ? "text-red-500" : "text-slate-400"} />
                    <span className={isOverdue ? "text-red-500 font-medium" : "text-slate-500"}>
                      Due: {new Date(t.due_date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
                  <div className="flex flex-col">
                    <span className="text-xs text-slate-500">Submissions</span>
                    <span className="font-bold text-lasu-navy dark:text-white">{t.submission_count ?? 0}</span>
                  </div>
                  
                  <Link href={`/lecturer/courses/${courseId}/tasks/${t.id}`} className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-50 dark:bg-slate-800 text-slate-400 group-hover:bg-lasu-blue group-hover:text-white transition-colors">
                    <ArrowRight size={18} weight="bold" />
                  </Link>
                </div>
              </SpatialCard>
            );
          })}
        </div>
      )}

      {/* Create Task Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Create New Task</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleCreateSubmit} className="p-6 flex flex-col gap-5">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Task Title</label>
                <input 
                  type="text" 
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  placeholder="e.g. Midterm Assignment"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea 
                  value={formData.description}
                  onChange={(e) => setFormData({...formData, description: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue resize-none h-24"
                  placeholder="Instructions for the students..."
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date</label>
                <input 
                  type="datetime-local" 
                  value={formData.due_date}
                  onChange={(e) => setFormData({...formData, due_date: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  required
                />
              </div>

              <div className="flex items-center justify-between p-4 bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/30 rounded-xl mt-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center text-purple-600 dark:text-purple-400">
                    <Robot size={20} weight="fill" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-lasu-navy dark:text-white">Enable AI Grading</h4>
                    <p className="text-xs text-slate-500">Automatically grade submissions based on your marking guide.</p>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={formData.ai_grading}
                    onChange={(e) => setFormData({...formData, ai_grading: e.target.checked})}
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-lasu-blue/20 dark:peer-focus:ring-lasu-blue/10 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-lasu-blue"></div>
                </label>
              </div>

              <div className="mt-4 flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={creating || !formData.title || !formData.due_date}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {creating ? (
                    <><CircleNotch size={16} className="animate-spin" /> Creating...</>
                  ) : (
                    "Create Task"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
