"use client";

import React, { useState, useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { UserCircle, LockKey, FloppyDisk, CheckCircle, WarningCircle } from "@phosphor-icons/react/dist/ssr";

export default function ProfilePage() {
  const { user, fetchProfile } = useAuthStore();
  
  const [profileForm, setProfileForm] = useState({
    first_name: "",
    last_name: "",
    phone: "",
  });
  const [passwordForm, setPasswordForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });

  const [profileStatus, setProfileStatus] = useState<{type: "success" | "error" | null, msg: string}>({ type: null, msg: "" });
  const [passwordStatus, setPasswordStatus] = useState<{type: "success" | "error" | null, msg: string}>({ type: null, msg: "" });
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  useEffect(() => {
    if (user) {
      setProfileForm({
        first_name: user.first_name || "",
        last_name: user.last_name || "",
        phone: user.phone || "",
      });
    }
  }, [user]);

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingProfile(true);
    setProfileStatus({ type: null, msg: "" });
    try {
      await api.patch("/auth/me", profileForm);
      await fetchProfile(); // Refresh the user object in store
      setProfileStatus({ type: "success", msg: "Profile updated successfully." });
    } catch (err: any) {
      setProfileStatus({ 
        type: "error", 
        msg: err.response?.data?.detail || "Failed to update profile." 
      });
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setPasswordStatus({ type: "error", msg: "Passwords do not match." });
      return;
    }
    
    setIsUpdatingPassword(true);
    setPasswordStatus({ type: null, msg: "" });
    try {
      await api.patch("/auth/me/password", passwordForm);
      setPasswordStatus({ type: "success", msg: "Password updated successfully." });
      setPasswordForm({ current_password: "", new_password: "", confirm_password: "" });
    } catch (err: any) {
      setPasswordStatus({ 
        type: "error", 
        msg: err.response?.data?.detail || "Failed to change password." 
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 mt-6">
      <div className="flex items-center gap-4 mb-8">
        <div className="w-16 h-16 rounded-full bg-lasu-blue/10 border-4 border-white dark:border-zinc-800 shadow-md flex items-center justify-center text-lasu-navy font-bold text-2xl overflow-hidden uppercase">
          {user?.avatar ? (
            <img src={user.avatar} alt="Avatar" className="w-full h-full object-cover" />
          ) : (
            user ? `${user.first_name[0] || ""}${user.last_name[0] || ""}` : "??"
          )}
        </div>
        <div>
          <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-200">
            {user?.first_name} {user?.last_name}
          </h1>
          <p className="text-slate-500 font-medium flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-green-500"></span>
            {user?.role?.toLowerCase() === "hod" ? "HOD" : (user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : "")} {user?.department_id ? "• Department Assigned" : ""}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Profile Details Form */}
        <div className="bg-white/40 dark:bg-black/40 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl">
          <div className="flex items-center gap-3 mb-6">
            <UserCircle size={28} weight="duotone" className="text-lasu-blue" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">Profile Details</h2>
          </div>
          
          <form onSubmit={handleProfileSubmit} className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">First Name</label>
                <input 
                  type="text" 
                  value={profileForm.first_name}
                  onChange={(e) => setProfileForm({ ...profileForm, first_name: e.target.value })}
                  className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Last Name</label>
                <input 
                  type="text" 
                  value={profileForm.last_name}
                  onChange={(e) => setProfileForm({ ...profileForm, last_name: e.target.value })}
                  className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
              <input 
                type="email" 
                value={user?.email || ""}
                disabled
                className="w-full bg-slate-100/50 dark:bg-zinc-800/30 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 text-slate-500 cursor-not-allowed outline-none"
              />
              <p className="text-xs text-slate-400 mt-1">Email address cannot be changed.</p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Phone Number</label>
              <input 
                type="tel" 
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
              />
            </div>

            {profileStatus.type && (
              <div className={`p-3 rounded-xl flex items-center gap-2 text-sm ${profileStatus.type === "success" ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400"}`}>
                {profileStatus.type === "success" ? <CheckCircle size={18} weight="fill" /> : <WarningCircle size={18} weight="fill" />}
                {profileStatus.msg}
              </div>
            )}

            <button 
              type="submit" 
              disabled={isUpdatingProfile}
              className="w-full flex items-center justify-center gap-2 bg-lasu-blue hover:bg-blue-700 text-white py-2.5 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isUpdatingProfile ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              ) : (
                <>
                  <FloppyDisk size={20} weight="duotone" />
                  Save Changes
                </>
              )}
            </button>
          </form>
        </div>

        {/* Change Password Form */}
        <div className="bg-white/40 dark:bg-black/40 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl">
          <div className="flex items-center gap-3 mb-6">
            <LockKey size={28} weight="duotone" className="text-lasu-blue" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">Change Password</h2>
          </div>

          <form onSubmit={handlePasswordSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Current Password</label>
              <input 
                type="password" 
                value={passwordForm.current_password}
                onChange={(e) => setPasswordForm({ ...passwordForm, current_password: e.target.value })}
                className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">New Password</label>
              <input 
                type="password" 
                value={passwordForm.new_password}
                onChange={(e) => setPasswordForm({ ...passwordForm, new_password: e.target.value })}
                className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
                required
                minLength={8}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Confirm New Password</label>
              <input 
                type="password" 
                value={passwordForm.confirm_password}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirm_password: e.target.value })}
                className="w-full bg-white/60 dark:bg-zinc-900/60 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue outline-none transition-all"
                required
                minLength={8}
              />
            </div>

            {passwordStatus.type && (
              <div className={`p-3 rounded-xl flex items-center gap-2 text-sm ${passwordStatus.type === "success" ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400"}`}>
                {passwordStatus.type === "success" ? <CheckCircle size={18} weight="fill" /> : <WarningCircle size={18} weight="fill" />}
                {passwordStatus.msg}
              </div>
            )}

            <button 
              type="submit" 
              disabled={isUpdatingPassword}
              className="w-full flex items-center justify-center gap-2 bg-lasu-blue hover:bg-blue-700 text-white py-2.5 rounded-xl font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isUpdatingPassword ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              ) : (
                <>
                  <FloppyDisk size={20} weight="duotone" />
                  Update Password
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
