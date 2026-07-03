"use client";
import React, { useState, Suspense } from "react";
import { AuroraBackground } from "@/components/ui/aurora-background";
import { SpatialCard } from "@/components/ui/spatial-card";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LockKey, ArrowRight, CheckCircle, WarningCircle, Eye, EyeSlash } from "@phosphor-icons/react/dist/ssr";
import { api } from "@/lib/api";
import { useSearchParams } from "next/navigation";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setStatus("error");
      setErrorMsg("Invalid or missing reset token.");
      return;
    }
    if (password !== confirmPassword) {
      setStatus("error");
      setErrorMsg("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setStatus("error");
      setErrorMsg("Password must be at least 8 characters long.");
      return;
    }

    setStatus("loading");
    setErrorMsg("");

    try {
      await api.post("/auth/reset-password", { token, new_password: password });
      setStatus("success");
    } catch (err: any) {
      console.error(err);
      setStatus("error");
      setErrorMsg(err.response?.data?.message || "Invalid or expired reset token.");
    }
  };

  if (!token) {
    return (
      <div className="text-center py-6">
        <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
          <WarningCircle size={32} weight="fill" />
        </div>
        <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-3">Invalid Link</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          This password reset link is invalid or has expired.
        </p>
        <MagneticButton intensity={10} className="w-full justify-center" onClick={() => window.location.href = "/auth/forgot-password"}>
          Request New Link
        </MagneticButton>
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="text-center py-6">
        <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
          <CheckCircle size={32} weight="fill" />
        </div>
        <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-3">Password Reset!</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          Your password has been successfully reset. You can now sign in with your new password.
        </p>
        <MagneticButton intensity={10} className="w-full justify-center" onClick={() => window.location.href = "/auth/login"}>
          Go to Sign In
        </MagneticButton>
      </div>
    );
  }

  return (
    <>
      <div className="mb-8">
        <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-2">Reset Password</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">Please enter your new password below.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="password">New Password</Label>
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
              disabled={status === "loading"}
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

        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm Password</Label>
          <div className="relative">
            <LockKey size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input 
              id="confirmPassword" 
              type={showConfirmPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••" 
              className="pl-10 pr-10" 
              required 
              disabled={status === "loading"}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              {showConfirmPassword ? <EyeSlash size={18} weight="duotone" /> : <Eye size={18} weight="duotone" />}
            </button>
          </div>
        </div>

        {status === "error" && <div className="text-sm text-red-500 font-medium">{errorMsg}</div>}

        <MagneticButton intensity={20} className="w-full flex items-center justify-center gap-2 mt-4" type="submit" disabled={status === "loading"}>
          {status === "loading" ? "Resetting..." : "Reset Password"} <ArrowRight weight="bold" />
        </MagneticButton>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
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

        <SpatialCard className="w-full max-w-md p-8 md:p-10 relative overflow-hidden">
          <Suspense fallback={<div className="p-8 text-center"><div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin mx-auto"></div></div>}>
            <ResetPasswordForm />
          </Suspense>
        </SpatialCard>

      </div>
    </AuroraBackground>
  );
}
