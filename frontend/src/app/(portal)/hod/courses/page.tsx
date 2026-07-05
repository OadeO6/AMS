"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, PencilSimple, ArrowRight } from "@phosphor-icons/react/dist/ssr";

interface CourseDef {
  id: string;
  title: string;
  code: string;
  units: number;
  total_offerings: number;
}

export default function HODCoursesPage() {
  const [courses, setCourses] = useState<CourseDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ title: "", code: "", units: 3 });
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [courseToDelete, setCourseToDelete] = useState<{ id: string, code: string, totalOfferings: number } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchCourses = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/hod/courses");
      setCourses(data.courses || data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCourses();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editId) {
        await api.patch(`/hod/courses/${editId}`, formData);
      } else {
        await api.post("/hod/courses", formData);
      }
      setOpen(false);
      setEditId(null);
      setFormData({ title: "", code: "", units: 3 });
      fetchCourses();
    } catch (e) {
      console.error(e);
    }
  };

  const handleConfirmDelete = async () => {
    if (!courseToDelete) return;
    try {
      await api.delete(`/hod/courses/${courseToDelete.id}`);
      setDeleteOpen(false);
      fetchCourses();
    } catch (e: any) {
      setDeleteError(e.response?.data?.detail || "Failed to delete course.");
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Course Catalog</h1>
          <p className="text-slate-500 dark:text-slate-400">Define the courses available in your department.</p>
        </div>
        
        <Dialog open={open} onOpenChange={(v) => {
            setOpen(v);
            if (!v) {
              setEditId(null);
              setFormData({ title: "", code: "", units: 3 });
            }
          }}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> Add Course
            </MagneticButton>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-display font-bold text-lasu-navy dark:text-white">
                {editId ? "Edit Course Definition" : "Create Course Definition"}
              </DialogTitle>
              <DialogDescription>
                {editId ? "Update the details for this course definition." : "Add a new course to your department's catalog."}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="title">Course Title</Label>
                <Input 
                  id="title" 
                  value={formData.title} 
                  onChange={e => setFormData({ ...formData, title: e.target.value })} 
                  placeholder="e.g. Introduction to Programming" 
                  required 
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="code">Course Code</Label>
                  <Input 
                    id="code" 
                    value={formData.code} 
                    onChange={e => setFormData({ ...formData, code: e.target.value })} 
                    placeholder="e.g. CSC101" 
                    required 
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="units">Units</Label>
                  <Input 
                    id="units" 
                    type="number"
                    value={formData.units} 
                    onChange={e => setFormData({ ...formData, units: Number(e.target.value) })} 
                    placeholder="e.g. 3" 
                    min={1}
                    max={10}
                    required 
                  />
                </div>
              </div>
              <DialogFooter className="mt-6">
                <MagneticButton intensity={0} type="submit" className="w-full">
                    {editId ? "Save Changes" : "Create Course"}
                </MagneticButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-display font-bold text-red-600 dark:text-red-500">
                Delete Course Definition
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400">
                {courseToDelete?.totalOfferings! > 0 
                  ? `Cannot delete ${courseToDelete?.code}. This course has ${courseToDelete?.totalOfferings} existing offerings.`
                  : `Are you sure you want to delete ${courseToDelete?.code}? This action cannot be undone.`}
              </DialogDescription>
            </DialogHeader>
            {deleteError && (
              <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 p-3 rounded-xl text-sm mt-2">
                {deleteError}
              </div>
            )}
            <DialogFooter className="mt-6">
              <div className="flex gap-3 w-full">
                <MagneticButton intensity={0} type="button" onClick={() => setDeleteOpen(false)} className="w-full bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200">
                  Cancel
                </MagneticButton>
                {courseToDelete?.totalOfferings === 0 && (
                  <MagneticButton intensity={0} type="button" onClick={handleConfirmDelete} className="w-full bg-red-500 hover:bg-red-600 text-white">
                    Delete
                  </MagneticButton>
                )}
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading courses...</div>
        ) : courses.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No courses defined yet.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>Code</TableHead>
                <TableHead className="w-full">Title</TableHead>
                <TableHead>Units</TableHead>
                <TableHead>Offerings</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {courses.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium text-lasu-navy dark:text-lasu-blue">{c.code}</TableCell>
                  <TableCell>{c.title}</TableCell>
                  <TableCell>{c.units}</TableCell>
                  <TableCell>
                    <span className="px-2 py-1 bg-slate-100 dark:bg-zinc-800 rounded-md text-xs font-medium">
                      {c.total_offerings || 0}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Link href={`/hod/courses/${c.id}`} className="p-2 text-slate-400 hover:text-emerald-500 transition-colors rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20" title="Manage Offerings">
                        <ArrowRight size={18} weight="bold" />
                      </Link>
                      <button 
                        onClick={() => {
                          setFormData({ title: c.title, code: c.code, units: c.units });
                          setEditId(c.id);
                          setOpen(true);
                        }}
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Edit Course Definition"
                      >
                        <PencilSimple size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setCourseToDelete({ id: c.id, code: c.code, totalOfferings: c.total_offerings });
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }} 
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20" 
                        title="Delete Course"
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
