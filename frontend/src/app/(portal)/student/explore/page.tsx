"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Books, ChalkboardTeacher, MagnifyingGlass, Funnel, GraduationCap, Buildings } from "@phosphor-icons/react/dist/ssr";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";

export default function StudentExploreCoursesPage() {
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Filters
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [department, setDepartment] = useState("");

  // Dialog state
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [registrationMessage, setRegistrationMessage] = useState<{type: "success" | "error", text: string} | null>(null);

  const fetchCourses = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.append("search", search);
      if (level) params.append("level", level);
      if (department) params.append("department", department);

      const { data } = await api.get(`/courses?${params.toString()}`);
      setCourses(data.courses || data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCourses();
  }, [search, level, department]);

  const handleOpenDialog = async (course: any) => {
    setSelectedCourse(course);
    setRegistrationMessage(null);
    try {
      // Fetch details to get description and is_registered status
      const { data } = await api.get(`/courses/${course.id}`);
      setSelectedCourse(data);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRegister = async () => {
    if (!selectedCourse) return;
    setIsRegistering(true);
    setRegistrationMessage(null);
    try {
      const { data } = await api.post(`/courses/${selectedCourse.id}/register`);
      setRegistrationMessage({ type: "success", text: "Successfully registered (Pending Approval)" });
      setSelectedCourse({ ...selectedCourse, is_registered: true });
    } catch (e: any) {
      console.error(e);
      setRegistrationMessage({ 
        type: "error", 
        text: e.response?.data?.detail || "Failed to register for course." 
      });
    } finally {
      setIsRegistering(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">Explore Courses</h1>
        <p className="text-slate-500 dark:text-slate-400">Discover and register for new courses this semester.</p>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col md:flex-row gap-4 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex-1 relative">
          <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input 
            type="text"
            placeholder="Search by title or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none focus:border-lasu-blue transition-colors text-sm"
          />
        </div>
        <div className="flex gap-4">
          <div className="relative">
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="appearance-none pl-10 pr-8 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none focus:border-lasu-blue transition-colors text-sm min-w-[140px]"
            >
              <option value="">All Levels</option>
              <option value="100">100 Level</option>
              <option value="200">200 Level</option>
              <option value="300">300 Level</option>
              <option value="400">400 Level</option>
              <option value="500">500 Level</option>
            </select>
            <GraduationCap className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          </div>
          <div className="relative">
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="appearance-none pl-10 pr-8 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none focus:border-lasu-blue transition-colors text-sm min-w-[160px]"
            >
              <option value="">All Departments</option>
              <option value="Computer Science">Computer Science</option>
              <option value="Mathematics">Mathematics</option>
              <option value="Physics">Physics</option>
              <option value="Software Engineering">Software Engineering</option>
            </select>
            <Buildings className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-4">
          <div className="w-8 h-8 border-4 border-lasu-blue/30 border-t-lasu-blue rounded-full animate-spin"></div>
          <p>Finding courses...</p>
        </div>
      ) : courses.length === 0 ? (
        <SpatialCard className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-4">
          <Funnel size={32} className="opacity-50" />
          <p>No courses found matching your criteria.</p>
          <button 
            onClick={() => { setSearch(""); setLevel(""); setDepartment(""); }}
            className="text-lasu-blue hover:underline text-sm font-medium"
          >
            Clear Filters
          </button>
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map(course => (
            <div key={course.id} onClick={() => handleOpenDialog(course)} className="h-full block">
              <SpatialCard className="p-6 h-full hover:border-lasu-blue/50 transition-all cursor-pointer group flex flex-col justify-between gap-4 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-lasu-blue/5 rounded-bl-full -z-10 group-hover:scale-110 transition-transform"></div>
                <div>
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center group-hover:scale-110 transition-transform">
                      <Books weight="duotone" size={24} />
                    </div>
                    <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold rounded-md">
                      {course.code}
                    </span>
                  </div>
                  <h3 className="text-xl font-bold text-lasu-navy dark:text-white line-clamp-2">
                    {course.title}
                  </h3>
                  {course.department && (
                    <p className="text-xs text-slate-500 mt-2">{course.department}</p>
                  )}
                </div>
                <div className="flex items-center gap-4 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/50 text-sm text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <ChalkboardTeacher size={16} weight="duotone" className="text-lasu-blue" />
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {course.lecturer ? 
                        (course.lecturer.name || `${course.lecturer.first_name} ${course.lecturer.last_name}`) 
                        : "No Lecturer"}
                    </span>
                  </div>
                  {course.level > 0 && (
                     <div className="ml-auto text-xs font-medium px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded">
                       {course.level}L
                     </div>
                  )}
                </div>
              </SpatialCard>
            </div>
          ))}
        </div>
      )}

      {/* Course Details Dialog */}
      <Dialog open={!!selectedCourse} onOpenChange={(open) => !open && setSelectedCourse(null)}>
        <DialogContent className="sm:max-w-[500px]">
          {selectedCourse && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3 mb-2">
                  <span className="px-2.5 py-1 bg-lasu-blue/10 text-lasu-blue text-xs font-bold rounded-md uppercase tracking-wider">
                    {selectedCourse.code}
                  </span>
                  {selectedCourse.level > 0 && (
                    <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold rounded-md uppercase">
                      {selectedCourse.level} LEVEL
                    </span>
                  )}
                </div>
                <DialogTitle className="text-2xl">{selectedCourse.title}</DialogTitle>
                <DialogDescription>
                  {selectedCourse.department || "General Course"}
                </DialogDescription>
              </DialogHeader>
              
              <div className="py-4 flex flex-col gap-4 border-y border-slate-100 dark:border-slate-800/50 my-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">Description</h4>
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {selectedCourse.description || "No description provided for this course."}
                  </p>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                    <p className="text-xs text-slate-400 mb-1">Lecturer</p>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ChalkboardTeacher weight="duotone" className="text-lasu-blue" />
                      {selectedCourse.lecturer ? 
                        (selectedCourse.lecturer.name || `${selectedCourse.lecturer.first_name} ${selectedCourse.lecturer.last_name}`) 
                        : "TBA"}
                    </p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                    <p className="text-xs text-slate-400 mb-1">Total Students</p>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {selectedCourse.total_students || 0} enrolled
                    </p>
                  </div>
                </div>
              </div>

              {registrationMessage && (
                <div className={`p-3 rounded-xl text-sm font-medium ${
                  registrationMessage.type === "success" 
                    ? "bg-emerald-50 text-emerald-600 border border-emerald-100 dark:bg-emerald-500/10 dark:border-emerald-500/20" 
                    : "bg-red-50 text-red-600 border border-red-100 dark:bg-red-500/10 dark:border-red-500/20"
                }`}>
                  {registrationMessage.text}
                </div>
              )}

              <DialogFooter className="mt-2">
                <button
                  type="button"
                  onClick={() => setSelectedCourse(null)}
                  className="px-4 py-2 text-sm font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                >
                  Close
                </button>
                
                <button
                  onClick={handleRegister}
                  disabled={isRegistering || selectedCourse.is_registered}
                  className={`px-6 py-2 rounded-xl text-sm font-semibold shadow-sm transition-all ${
                    selectedCourse.is_registered
                      ? "bg-emerald-500 text-white cursor-not-allowed opacity-80"
                      : "bg-lasu-blue text-white hover:bg-lasu-navy"
                  } disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center min-w-[120px]`}
                >
                  {isRegistering ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  ) : selectedCourse.is_registered ? (
                    "Registered"
                  ) : (
                    "Register for Course"
                  )}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
