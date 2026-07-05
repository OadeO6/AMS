"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, PencilSimple, Calendar, WarningCircle, CheckCircle } from "@phosphor-icons/react/dist/ssr";

interface Semester {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean;
}

interface AcademicSession {
  id: string;
  name: string;
  semesters?: Semester[];
}

export default function AcademicCalendarPage() {
  const [sessions, setSessions] = useState<AcademicSession[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: "" });

  const [deleteSessionOpen, setDeleteSessionOpen] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<AcademicSession | null>(null);

  const [manageSemestersOpen, setManageSemestersOpen] = useState(false);
  const [selectedSession, setSelectedSession] = useState<AcademicSession | null>(null);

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

  const handleSubmitSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editId) {
        await api.patch(`/admin/academic-sessions/${editId}`, formData);
      } else {
        await api.post("/admin/academic-sessions", formData);
      }
      setOpen(false);
      setFormData({ name: "" });
      setEditId(null);
      fetchSessions();
    } catch (e) {
      console.error(`Failed to ${editId ? "update" : "create"} academic session`, e);
    }
  };

  const handleConfirmDeleteSession = async () => {
    if (!sessionToDelete) return;
    try {
      await api.delete(`/admin/academic-sessions/${sessionToDelete.id}`);
      setDeleteSessionOpen(false);
      fetchSessions();
    } catch (e) {
      console.error("Failed to delete session", e);
    }
  };

  const handleActivateSemester = async (sessionId: string, semesterId: string) => {
    try {
      await api.patch(`/admin/academic-sessions/${sessionId}/semesters/${semesterId}/activate`, {});
      fetchSessions();
      if (selectedSession) {
        setSelectedSession({
          ...selectedSession,
          semesters: selectedSession.semesters?.map(sem => ({
            ...sem,
            is_active: sem.id === semesterId
          }))
        });
      }
    } catch (e) {
      console.error("Failed to activate semester", e);
    }
  };

  const isSessionActive = (s: AcademicSession) => s.semesters?.some(sem => sem.is_active);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Academic Calendar</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage academic sessions and active terms.</p>
        </div>
        
        <Dialog open={open} onOpenChange={(val) => {
          setOpen(val);
          if (!val) {
            setEditId(null);
            setFormData({ name: "" });
          }
        }}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> New Session
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editId ? "Edit Academic Session" : "Create Academic Session"}</DialogTitle>
              <DialogDescription>{editId ? "Update the details of this session." : "Add a new academic session. Semesters will be generated automatically."}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmitSession} className="space-y-4 py-4">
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
                <MagneticButton intensity={0} type="submit" className="w-full">
                  {editId ? "Update Session" : "Save Session"}
                </MagneticButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Delete Session Dialog */}
        <Dialog open={deleteSessionOpen} onOpenChange={setDeleteSessionOpen}>
          <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-display font-bold text-red-600 dark:text-red-500">
                Delete Session
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400">
                Are you sure you want to delete {sessionToDelete?.name}? This will remove all associated semesters and data.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-6">
              <div className="flex gap-3 w-full">
                <MagneticButton intensity={0} type="button" onClick={() => setDeleteSessionOpen(false)} className="w-full bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200">
                  Cancel
                </MagneticButton>
                <MagneticButton intensity={0} type="button" onClick={handleConfirmDeleteSession} className="w-full bg-red-500 hover:bg-red-600 text-white">
                  Delete
                </MagneticButton>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Manage Semesters Dialog */}
        <Dialog open={manageSemestersOpen} onOpenChange={setManageSemestersOpen}>
          <DialogContent className="sm:max-w-[600px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-display font-bold text-lasu-navy dark:text-white">
                Semesters: {selectedSession?.name}
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400">
                Manage the semesters within this session. Only one semester can be active globally.
              </DialogDescription>
            </DialogHeader>
            <div className="py-2 space-y-4">
              {(!selectedSession?.semesters || selectedSession.semesters.length === 0) ? (
                <div className="text-center text-slate-500 py-4">No semesters found.</div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
                        <TableHead className="font-semibold">Semester</TableHead>
                        <TableHead className="font-semibold">Status</TableHead>
                        <TableHead className="text-right font-semibold">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedSession.semesters.map((sem) => (
                        <TableRow key={sem.id} className="border-b border-slate-100 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-900/30">
                          <TableCell className="font-medium text-lasu-navy dark:text-white capitalize">{sem.name}</TableCell>
                          <TableCell>
                            {sem.is_active ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-1 rounded-md">
                                <CheckCircle weight="fill" /> Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md">
                                Inactive
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {!sem.is_active ? (
                              <MagneticButton intensity={0} onClick={() => handleActivateSemester(selectedSession.id, sem.id)} className="px-3 py-1.5 text-xs bg-lasu-navy text-white hover:bg-lasu-blue">
                                Set Active
                              </MagneticButton>
                            ) : (
                              <span className="px-3 py-1.5 text-xs text-slate-400 italic">Current</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 p-3 rounded-xl text-xs flex items-start gap-2 mt-4">
                <WarningCircle size={16} className="mt-0.5 shrink-0" />
                <p>Activating a semester here will automatically deactivate any currently active semester across all academic sessions.</p>
              </div>
            </div>
            <DialogFooter className="mt-2">
              <MagneticButton intensity={0} type="button" onClick={() => setManageSemestersOpen(false)} className="w-full bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200">
                Close
              </MagneticButton>
            </DialogFooter>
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
                    {isSessionActive(s) ? (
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
                      <button 
                        onClick={() => {
                          setSelectedSession(s);
                          setManageSemestersOpen(true);
                        }} 
                        title="Manage Semesters" 
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Calendar size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setEditId(s.id);
                          setFormData({ name: s.name });
                          setOpen(true);
                        }} 
                        title="Edit Session"
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <PencilSimple size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setSessionToDelete(s);
                          setDeleteSessionOpen(true);
                        }}
                        title="Delete Session"
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20"
                      >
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
