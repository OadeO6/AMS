"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserCircle, GraduationCap, ChalkboardTeacher } from "@phosphor-icons/react/dist/ssr";

interface Student {
  id: string;
  first_name: string;
  last_name: string;
  matric_no: string;
  level: number;
}

interface Lecturer {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
}

export default function HODUsersPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [lecturers, setLecturers] = useState<Lecturer[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingLecturers, setLoadingLecturers] = useState(true);

  useEffect(() => {
    const fetchStudents = async () => {
      try {
        const { data } = await api.get("/hod/students");
        setStudents(data.students || data || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingStudents(false);
      }
    };
    const fetchLecturers = async () => {
      try {
        const { data } = await api.get("/hod/lecturers");
        setLecturers(data.lecturers || data || []);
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
                    <TableHead className="text-right">Level</TableHead>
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
                      <TableCell className="text-slate-600 dark:text-slate-400 font-mono text-sm">{s.matric_no}</TableCell>
                      <TableCell className="text-right font-semibold text-lasu-blue">{s.level}</TableCell>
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
                      <TableCell className="text-slate-600 dark:text-slate-400 text-sm">{l.email}</TableCell>
                      <TableCell className="text-right">
                         <button className="text-sm font-semibold text-lasu-blue hover:underline">View Profile</button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SpatialCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
