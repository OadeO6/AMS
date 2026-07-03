"use client";
import React, { useState } from "react";
import { AuroraBackground } from "@/components/ui/aurora-background";
import { SpatialCard } from "@/components/ui/spatial-card";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GraduationCap, IdentificationCard, LockKey, ArrowRight, Eye, EyeSlash } from "@phosphor-icons/react/dist/ssr";

import { useAuthStore } from "@/store/authStore";

type Role = "student" | "lecturer" | "hod" | "admin";

export default function LoginPage() {
  const [activeRole, setActiveRole] = useState<Role>("student");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  
  const { login, isLoading } = useAuthStore();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
      // Wait for auth store to fetch profile, then redirect
      window.location.href = "/dashboard";
    } catch (err: any) {
      setError(err.response?.data?.message || "Invalid credentials. Please try again.");
    }
  };

  return (
    <AuroraBackground showRadialGradient={false}>
      <div className="z-10 w-full min-h-screen flex flex-col items-center justify-center p-6">
        
        {/* Logo Header */}
        <div className="flex items-center gap-3 mb-12">
          <div className="w-12 h-12 flex items-center justify-center">
            <img src="/logo.png" alt="LASU Logo" className="w-full h-full object-contain drop-shadow-md" />
          </div>
          <span className="font-display font-bold text-3xl tracking-tight text-lasu-navy dark:text-white">Maven.</span>
        </div>

        <SpatialCard className="w-full max-w-md p-8 md:p-10">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-2">Welcome Back</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Please enter your credentials to access your portal.</p>
          </div>

          {/* Role Selector */}
          <div className="grid grid-cols-4 gap-2 p-1 bg-white/40 dark:bg-black/40 rounded-xl mb-8 backdrop-blur-md border border-slate-200/50 dark:border-slate-800/50">
            {(["student", "lecturer", "hod", "admin"] as Role[]).map((role) => (
              <button
                key={role}
                onClick={() => setActiveRole(role)}
                type="button"
                className={`py-2 text-xs font-semibold rounded-lg capitalize transition-all ${
                  activeRole === role
                    ? "bg-white dark:bg-zinc-800 text-lasu-blue shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                }`}
              >
                {role}
              </button>
            ))}
          </div>

          <form onSubmit={handleLogin} className="space-y-6">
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
              <div className="flex justify-end mt-2">
                <a href="/auth/forgot-password" className="text-xs text-lasu-blue font-medium hover:underline">Forgot password?</a>
              </div>
            </div>

            {error && <div className="text-sm text-red-500 font-medium text-center">{error}</div>}

            <MagneticButton intensity={20} className="w-full flex items-center justify-center gap-2 mt-4" type="submit" disabled={isLoading}>
              {isLoading ? "Signing In..." : "Sign In"} <ArrowRight weight="bold" />
            </MagneticButton>
          </form>

        </SpatialCard>

      </div>
    </AuroraBackground>
  );
}
