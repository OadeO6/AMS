"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, PencilSimple } from "@phosphor-icons/react/dist/ssr";

interface Faculty {
  id: string;
  name: string;
  code: string;
}

export default function FacultiesPage() {
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: "", code: "" });

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [facultyToDelete, setFacultyToDelete] = useState<{ id: string, name: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchFaculties = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/admin/faculties");
      setFaculties(data.faculties || data || []);
    } catch (e) {
      console.error("Failed to fetch faculties", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFaculties();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editId) {
        await api.patch(`/admin/faculties/${editId}`, formData);
      } else {
        await api.post("/admin/faculties", formData);
      }
      setOpen(false);
      setFormData({ name: "", code: "" });
      setEditId(null);
      fetchFaculties();
    } catch (e) {
      console.error(`Failed to ${editId ? "update" : "create"} faculty`, e);
    }
  };

  const handleConfirmDelete = async () => {
    if (!facultyToDelete) return;
    try {
      await api.delete(`/admin/faculties/${facultyToDelete.id}`);
      setDeleteOpen(false);
      fetchFaculties();
    } catch (e: any) {
      setDeleteError(e.response?.data?.detail || "Failed to delete faculty.");
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Faculties</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage all faculties within the university.</p>
        </div>
        
        <Dialog open={open} onOpenChange={(val) => {
          setOpen(val);
          if (!val) {
            setEditId(null);
            setFormData({ name: "", code: "" });
          }
        }}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> Add Faculty
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editId ? "Edit Faculty" : "Add New Faculty"}</DialogTitle>
              <DialogDescription>{editId ? "Update the details of this faculty." : "Create a new faculty to group departments."}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="name">Faculty Name</Label>
                <Input 
                  id="name" 
                  value={formData.name} 
                  onChange={e => setFormData({ ...formData, name: e.target.value })} 
                  placeholder="e.g. Faculty of Science" 
                  required 
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="code">Faculty Code</Label>
                <Input 
                  id="code" 
                  value={formData.code} 
                  onChange={e => setFormData({ ...formData, code: e.target.value })} 
                  placeholder="e.g. SCI" 
                  required 
                />
              </div>
              <DialogFooter className="mt-6">
                <MagneticButton intensity={0} type="submit" className="w-full">
                  {editId ? "Update Faculty" : "Save Faculty"}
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
                Delete Faculty
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400">
                Are you sure you want to delete {facultyToDelete?.name}? This action cannot be undone.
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
                <MagneticButton intensity={0} type="button" onClick={handleConfirmDelete} className="w-full bg-red-500 hover:bg-red-600 text-white">
                  Delete
                </MagneticButton>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading faculties...</div>
        ) : faculties.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No faculties found. Create one above.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>Code</TableHead>
                <TableHead className="w-full">Name</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {faculties.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium text-lasu-navy dark:text-lasu-blue">{f.code}</TableCell>
                  <TableCell>{f.name}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button 
                        onClick={() => {
                          setEditId(f.id);
                          setFormData({ name: f.name, code: f.code });
                          setOpen(true);
                        }}
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Edit Faculty"
                      >
                        <PencilSimple size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setFacultyToDelete({ id: f.id, name: f.name });
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }} 
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20"
                        title="Delete Faculty"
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
