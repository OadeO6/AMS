"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  CaretLeft, CalendarCheck, Clock, MapPin, CheckCircle, 
  XCircle, MagnifyingGlass, FloppyDisk, CircleNotch, Info, FileArrowUp
} from "@phosphor-icons/react/dist/ssr";
import { PaperImportDialog } from "@/components/paper-import-dialog";

export default function SessionAttendancePage({ params }: { params: Promise<{ courseId: string, sessionId: string }> }) {
  const { courseId, sessionId } = use(params);
  
  const [session, setSession] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  
  // State to hold attendance marks: { studentId: "present" | "absent" }
  const [attendanceMarks, setAttendanceMarks] = useState<Record<string, string>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [markMissingAbsent, setMarkMissingAbsent] = useState(true);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch session details and students list in parallel
        const [sessionRes, studentsRes] = await Promise.all([
          api.get(`/lecturer/courses/${courseId}/sessions/${sessionId}`),
          api.get(`/lecturer/courses/${courseId}/students`)
        ]);
        
        const sessionData = sessionRes.data.session || sessionRes.data;
        setSession(sessionData);
        
        // Filter only approved students for the attendance roster
        const approvedStudents = (studentsRes.data.students || []).filter(
          (s: any) => s.registration_status === "approved"
        );
        
        // Sort students alphabetically
        approvedStudents.sort((a: any, b: any) => 
          a.first_name.localeCompare(b.first_name)
        );
        
        setStudents(approvedStudents);

        // Initialize attendance state
        // The rule: "default all to present, unless already marked absent"
        const initialMarks: Record<string, string> = {};
        const existingAttendance = sessionData.attendance || [];
        
        // Create a map of existing records
        const existingMap = new Map();
        existingAttendance.forEach((record: any) => {
          existingMap.set(record.student_id, record.status);
        });

        // Loop through all approved students to set their initial state
        approvedStudents.forEach((student: any) => {
          if (existingMap.has(student.id)) {
            initialMarks[student.id] = existingMap.get(student.id);
          } else {
            // Default to absent if not yet marked
            initialMarks[student.id] = "absent";
          }
        });

        setAttendanceMarks(initialMarks);
      } catch (e) {
        console.error("Failed to load session details", e);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [courseId, sessionId]);

  const toggleAttendance = (studentId: string, currentStatus: string) => {
    setAttendanceMarks(prev => ({
      ...prev,
      [studentId]: currentStatus === "present" ? "absent" : "present"
    }));
  };

  const handleMarkAll = (status: "present" | "absent") => {
    const newMarks = { ...attendanceMarks };
    filteredStudents.forEach(s => {
      newMarks[s.id] = status;
    });
    setAttendanceMarks(newMarks);
  };

  const handleApplyImport = async (preview: any, rows: any[]) => {
    const newMarks = { ...attendanceMarks };
    if (markMissingAbsent) {
      preview.missing_students.forEach((m: any) => { newMarks[m.student_id] = "absent"; });
    }
    rows.forEach(r => { if (r.student_id && r.status) newMarks[r.student_id] = r.status; });
    setAttendanceMarks(newMarks);
    const present = rows.filter(r => r.status === "present").length;
    setImportNotice(`Imported ${rows.length} rows from the paper register (${present} present). Review the roster below, then click Save Attendance.`);
  };

  const handleSaveAttendance = async () => {
    setSaving(true);
    try {
      // Build the payload expected by the backend AttendanceMarkRequest
      const records = Object.keys(attendanceMarks).map(studentId => ({
        student_id: studentId,
        status: attendanceMarks[studentId]
      }));

      await api.post(`/lecturer/courses/${courseId}/sessions/${sessionId}/attendance`, { records });
      
      setImportNotice(null);
      alert("Attendance saved successfully!");
      // Optionally refresh to get updated marked_at timestamps, but local state is fine.
    } catch (e) {
      console.error("Failed to save attendance", e);
      alert("Failed to save attendance. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // Enriched filtering logic
  const filteredStudents = students.filter(s => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    const fullName = `${s.first_name} ${s.last_name}`.toLowerCase();
    const matric = (s.matric_num || "").toLowerCase();
    return fullName.includes(query) || matric.includes(query);
  });

  const presentCount = Object.values(attendanceMarks).filter(s => s === "present").length;
  const absentCount = Object.values(attendanceMarks).filter(s => s === "absent").length;

  if (loading) {
    return <div className="p-8 text-center text-slate-500 mt-8">Loading attendance roster...</div>;
  }

  if (!session) {
    return <div className="p-8 text-center text-red-500 mt-8">Session not found.</div>;
  }

  return (
    <div className="flex flex-col gap-6 mt-4">
      {/* Header and Quick Stats */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <Link 
            href={`/lecturer/courses/${courseId}/sessions`}
            className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-lasu-blue transition-colors mb-2"
          >
            <CaretLeft size={14} weight="bold" /> Back to Sessions
          </Link>
          <h2 className="text-2xl font-bold text-lasu-navy dark:text-white flex items-center gap-2">
            <CalendarCheck weight="duotone" className="text-lasu-blue" />
            {session.title}
          </h2>
          <div className="flex flex-wrap items-center gap-4 mt-3 text-sm text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1">
              <Clock size={16} />
              {new Date(session.scheduled_at).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </div>
            {session.venue && (
              <div className="flex items-center gap-1">
                <MapPin size={16} />
                {session.venue}
              </div>
            )}
            <span className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${
              session.status === "completed" ? "bg-emerald-100 text-emerald-600" :
              session.status === "cancelled" ? "bg-red-100 text-red-600" : "bg-blue-100 text-blue-600"
            }`}>
              {session.status}
            </span>
          </div>
          {session.notes && (
            <p className="mt-3 p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg text-sm text-slate-600 dark:text-slate-300 border-l-2 border-lasu-blue">
              <span className="font-semibold mr-2">Notes:</span>{session.notes}
            </p>
          )}
        </div>

        {/* Quick Save Action Desktop */}
        <div className="flex items-center gap-4">
          <div className="flex gap-4 px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm text-sm">
            <div className="text-center">
              <div className="font-bold text-emerald-600 text-xl">{presentCount}</div>
              <div className="text-slate-500 text-xs">Present</div>
            </div>
            <div className="w-px bg-slate-200 dark:bg-slate-800"></div>
            <div className="text-center">
              <div className="font-bold text-red-500 text-xl">{absentCount}</div>
              <div className="text-slate-500 text-xs">Absent</div>
            </div>
          </div>
          <button
            onClick={() => setImportOpen(true)}
            className="border border-lasu-blue text-lasu-blue hover:bg-lasu-blue/5 px-4 py-3 rounded-xl font-medium transition-colors flex items-center gap-2"
          >
            <FileArrowUp size={20} />
            Import Paper Register
          </button>
          <button
            onClick={handleSaveAttendance}
            disabled={saving}
            className="bg-lasu-blue hover:bg-lasu-blue/90 text-white px-5 py-3 rounded-xl font-medium transition-colors flex items-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50"
          >
            {saving ? <CircleNotch size={20} className="animate-spin" /> : <FloppyDisk size={20} weight="fill" />}
            Save Attendance
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300 text-sm">
          <Info size={18} className="mt-0.5 shrink-0" />
          {importNotice}
        </div>
      )}

      <PaperImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import paper attendance register"
        description="Upload the sign-in sheet as a CSV/Excel file (matric number column, optional status column), or a scan/photo of the signed paper register. Rows are matched to enrolled students by matric number."
        previewUrl={`/lecturer/courses/${courseId}/sessions/${sessionId}/attendance/import/preview`}
        confirmLabel="Apply to roster"
        onConfirm={handleApplyImport}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={markMissingAbsent} onChange={e => setMarkMissingAbsent(e.target.checked)} />
          Mark enrolled students who are not on the sheet as absent
        </label>
      </PaperImportDialog>

      <SpatialCard className="p-0 overflow-hidden mt-2 border-t-4 border-t-lasu-blue">
        {/* Roster Toolbar */}
        <div className="p-4 bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative max-w-md w-full">
            <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Filter by name or matric number..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm focus:outline-none focus:border-lasu-blue focus:ring-1 focus:ring-lasu-blue"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-500 font-medium whitespace-nowrap hidden sm:block">Bulk Actions:</span>
            <button 
              onClick={() => handleMarkAll("present")}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-lg transition-colors"
            >
              Mark Filtered Present
            </button>
            <button 
              onClick={() => handleMarkAll("absent")}
              className="px-3 py-1.5 text-xs font-medium bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-900/20 dark:text-red-400 rounded-lg transition-colors"
            >
              Mark Filtered Absent
            </button>
          </div>
        </div>

        {/* Roster Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
                <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Student Name</th>
                <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Matric / Email</th>
                <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Attendance Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={3} className="p-8 text-center text-slate-500">
                    <Info size={32} weight="duotone" className="mx-auto mb-2 opacity-50" />
                    No students match your search filter.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((student) => {
                  const status = attendanceMarks[student.id] || "absent";
                  const isPresent = status === "present";
                  
                  return (
                    <tr key={student.id} className={`hover:bg-slate-50 dark:hover:bg-slate-900/30 transition-colors ${!isPresent ? 'bg-red-50/30 dark:bg-red-900/5' : ''}`}>
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-lasu-blue/10 flex items-center justify-center text-lasu-blue font-bold text-xs shrink-0">
                            {student.first_name.charAt(0)}{student.last_name.charAt(0)}
                          </div>
                          <span className="font-semibold text-lasu-navy dark:text-white">
                            {student.first_name} {student.last_name}
                          </span>
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                            {student.matric_num || "N/A"}
                          </span>
                          <span className="text-xs text-slate-500">{student.email}</span>
                        </div>
                      </td>
                      <td className="p-4 text-right">
                        <button
                          onClick={() => toggleAttendance(student.id, status)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-bold transition-all ${
                            isPresent 
                              ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                              : "bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-800"
                          }`}
                        >
                          {isPresent ? (
                            <><CheckCircle size={18} weight="fill" /> Present</>
                          ) : (
                            <><XCircle size={18} weight="fill" /> Absent</>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </SpatialCard>
    </div>
  );
}
