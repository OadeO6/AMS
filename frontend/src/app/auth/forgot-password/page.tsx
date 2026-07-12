"use client";
import React, { useState } from "react";
import { AuroraBackground } from "@/components/ui/aurora-background";
import { SpatialCard } from "@/components/ui/spatial-card";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IdentificationCard, ArrowLeft, PaperPlaneRight, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setStatus("loading");
    setErrorMsg("");

    try {
      await api.post("/auth/forgot-password", { email });
      setStatus("success");
    } catch (err: any) {
      console.error(err);
      // We often don't want to expose if an email exists or not, but let's show success anyway if the API design prefers it
      setStatus("error");
      setErrorMsg(err.response?.data?.message || "Something went wrong. Please try again.");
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

        <SpatialCard className="w-full max-w-md p-8 md:p-10 relative overflow-hidden">
          
          <a href="/auth/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-lasu-blue transition-colors mb-6">
            <ArrowLeft weight="bold" /> Back to Login
          </a>

          {status === "success" ? (
            <div className="text-center py-6">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <CheckCircle size={32} weight="fill" />
              </div>
              <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-3">Check Your Email</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                If an account exists for <span className="font-semibold text-slate-700 dark:text-slate-200">{email}</span>, we have sent a password reset link.
              </p>
              <MagneticButton intensity={10} className="w-full justify-center" onClick={() => window.location.href = "/auth/login"}>
                Return to Login
              </MagneticButton>
            </div>
          ) : (
            <>
              <div className="mb-8">
                <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white mb-2">Forgot Password?</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">Enter your email address below and we'll send you a link to reset your password.</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <div className="relative">
                    <IdentificationCard size={18} weight="duotone" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input 
                      id="email" 
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. 190591@student.lasu.edu.ng" 
                      className="pl-10" 
                      required 
                      disabled={status === "loading"}
                    />
                  </div>
                </div>

                {status === "error" && <div className="text-sm text-red-500 font-medium">{errorMsg}</div>}

                <MagneticButton intensity={20} className="w-full flex items-center justify-center gap-2 mt-4" type="submit" disabled={status === "loading"}>
                  {status === "loading" ? "Sending Link..." : "Send Reset Link"} <PaperPlaneRight weight="bold" />
                </MagneticButton>
              </form>
            </>
          )}

        </SpatialCard>

      </div>
    </AuroraBackground>
  );
}
