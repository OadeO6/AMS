"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  CalendarCheck, Clock, MapPin, Users, Plus, X, 
  CircleNotch, ArrowRight, DotsThree, Trash, PencilSimple 
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerCourseSessionsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    scheduled_at: "",
    venue: "",
    notes: ""
  });

  const fetchSessions = async () => {
    try {
      const { data } = await api.get(`/lecturer/courses/${courseId}/sessions`);
      const sortedSessions = (data.sessions || data || []).sort(
        (a: any, b: any) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime()
      );
      setSessions(sortedSessions);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, [courseId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title || !formData.scheduled_at) {
      alert("Please enter title and date/time.");
      return;
    }

    setSubmitting(true);
    try {
      // Ensure date is valid ISO
      const payload = {
        ...formData,
        scheduled_at: new Date(formData.scheduled_at).toISOString()
      };
      
      await api.post(`/lecturer/courses/${courseId}/sessions`, payload);
      
      // Reset form and close modal
      setIsModalOpen(false);
      setFormData({ title: "", scheduled_at: "", venue: "", notes: "" });
      
      // Refresh list
      setLoading(true);
      await fetchSessions();
    } catch (e) {
      console.error("Failed to create session", e);
      alert("Failed to create session. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string, scheduledAt: string) => {
    const isPast = new Date(scheduledAt) < new Date();
    if (status === "cancelled") {
      return <span className="px-2 py-1 bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 text-xs font-bold rounded uppercase">Cancelled</span>;
    }
    if (status === "completed") {
      return <span className="px-2 py-1 bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 text-xs font-bold rounded uppercase">Completed</span>;
    }
    if (isPast) {
      return <span className="px-2 py-1 bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 text-xs font-bold rounded uppercase">Overdue</span>;
    }
    return <span className="px-2 py-1 bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 text-xs font-bold rounded uppercase">Upcoming</span>;
  };

  return (
    <div className="flex flex-col gap-6 mt-4 relative">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <CalendarCheck weight="duotone" className="text-lasu-blue" />
          Class Sessions
        </h2>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="bg-lasu-blue hover:bg-lasu-blue/90 text-white px-4 py-2 rounded-lg font-medium text-sm transition-colors flex items-center gap-2"
        >
          <Plus size={16} weight="bold" />
          Schedule Class
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading sessions...</div>
      ) : sessions.length === 0 ? (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <CalendarCheck size={48} weight="duotone" className="opacity-50" />
            <p>No class sessions have been scheduled yet.</p>
            <button 
              onClick={() => setIsModalOpen(true)}
              className="mt-2 text-lasu-blue font-medium hover:underline"
            >
              Schedule your first class
            </button>
          </div>
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sessions.map((session) => (
            <SpatialCard key={session.id} className="p-0 flex flex-col overflow-hidden group hover:border-lasu-blue/50 transition-colors">
              <div className="p-5 flex-1">
                <div className="flex justify-between items-start mb-3">
                  {getStatusBadge(session.status, session.scheduled_at)}
                  
                  <div className="flex items-center gap-1">
                    <button className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-lasu-navy dark:hover:bg-slate-800 dark:hover:text-white transition-colors">
                      <PencilSimple size={16} />
                    </button>
                    <button className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 transition-colors">
                      <Trash size={16} />
                    </button>
                  </div>
                </div>
                
                <h3 className="text-lg font-bold text-lasu-navy dark:text-white mb-2">{session.title}</h3>
                
                <div className="flex flex-col gap-2 mt-4 text-sm text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-2">
                    <Clock size={16} className="text-slate-400" />
                    <span>{new Date(session.scheduled_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  {session.venue && (
                    <div className="flex items-center gap-2">
                      <MapPin size={16} className="text-slate-400" />
                      <span>{session.venue}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-slate-400" />
                    <span>{session.attendance_count || 0} Attended</span>
                  </div>
                </div>
              </div>
              
              <div className="bg-slate-50 dark:bg-slate-900/50 p-4 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <span className="text-xs text-slate-500 font-medium">
                  {session.notes ? "Has Notes" : ""}
                </span>
                <Link 
                  href={`/lecturer/courses/${courseId}/sessions/${session.id}`}
                  className="text-lasu-blue text-sm font-semibold flex items-center gap-1 hover:gap-2 transition-all"
                >
                  Mark / View Attendance <ArrowRight size={14} weight="bold" />
                </Link>
              </div>
            </SpatialCard>
          ))}
        </div>
      )}

      {/* Schedule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Schedule Class</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Topic / Title <span className="text-red-500">*</span></label>
                <input 
                  type="text" 
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  placeholder="e.g. Week 1: Introduction to Systems"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Date & Time <span className="text-red-500">*</span></label>
                <input 
                  type="datetime-local" 
                  value={formData.scheduled_at}
                  onChange={(e) => setFormData({...formData, scheduled_at: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Venue</label>
                <input 
                  type="text" 
                  value={formData.venue}
                  onChange={(e) => setFormData({...formData, venue: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  placeholder="e.g. Hall C, 3rd Floor"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Notes / Instructions (Optional)</label>
                <textarea 
                  value={formData.notes}
                  onChange={(e) => setFormData({...formData, notes: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue min-h-[80px] resize-none"
                  placeholder="e.g. Please bring your laptops for the practical session."
                />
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
                  disabled={submitting || !formData.title || !formData.scheduled_at}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {submitting ? (
                    <><CircleNotch size={16} className="animate-spin" /> Scheduling...</>
                  ) : (
                    "Schedule Class"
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
