"use client";

import React, { useState, useEffect } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun, Monitor, Bell, ShieldCheck, FloppyDisk, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { MagneticButton } from "@/components/ui/magnetic-button";

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "success">("idle");

  const [notifications, setNotifications] = useState({
    email: true,
    push: false,
    courseUpdates: true,
  });

  // Prevent hydration mismatch
  useEffect(() => {
    setMounted(true);
  }, []);

  const handleSave = () => {
    setIsSaving(true);
    setTimeout(() => {
      setIsSaving(false);
      setSaveStatus("success");
      setTimeout(() => setSaveStatus("idle"), 3000);
    }, 1000);
  };

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 mt-6">
      <div className="mb-8">
        <h1 className="text-3xl font-display font-bold text-slate-800 dark:text-slate-200">
          Settings & Preferences
        </h1>
        <p className="text-slate-500 font-medium mt-1">
          Manage your interface theme and application preferences.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Appearance Settings */}
        <div className="bg-white/40 dark:bg-black/40 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl">
          <div className="flex items-center gap-3 mb-6">
            <Monitor size={28} weight="duotone" className="text-lasu-blue" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">Appearance</h2>
          </div>

          <div className="space-y-4">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Interface Theme</p>
            <div className="grid grid-cols-3 gap-3">
              <button
                onClick={() => setTheme("light")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all ${
                  mounted && theme === "light" 
                    ? "border-lasu-blue bg-lasu-blue/5 text-lasu-blue" 
                    : "border-slate-200 dark:border-slate-700 text-slate-500 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <Sun size={24} weight={mounted && theme === "light" ? "fill" : "duotone"} />
                <span className="text-sm font-semibold">Light</span>
              </button>
              
              <button
                onClick={() => setTheme("dark")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all ${
                  mounted && theme === "dark" 
                    ? "border-lasu-blue bg-lasu-blue/5 text-lasu-blue" 
                    : "border-slate-200 dark:border-slate-700 text-slate-500 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <Moon size={24} weight={mounted && theme === "dark" ? "fill" : "duotone"} />
                <span className="text-sm font-semibold">Dark</span>
              </button>

              <button
                onClick={() => setTheme("system")}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all ${
                  mounted && theme === "system" 
                    ? "border-lasu-blue bg-lasu-blue/5 text-lasu-blue" 
                    : "border-slate-200 dark:border-slate-700 text-slate-500 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <Monitor size={24} weight={mounted && theme === "system" ? "fill" : "duotone"} />
                <span className="text-sm font-semibold">System</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-2">
              System theme will automatically match your device's active color scheme.
            </p>
          </div>
        </div>

        {/* Notification Settings */}
        <div className="bg-white/40 dark:bg-black/40 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl">
          <div className="flex items-center gap-3 mb-6">
            <Bell size={28} weight="duotone" className="text-lasu-blue" />
            <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">Notifications</h2>
          </div>

          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Email Notifications</p>
                <p className="text-xs text-slate-500">Receive important alerts via email.</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={notifications.email}
                  onChange={(e) => setNotifications({...notifications, email: e.target.checked})}
                  className="sr-only peer" 
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-lasu-blue"></div>
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Push Notifications</p>
                <p className="text-xs text-slate-500">Show alerts directly in the browser.</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={notifications.push}
                  onChange={(e) => setNotifications({...notifications, push: e.target.checked})}
                  className="sr-only peer" 
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-lasu-blue"></div>
              </label>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Course Updates</p>
                <p className="text-xs text-slate-500">Alerts when course materials change.</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  checked={notifications.courseUpdates}
                  onChange={(e) => setNotifications({...notifications, courseUpdates: e.target.checked})}
                  className="sr-only peer" 
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-lasu-blue"></div>
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-8 flex justify-end">
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="flex items-center justify-center gap-2 bg-lasu-navy hover:bg-lasu-blue text-white px-8 py-3 rounded-xl font-medium transition-colors disabled:opacity-50 min-w-[200px]"
        >
          {isSaving ? (
            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
          ) : saveStatus === "success" ? (
            <>
              <CheckCircle size={20} weight="fill" />
              Saved!
            </>
          ) : (
            <>
              <FloppyDisk size={20} weight="duotone" />
              Save Preferences
            </>
          )}
        </button>
      </div>
    </div>
  );
}
