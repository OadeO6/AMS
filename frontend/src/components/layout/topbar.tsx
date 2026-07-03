"use client";
import React from "react";
import { MagnifyingGlass, Bell } from "@phosphor-icons/react/dist/ssr";

interface TopbarProps {
  isCollapsed: boolean;
  setIsCollapsed: (value: boolean) => void;
}

export function Topbar({ isCollapsed, setIsCollapsed }: TopbarProps) {
  return (
    <header className="h-20 bg-white/40 dark:bg-black/40 backdrop-blur-md border-b border-slate-200/50 dark:border-slate-800/50 flex items-center justify-between px-6 md:px-10 sticky top-0 z-20">
      
      {/* Search Bar */}
      <div className="flex items-center flex-1 max-w-md">
        <div className="relative w-full group">
          <MagnifyingGlass 
            size={18} 
            weight="bold" 
            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-lasu-blue transition-colors" 
          />
          <input 
            type="text" 
            placeholder="Search students, courses..." 
            className="w-full bg-white/60 dark:bg-zinc-800/60 border border-slate-200 dark:border-slate-700 rounded-full py-2.5 pl-11 pr-4 text-sm outline-none focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue transition-all"
          />
        </div>
      </div>

      {/* Right Actions */}
      <div className="flex items-center gap-6">
        <button className="relative text-slate-500 hover:text-lasu-navy dark:text-slate-400 dark:hover:text-white transition-colors">
          <Bell size={24} weight="duotone" />
          <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white dark:border-zinc-900" />
        </button>

        <div className="flex items-center gap-3 cursor-pointer group">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-semibold text-lasu-navy dark:text-white group-hover:text-lasu-blue transition-colors">Dr. Ojo Femi</p>
            <p className="text-xs text-slate-500 font-medium">H.O.D Computer Science</p>
          </div>
          <div className="w-10 h-10 rounded-full bg-lasu-blue/10 border-2 border-white dark:border-zinc-800 shadow-sm flex items-center justify-center text-lasu-navy font-bold text-sm overflow-hidden">
            OF
          </div>
        </div>
      </div>
    </header>
  );
}
