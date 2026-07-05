"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserCircle, GraduationCap, ChalkboardTeacher, EnvelopeSimple, IdentificationBadge, Phone, CalendarBlank, ShieldCheck } from "@phosphor-icons/react/dist/ssr";

interface Student {
  id: string;
  first_name: string;
  last_name: string;
  matric_num: string;
  admission_session: string;
}

interface Lecturer {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  staff_id: string;
}

export default function HODUsersPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [lecturers, setLecturers] = useState<Lecturer[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingLecturers, setLoadingLecturers] = useState(true);

  const [profileOpen, setProfileOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  const handleViewProfile = async (id: string, type: "student" | "lecturer") => {
    setProfileOpen(true);
    setLoadingProfile(true);
    setSelectedUser(null);
    try {
      const { data } = await api.get(`/hod/${type}s/${id}`);
      setSelectedUser(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    const fetchStudents = async () => {
      try {
        const { data } = await api.get("/hod/students");
        setStudents(data.users || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingStudents(false);
      }
    };
    const fetchLecturers = async () => {
      try {
        const { data } = await api.get("/hod/lecturers");
        setLecturers(data.users || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingLecturers(false);
      }
    };

    fetchStudents();
    fetchLecturers();
  }, []);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Departmental Users</h1>
        <p className="text-slate-500 dark:text-slate-400">View students and lecturers within your department.</p>
      </div>

      <Tabs defaultValue="students" className="w-full">
        <TabsList className="mb-6">
          <TabsTrigger value="students" className="gap-2">
            <GraduationCap size={18} /> Students
          </TabsTrigger>
          <TabsTrigger value="lecturers" className="gap-2">
            <ChalkboardTeacher size={18} /> Lecturers
          </TabsTrigger>
        </TabsList>

        <TabsContent value="students">
          <SpatialCard className="p-1">
            {loadingStudents ? (
              <div className="p-8 text-center text-slate-500">Loading students...</div>
            ) : students.length === 0 ? (
              <div className="p-8 text-center text-slate-500">No students found.</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                    <TableHead>Student</TableHead>
                    <TableHead>Matric No.</TableHead>
                    <TableHead className="text-right">Session</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                            <UserCircle size={24} weight="duotone" />
                          </div>
                          <span className="font-medium text-lasu-navy dark:text-white">
                            {s.first_name} {s.last_name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-slate-600 dark:text-slate-400 font-mono text-sm">{s.matric_num}</TableCell>
                      <TableCell className="text-right font-semibold text-lasu-blue">{s.admission_session}</TableCell>
                      <TableCell className="text-right">
                         <button onClick={() => handleViewProfile(s.id, "student")} className="text-sm font-semibold text-lasu-blue hover:underline">View Profile</button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SpatialCard>
        </TabsContent>

        <TabsContent value="lecturers">
          <SpatialCard className="p-1">
            {loadingLecturers ? (
              <div className="p-8 text-center text-slate-500">Loading lecturers...</div>
            ) : lecturers.length === 0 ? (
              <div className="p-8 text-center text-slate-500">No lecturers found.</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                    <TableHead>Lecturer</TableHead>
                    <TableHead>Staff ID</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lecturers.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                            <UserCircle size={24} weight="duotone" />
                          </div>
                          <span className="font-medium text-lasu-navy dark:text-white">
                            {l.first_name} {l.last_name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-slate-600 dark:text-slate-400 font-mono text-sm">{l.staff_id || "N/A"}</TableCell>
                      <TableCell className="text-slate-600 dark:text-slate-400 text-sm">{l.email}</TableCell>
                      <TableCell className="text-right">
                         <button onClick={() => handleViewProfile(l.id, "lecturer")} className="text-sm font-semibold text-lasu-blue hover:underline">View Profile</button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SpatialCard>
        </TabsContent>
      </Tabs>

      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="sm:max-w-[500px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-display font-bold text-lasu-navy dark:text-white">
              User Profile
            </DialogTitle>
            <DialogDescription>
              Details for this department member.
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-6">
            {loadingProfile ? (
              <div className="text-center py-8 text-slate-500">Loading profile data...</div>
            ) : selectedUser ? (
              <div className="space-y-6">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 border-2 border-white dark:border-slate-800 shadow-sm">
                    {selectedUser.avatar ? (
                      <img src={selectedUser.avatar} alt="Avatar" className="w-full h-full rounded-full object-cover" />
                    ) : (
                      <UserCircle size={40} weight="duotone" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-lasu-navy dark:text-white">
                      {selectedUser.first_name} {selectedUser.last_name}
                    </h2>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`px-2 py-0.5 text-xs rounded-md font-medium ${selectedUser.is_active ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}>
                        {selectedUser.is_active ? 'Active' : 'Inactive'}
                      </span>
                      {selectedUser.roles?.map((role: string) => (
                        <span key={role} className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-md text-xs font-medium uppercase tracking-wider">
                          {role}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50">
                    <EnvelopeSimple size={20} className="text-lasu-blue mt-0.5" />
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Email Address</p>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-200 break-all">{selectedUser.email}</p>
                    </div>
                  </div>
                  
                  {selectedUser.phone && (
                    <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50">
                      <Phone size={20} className="text-lasu-blue mt-0.5" />
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Phone Number</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-200">{selectedUser.phone}</p>
                      </div>
                    </div>
                  )}

                  {(selectedUser.matric_num || selectedUser.staff_id) && (
                    <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50">
                      <IdentificationBadge size={20} className="text-lasu-blue mt-0.5" />
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                          {selectedUser.matric_num ? 'Matric No.' : 'Staff ID'}
                        </p>
                        <p className="text-sm font-mono font-medium text-slate-900 dark:text-slate-200">
                          {selectedUser.matric_num || selectedUser.staff_id}
                        </p>
                      </div>
                    </div>
                  )}

                  {selectedUser.admission_session && (
                    <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50">
                      <CalendarBlank size={20} className="text-lasu-blue mt-0.5" />
                      <div>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Admission Session</p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-200">{selectedUser.admission_session}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 md:col-span-2">
                    <ShieldCheck size={20} className="text-lasu-blue mt-0.5" />
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Authorization Status</p>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-200">
                        {selectedUser.authorized === true || selectedUser.is_authorized === true ? 'Verified & Authorized' : 'Pending Verification'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-slate-500">User not found.</div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
