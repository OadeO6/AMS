"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash, PencilSimple, UserCirclePlus } from "@phosphor-icons/react/dist/ssr";

interface Faculty {
  id: string;
  name: string;
  code: string;
}

interface Department {
  id: string;
  name: string;
  code: string;
  hod?: { id: string; name: string };
}

export default function DepartmentsPage() {
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [selectedFacultyId, setSelectedFacultyId] = useState<string>("");
  
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);
  
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({ name: "", code: "" });

  useEffect(() => {
    const fetchFaculties = async () => {
      try {
        const { data } = await api.get("/admin/faculties");
        const list = data.faculties || data || [];
        setFaculties(list);
        if (list.length > 0) {
          setSelectedFacultyId(list[0].id);
        }
      } catch (e) {
        console.error("Failed to fetch faculties", e);
      }
    };
    fetchFaculties();
  }, []);

  const fetchDepartments = async (facultyId: string) => {
    if (!facultyId) return;
    try {
      setLoading(true);
      const { data } = await api.get(`/admin/faculties/${facultyId}/departments`);
      setDepartments(data.departments || data || []);
    } catch (e) {
      console.error("Failed to fetch departments", e);
      setDepartments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDepartments(selectedFacultyId);
  }, [selectedFacultyId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacultyId) return;
    try {
      await api.post(`/admin/faculties/${selectedFacultyId}/departments`, formData);
      setOpen(false);
      setFormData({ name: "", code: "" });
      fetchDepartments(selectedFacultyId);
    } catch (e) {
      console.error("Failed to create department", e);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this department?")) return;
    try {
      await api.delete(`/admin/faculties/${selectedFacultyId}/departments/${id}`);
      fetchDepartments(selectedFacultyId);
    } catch (e) {
      console.error("Failed to delete department", e);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Departments</h1>
          <p className="text-slate-500 dark:text-slate-400">Manage departments and assign H.O.Ds.</p>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="w-64">
            <select 
              value={selectedFacultyId}
              onChange={(e) => setSelectedFacultyId(e.target.value)}
              className="flex h-12 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-4 text-sm backdrop-blur-sm transition-all focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-700 dark:text-slate-300"
            >
              <option value="" disabled>Select a Faculty...</option>
              {faculties.map(f => (
                <option key={f.id} value={f.id} className="text-slate-900 bg-white dark:bg-slate-900">{f.name}</option>
              ))}
            </select>
          </div>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center" disabled={!selectedFacultyId}>
                <Plus weight="bold" /> Add Department
              </MagneticButton>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add New Department</DialogTitle>
                <DialogDescription>Create a new department under the selected faculty.</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Department Name</Label>
                  <Input 
                    id="name" 
                    value={formData.name} 
                    onChange={e => setFormData({ ...formData, name: e.target.value })} 
                    placeholder="e.g. Computer Science" 
                    required 
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="code">Department Code</Label>
                  <Input 
                    id="code" 
                    value={formData.code} 
                    onChange={e => setFormData({ ...formData, code: e.target.value })} 
                    placeholder="e.g. CSC" 
                    required 
                  />
                </div>
                <DialogFooter className="mt-6">
                  <MagneticButton intensity={0} type="submit" className="w-full">Save Department</MagneticButton>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading departments...</div>
        ) : !selectedFacultyId ? (
          <div className="p-8 text-center text-slate-500">Please select a faculty to view departments.</div>
        ) : departments.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No departments found for this faculty.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>H.O.D</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {departments.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium text-lasu-navy dark:text-lasu-blue">{d.code}</TableCell>
                  <TableCell>{d.name}</TableCell>
                  <TableCell>
                    {d.hod ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-600 text-xs font-medium">
                        {d.hod.name}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                        Unassigned
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button title="Assign HOD" className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <UserCirclePlus size={18} />
                      </button>
                      <button className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                        <PencilSimple size={18} />
                      </button>
                      <button onClick={() => handleDelete(d.id)} className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20">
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
