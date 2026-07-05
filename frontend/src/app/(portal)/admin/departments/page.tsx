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
  hod_id?: string;
}

export default function DepartmentsPage() {
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [selectedFacultyId, setSelectedFacultyId] = useState<string>("");
  
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);
  const [hodMap, setHodMap] = useState<Record<string, string>>({});
  
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: "", code: "" });

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deptToDelete, setDeptToDelete] = useState<{ id: string, name: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [hodOpen, setHodOpen] = useState(false);
  const [selectedDeptForHOD, setSelectedDeptForHOD] = useState<{ id: string, name: string, currentHodId?: string } | null>(null);
  const [deptLecturers, setDeptLecturers] = useState<any[]>([]);
  const [selectedLecturerId, setSelectedLecturerId] = useState<string>("");
  const [loadingLecturers, setLoadingLecturers] = useState(false);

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

    const fetchUsersMap = async () => {
      try {
        const { data } = await api.get("/admin/users?limit=1000");
        const map: Record<string, string> = {};
        data.users.forEach((u: any) => {
          map[u.id] = `${u.first_name} ${u.last_name}`;
        });
        setHodMap(map);
      } catch (e) {
        console.error("Failed to fetch users for HOD mapping", e);
      }
    };

    fetchFaculties();
    fetchUsersMap();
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacultyId) return;
    try {
      if (editId) {
        await api.patch(`/admin/faculties/${selectedFacultyId}/departments/${editId}`, formData);
      } else {
        await api.post(`/admin/faculties/${selectedFacultyId}/departments`, formData);
      }
      setOpen(false);
      setFormData({ name: "", code: "" });
      setEditId(null);
      fetchDepartments(selectedFacultyId);
    } catch (e) {
      console.error(`Failed to ${editId ? "update" : "create"} department`, e);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deptToDelete || !selectedFacultyId) return;
    try {
      await api.delete(`/admin/faculties/${selectedFacultyId}/departments/${deptToDelete.id}`);
      setDeleteOpen(false);
      fetchDepartments(selectedFacultyId);
    } catch (e: any) {
      setDeleteError(e.response?.data?.detail || "Failed to delete department.");
      console.error(e);
    }
  };

  const openHodModal = async (dept: Department) => {
    setSelectedDeptForHOD({ id: dept.id, name: dept.name, currentHodId: dept.hod_id });
    setSelectedLecturerId(dept.hod_id || "");
    setHodOpen(true);
    setLoadingLecturers(true);
    try {
      const { data } = await api.get(`/admin/users?role=lecturer&department=${dept.id}&limit=100`);
      setDeptLecturers(data.users || []);
    } catch (e) {
      console.error("Failed to fetch lecturers", e);
    } finally {
      setLoadingLecturers(false);
    }
  };

  const handleAssignHOD = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeptForHOD || !selectedLecturerId) return;
    try {
      const method = selectedDeptForHOD.currentHodId ? api.patch : api.post;
      await method(`/admin/departments/${selectedDeptForHOD.id}/hod`, { user_id: selectedLecturerId });
      setHodOpen(false);
      fetchDepartments(selectedFacultyId);
    } catch (e) {
      console.error("Failed to assign HOD", e);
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
              <option value="" disabled className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">Select a Faculty...</option>
              {faculties.map(f => (
                <option key={f.id} value={f.id} className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">{f.name}</option>
              ))}
            </select>
          </div>

          <Dialog open={open} onOpenChange={(val) => {
            setOpen(val);
            if (!val) {
              setEditId(null);
              setFormData({ name: "", code: "" });
            }
          }}>
            <DialogTrigger asChild>
              <MagneticButton intensity={10} className="px-6 py-2.5 text-sm gap-2 flex items-center" disabled={!selectedFacultyId}>
                <Plus weight="bold" /> Add Department
              </MagneticButton>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editId ? "Edit Department" : "Add New Department"}</DialogTitle>
                <DialogDescription>{editId ? "Update the details of this department." : "Create a new department under the selected faculty."}</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4 py-4">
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
                  <MagneticButton intensity={0} type="submit" className="w-full">
                    {editId ? "Update Department" : "Save Department"}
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
                  Delete Department
                </DialogTitle>
                <DialogDescription className="text-slate-600 dark:text-slate-400">
                  Are you sure you want to delete {deptToDelete?.name}? This action cannot be undone.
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

          {/* Assign HOD Dialog */}
          <Dialog open={hodOpen} onOpenChange={setHodOpen}>
            <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
              <DialogHeader>
                <DialogTitle className="text-xl font-display font-bold text-lasu-navy dark:text-white">
                  Assign Head of Department
                </DialogTitle>
                <DialogDescription className="text-slate-600 dark:text-slate-400">
                  Select a lecturer to lead {selectedDeptForHOD?.name}.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAssignHOD} className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label>Lecturer</Label>
                  <select 
                    value={selectedLecturerId}
                    onChange={(e) => setSelectedLecturerId(e.target.value)}
                    required
                    className="flex h-11 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 text-sm backdrop-blur-sm focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-800 dark:text-slate-200"
                  >
                    <option value="" disabled className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">
                      {loadingLecturers ? "Loading lecturers..." : "Select a Lecturer..."}
                    </option>
                    {deptLecturers.map(l => (
                      <option key={l.id} value={l.id} className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">
                        {l.first_name} {l.last_name} ({l.email})
                      </option>
                    ))}
                  </select>
                </div>
                <DialogFooter className="mt-6">
                  <MagneticButton intensity={0} type="submit" className="w-full">
                    {selectedDeptForHOD?.currentHodId ? "Reassign H.O.D" : "Assign H.O.D"}
                  </MagneticButton>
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
                    {d.hod_id ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-600 text-xs font-medium">
                        {hodMap[d.hod_id] || "Assigned"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                        Unassigned
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button 
                        onClick={() => openHodModal(d)}
                        title="Assign HOD" 
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <UserCirclePlus size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setEditId(d.id);
                          setFormData({ name: d.name, code: d.code });
                          setOpen(true);
                        }}
                        className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Edit Department"
                      >
                        <PencilSimple size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setDeptToDelete({ id: d.id, name: d.name });
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }}
                        className="p-2 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20"
                        title="Delete Department"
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
