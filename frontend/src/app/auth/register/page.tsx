"use client";
import React, { useState, useEffect } from "react";
import { AuroraBackground } from "@/components/ui/aurora-background";
import { SpatialCard } from "@/components/ui/spatial-card";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  IdentificationCard, 
  LockKey, 
  ArrowRight, 
  Eye, 
  EyeSlash, 
  CheckCircle,
  User,
  GraduationCap,
  Calendar,
  Buildings
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";

import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";

type Role = "student" | "lecturer";

interface Department {
  id: string;
  name: string;
}

export default function RegisterPage() {
  const [activeRole, setActiveRole] = useState<Role>("student");
  
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  
  // Student specific
  const [matricNum, setMatricNum] = useState("");
  const [admissionSession, setAdmissionSession] = useState("");
  
  // Lecturer specific
  const [staffId, setStaffId] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [showToast, setShowToast] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const router = useRouter();
  
  const { registerStudent, registerLecturer, isLoading } = useAuthStore();

  useEffect(() => {
    const fetchDepartments = async () => {
      try {
        const { data } = await api.get("/auth/departments");
        if (data && data.departments) {
          setDepartments(data.departments);
        }
      } catch (err) {
        console.error("Failed to load departments", err);
      }
    };
    fetchDepartments();
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!departmentId) {
      setError("Please select a department");
      return;
    }

    try {
      if (activeRole === "student") {
        await registerStudent({
          first_name: firstName,
          last_name: lastName,
          email,
          password,
          matric_num: matricNum,
          admission_session: admissionSession,
          department_id: departmentId
        });
      } else {
        await registerLecturer({
          first_name: firstName,
          last_name: lastName,
          email,
          password,
          staff_id: staffId,
          department_id: departmentId
        });
      }

      setShowToast(true);
      setTimeout(() => {
        const currentUser = useAuthStore.getState().user;
        router.push(`/${currentUser?.role || "student"}`);
      }, 1500);
    } catch (err: any) {
      setError(err.response?.data?.message || "Registration failed. Please check your details.");
    }
  };

  return (
    <AuroraBackground showRadialGradient={false}>
      <div className="z-10 w-full min-h-screen flex flex-col items-center justify-center p-6 py-12">
        
        {/* Logo Header */}
        <div className="flex items-center gap-3 mb-8">
          <div className="w-12 h-12 flex items-center justify-center">
            <img src="/logo.png" alt="LASU Logo" className="w-full h-full object-contain drop-shadow-md" />
          </div>
          <span className="font-display font-bold text-3xl tracking-tight text-lasu-navy dark:text-white">AMS.</span>
        </div>

        <SpatialCard className="w-full max-w-md p-8 md:p-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-2">Create an Account</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Join the Academic Management System.</p>
          </div>

          {/* Role Selector */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-white/40 dark:bg-black/40 rounded-xl mb-8 backdrop-blur-md border border-slate-200/50 dark:border-slate-800/50">
            {(["student", "lecturer"] as Role[]).map((role) => (
              <button
                key={role}
                onClick={() => {
                  setActiveRole(role);
                  setError("");
                }}
                type="button"
                className={`py-2 text-sm font-semibold rounded-lg capitalize transition-all ${
                  activeRole === role
                    ? "bg-white dark:bg-zinc-800 text-lasu-blue shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                {role}
              </button>
            ))}
          </div>

          <form onSubmit={handleRegister} className="space-y-4">
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="firstName">First Name</Label>
                <div className="relative">
                  <User size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input 
                    id="firstName" 
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="John" 
                    className="pl-10" 
                    required 
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last Name</Label>
                <Input 
                  id="lastName" 
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Doe" 
                  required 
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <div className="relative">
                <IdentificationCard size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input 
                  id="email" 
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={activeRole === "student" ? "e.g. 190591@student.lasu.edu.ng" : "e.g. staff@lasu.edu.ng"} 
                  className="pl-10" 
                  required 
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="department">Department</Label>
              <div className="relative">
                <Buildings size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select
                  id="department"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="flex h-12 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100 backdrop-blur-sm transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue appearance-none"
                  required
                >
                  <option value="" disabled>Select Department</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>{dept.name}</option>
                  ))}
                </select>
                {/* Custom dropdown arrow to replace the native one hidden by appearance-none */}
                <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none">
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                </div>
              </div>
            </div>

            {activeRole === "student" && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="matricNum">Matric Number</Label>
                  <div className="relative">
                    <GraduationCap size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input 
                      id="matricNum" 
                      value={matricNum}
                      onChange={(e) => setMatricNum(e.target.value)}
                      placeholder="190591..." 
                      className="pl-10" 
                      required 
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admissionSession">Admission Session</Label>
                  <div className="relative">
                    <Calendar size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input 
                      id="admissionSession" 
                      value={admissionSession}
                      onChange={(e) => setAdmissionSession(e.target.value)}
                      placeholder="2021/2022" 
                      className="pl-10" 
                      required 
                    />
                  </div>
                </div>
              </div>
            )}

            {activeRole === "lecturer" && (
              <div className="space-y-2">
                <Label htmlFor="staffId">Staff ID</Label>
                <div className="relative">
                  <IdentificationCard size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input 
                    id="staffId" 
                    value={staffId}
                    onChange={(e) => setStaffId(e.target.value)}
                    placeholder="Staff ID" 
                    className="pl-10" 
                    required 
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <LockKey size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input 
                  id="password" 
                  type={showPassword ? "text" : "password"} 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••" 
                  className="pl-10 pr-10" 
                  minLength={8}
                  required 
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                >
                  {showPassword ? <EyeSlash size={18} weight="duotone" /> : <Eye size={18} weight="duotone" />}
                </button>
              </div>
            </div>

            {error && <div className="text-sm text-red-500 font-medium text-center">{error}</div>}

            <MagneticButton intensity={20} className="w-full flex items-center justify-center gap-2 mt-2" type="submit" disabled={isLoading}>
              {isLoading ? "Registering..." : "Sign Up"} <ArrowRight weight="bold" />
            </MagneticButton>

            <div className="text-center mt-4 pt-2">
              <span className="text-sm text-slate-500 dark:text-slate-400">
                Already have an account?{" "}
              </span>
              <Link href="/auth/login" className="text-sm text-lasu-blue font-medium hover:underline">
                Sign in
              </Link>
            </div>
          </form>

        </SpatialCard>

        {/* Success Toast */}
        <AnimatePresence>
          {showToast && (
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.9 }}
              className="fixed bottom-8 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 shadow-2xl rounded-2xl p-4 flex items-center gap-4 z-50 max-w-sm w-full mx-4"
            >
              <div className="w-10 h-10 rounded-full bg-green-100 dark:bg-green-500/20 flex items-center justify-center shrink-0">
                <CheckCircle size={24} weight="fill" className="text-green-600 dark:text-green-400" />
              </div>
              <div>
                <h4 className="font-display font-semibold text-slate-900 dark:text-white">Registration Successful</h4>
                <p className="text-sm text-slate-500 dark:text-slate-400">Welcome to AMS. Redirecting to your portal...</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </AuroraBackground>
  );
}
