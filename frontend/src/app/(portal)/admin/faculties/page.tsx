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
  const [formData, setFormData] = useState({ name: "", code: "" });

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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/admin/faculties", formData);
      setOpen(false);
      setFormData({ name: "", code: "" });
      fetchFaculties();
    } catch (e) {
      console.error("Failed to create faculty", e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this faculty?")) return;
    try {
      await api.delete(`/admin/faculties/${id}`);
      fetchFaculties();
    } catch (e) {
      console.error("Failed to delete faculty", e);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Faculties</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage all faculties within the university.</p>
        </div>
        
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center">
              <Plus weight="bold" /> Add Faculty
            </MagneticButton>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Faculty</DialogTitle>
              <DialogDescription>Create a new faculty to group departments.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreate} className="space-y-4 py-4">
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
                <MagneticButton intensity={0} type="submit" className="w-full">Save Faculty</MagneticButton>
              </DialogFooter>
            </form>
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
                      <button className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <PencilSimple size={18} />
                      </button>
                      <button onClick={() => handleDelete(f.id)} className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20">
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
