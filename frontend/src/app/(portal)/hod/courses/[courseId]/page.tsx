"use client";
import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CaretLeft, Plus, Trash, UserPlus, CheckCircle, WarningCircle, Books } from "@phosphor-icons/react/dist/ssr";

interface PageProps {
  params: Promise<{ courseId: string }>;
}

export default function CourseDetailsPage(props: PageProps) {
  const params = use(props.params);
  const { courseId } = params;

  const [course, setCourse] = useState<any>(null);
  const [offerings, setOfferings] = useState<any[]>([]);
  const [lecturers, setLecturers] = useState<any[]>([]);
  const [semesters, setSemesters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [offeringOpen, setOfferingOpen] = useState(false);
  const [semesterId, setSemesterId] = useState("");

  const [assignOpen, setAssignOpen] = useState(false);
  const [activeOfferingId, setActiveOfferingId] = useState("");
  const [selectedLecturerId, setSelectedLecturerId] = useState("");

  const fetchData = async () => {
    try {
      setLoading(true);
      const [courseRes, offeringsRes, lecturersRes, sessionsRes] = await Promise.all([
        api.get(`/hod/courses/${courseId}`),
        api.get(`/hod/courses/${courseId}/offerings`).catch(() => ({ data: [] })),
        api.get(`/hod/lecturers`).catch(() => ({ data: [] })),
        api.get(`/academic-sessions`).catch(() => ({ data: { sessions: [] } }))
      ]);
      setCourse(courseRes.data.course || courseRes.data);
      setOfferings(offeringsRes.data.offerings || offeringsRes.data || []);
      setLecturers(lecturersRes.data.users || lecturersRes.data || []);
      
      const allSemesters = sessionsRes.data.sessions?.flatMap((session: any) => 
        session.semesters.map((sem: any) => ({
          ...sem,
          sessionName: session.name
        }))
      ) || [];
      setSemesters(allSemesters);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [courseId]);

  const handleCreateOffering = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/hod/courses/${courseId}/offerings`, { semester_id: semesterId });
      setOfferingOpen(false);
      setSemesterId("");
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleAssignLecturer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLecturerId) return;
    try {
      await api.post(`/hod/courses/${courseId}/offerings/${activeOfferingId}/assign`, { lecturer_id: selectedLecturerId });
      setAssignOpen(false);
      setSelectedLecturerId("");
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleActivate = async (offeringId: string) => {
    try {
      await api.patch(`/hod/courses/${courseId}/offerings/${offeringId}/activate`, { is_active: true });
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteAssign = async (offeringId: string, lecturerId: string) => {
    if (!confirm("Remove this lecturer?")) return;
    try {
      await api.delete(`/hod/courses/${courseId}/offerings/${offeringId}/assign/${lecturerId}`);
      fetchData();
    } catch (e) {
      console.error(e);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading course details...</div>;
  }

  if (!course) {
    return <div className="p-8 text-center text-red-500">Course not found.</div>;
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4 mb-2">
        <Link href="/hod/courses" className="p-2 bg-white/40 dark:bg-black/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 hover:bg-white dark:hover:bg-slate-900 transition-colors text-slate-500">
          <CaretLeft size={20} weight="bold" />
        </Link>
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-3">
            {course.code} <span className="text-xl font-normal text-slate-400">|</span> {course.title}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">{course.units} Units Course Definition</p>
        </div>
      </div>

      <div className="flex items-center justify-between mt-4">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <Books weight="duotone" className="text-lasu-blue" />
          Course Offerings
        </h2>
        
        <Dialog open={offeringOpen} onOpenChange={setOfferingOpen}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-5 py-2 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> Create Offering
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Course Offering</DialogTitle>
              <DialogDescription>Open this course for a specific semester.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateOffering} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="semester">Select Semester</Label>
                <select
                  id="semester"
                  value={semesterId}
                  onChange={e => setSemesterId(e.target.value)}
                  className="flex h-11 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 text-sm backdrop-blur-sm transition-all focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-700 dark:text-slate-300"
                  required
                >
                  <option value="" disabled>Choose a semester...</option>
                  {semesters.map(s => (
                    <option key={s.id} value={s.id} className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">
                      {s.sessionName} - {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <DialogFooter className="mt-6">
                <MagneticButton intensity={0} type="submit" className="w-full">Open Course</MagneticButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {offerings.length === 0 ? (
        <SpatialCard className="p-8 text-center text-slate-500">
          No offerings currently exist for this course. Click the button above to create one.
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {offerings.map(offering => (
            <SpatialCard key={offering.id} className="p-6 flex flex-col gap-6">
              <div className="flex justify-between items-start border-b border-slate-100 dark:border-slate-800/50 pb-4">
                <div>
                  <h3 className="font-bold text-lg text-lasu-navy dark:text-white">
                    {semesters.find(s => s.id === offering.semester_id)
                      ? `${semesters.find(s => s.id === offering.semester_id).sessionName} - ${semesters.find(s => s.id === offering.semester_id).name}`
                      : offering.semester?.name 
                        ? `${offering.semester.academic_session || ''} - ${offering.semester.name}`
                        : "Semester ID: " + offering.semester_id}
                  </h3>
                  <div className="mt-1 flex items-center gap-2">
                    {offering.is_active ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-xs font-semibold">
                        <CheckCircle weight="fill" /> Active Offering
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-xs font-semibold">
                        Inactive
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  {!offering.is_active && (
                    <button onClick={() => handleActivate(offering.id)} className="px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 dark:bg-emerald-900/20 dark:hover:bg-emerald-900/40 transition-colors">
                      Activate
                    </button>
                  )}
                  <button 
                    onClick={() => {
                      setActiveOfferingId(offering.id);
                      setAssignOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-lasu-blue/10 text-lasu-blue rounded-lg hover:bg-lasu-blue/20 transition-colors"
                  >
                    <UserPlus weight="bold" /> Assign Lecturer
                  </button>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-3">Assigned Lecturers</h4>
                {!offering.lecturers || offering.lecturers.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-slate-400 text-sm">
                    No lecturers assigned to this offering yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {offering.lecturers.map((lecturerId: string) => {
                      const l = lecturers.find(lec => lec.id === lecturerId);
                      if (!l) return null;
                      return (
                        <div key={l.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                          <div className="flex flex-col">
                            <span className="font-medium text-sm text-lasu-navy dark:text-white">{l.first_name} {l.last_name}</span>
                          </div>
                          <button onClick={() => handleDeleteAssign(offering.id, l.id)} className="text-red-400 hover:text-red-600 p-1 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors" title="Remove Lecturer">
                            <Trash size={16} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </SpatialCard>
          ))}
        </div>
      )}

      {/* Assign Lecturer Dialog */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Lecturer</DialogTitle>
            <DialogDescription>Assign a department lecturer to teach this offering.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAssignLecturer} className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="lecturer">Select Lecturer</Label>
              <select
                id="lecturer"
                value={selectedLecturerId}
                onChange={e => setSelectedLecturerId(e.target.value)}
                className="flex h-11 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 text-sm backdrop-blur-sm transition-all focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-700 dark:text-slate-300"
                required
              >
                <option value="" disabled>Choose a lecturer...</option>
                {lecturers.map(l => (
                  <option key={l.id} value={l.id} className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">
                    {l.first_name} {l.last_name}
                  </option>
                ))}
              </select>
            </div>
            <DialogFooter className="mt-6">
              <MagneticButton intensity={0} type="submit" className="w-full">Assign to Course</MagneticButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
