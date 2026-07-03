"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, PencilSimple, CheckCircle } from "@phosphor-icons/react/dist/ssr";

interface AcademicSession {
  id: string;
  name: string; // e.g. "2023/2024"
  is_active: boolean;
}

export default function AcademicCalendarPage() {
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({ name: "" });

  const fetchSessions = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/admin/academic-sessions");
      setSessions(data.sessions || data || []);
    } catch (e) {
      console.error("Failed to fetch academic sessions", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/admin/academic-sessions", formData);
      setOpen(false);
      setFormData({ name: "" });
      fetchSessions();
    } catch (e) {
      console.error("Failed to create academic session", e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this session?")) return;
    try {
      await api.delete(`/admin/academic-sessions/${id}`);
      fetchSessions();
    } catch (e) {
      console.error("Failed to delete session", e);
    }
  };

  const handleActivate = async (id: string) => {
    if (!confirm("Are you sure you want to activate this session? All other sessions will become inactive.")) return;
    try {
      await api.patch(`/admin/academic-sessions/${id}`, { is_active: true });
      fetchSessions();
    } catch (e) {
      console.error("Failed to activate session", e);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Academic Calendar</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage academic sessions and active terms.</p>
        </div>
        
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> New Session
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Academic Session</DialogTitle>
              <DialogDescription>Add a new academic session (e.g. "2024/2025").</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="name">Session Name</Label>
                <Input 
                  id="name" 
                  value={formData.name} 
                  onChange={e => setFormData({ ...formData, name: e.target.value })} 
                  placeholder="e.g. 2024/2025" 
                  required 
                />
              </div>
              <DialogFooter className="mt-6">
                <MagneticButton intensity={0} type="submit" className="w-full">Save Session</MagneticButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading sessions...</div>
        ) : sessions.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No sessions found. Create one above.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead className="w-full">Session Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium text-lasu-navy dark:text-lasu-blue">{s.name}</TableCell>
                  <TableCell>
                    {s.is_active ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-lasu-blue/10 text-lasu-blue text-xs font-semibold tracking-wide uppercase">
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-xs font-semibold tracking-wide uppercase">
                        Inactive
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {!s.is_active && (
                         <button onClick={() => handleActivate(s.id)} title="Set as Active Session" className="p-2 text-slate-400 hover:text-emerald-500 transition-colors rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20">
                          <CheckCircle size={18} />
                        </button>
                      )}
                      <button className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <PencilSimple size={18} />
                      </button>
                      <button onClick={() => handleDelete(s.id)} className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20">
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
    </div>
  );
}
