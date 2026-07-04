"use client";
import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { MagnifyingGlass, Bell, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";

interface TopbarProps {
  isCollapsed: boolean;
  setIsCollapsed: (value: boolean) => void;
}

export function Topbar({ isCollapsed, setIsCollapsed }: TopbarProps) {
  const { user } = useAuthStore();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    const fetchNotifications = async () => {
      try {
        const { data } = await api.get("/notifications?limit=5");
        setNotifications(data.notifications || []);
        setUnreadCount(data.unread_count || 0);
      } catch (err) {
        console.error("Failed to fetch notifications", err);
      }
    };
    fetchNotifications();
  }, [user]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsNotificationsOpen(false);
      }
    };
    if (isNotificationsOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isNotificationsOpen]);

  const markAllAsRead = async () => {
    try {
      await api.patch("/notifications/read-all");
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, read_at: new Date().toISOString() })));
    } catch (err) {
      console.error("Failed to mark read", err);
    }
  };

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
        <div className="relative" ref={popoverRef}>
          <button 
            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
            className="relative text-slate-500 hover:text-lasu-navy dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <Bell size={24} weight="duotone" />
            {unreadCount > 0 && (
              <span className="absolute top-0 right-0 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white dark:border-zinc-900" />
            )}
          </button>

          {/* Notifications Dropdown */}
          {isNotificationsOpen && (
            <div className="absolute right-0 mt-4 w-80 bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50">
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-black/20">
                <h3 className="font-bold text-slate-800 dark:text-slate-200">Notifications</h3>
                {unreadCount > 0 && (
                  <button 
                    onClick={markAllAsRead}
                    className="text-xs text-lasu-blue hover:text-blue-700 font-semibold transition-colors flex items-center gap-1"
                  >
                    <CheckCircle weight="fill" /> Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-80 overflow-y-auto">
                {notifications.length > 0 ? (
                  <div className="flex flex-col">
                    {notifications.map((notif: any, i: number) => (
                      <div 
                        key={i} 
                        className={`p-4 border-b border-slate-50 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${!notif.read_at ? "bg-blue-50/50 dark:bg-lasu-blue/5" : ""}`}
                      >
                        <h4 className={`text-sm ${!notif.read_at ? "font-bold text-lasu-navy dark:text-white" : "font-medium text-slate-700 dark:text-slate-300"}`}>
                          {notif.title}
                        </h4>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                          {notif.body}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center text-slate-500 text-sm">
                    No new notifications
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <Link href="/profile" className="flex items-center gap-3 cursor-pointer group">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-semibold text-lasu-navy dark:text-white group-hover:text-lasu-blue transition-colors">
              {user ? `${user.first_name} ${user.last_name}` : "User"}
            </p>
            <p className="text-xs text-slate-500 font-medium capitalize">
              {user ? user.role : "Role"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-full bg-lasu-blue/10 border-2 border-white dark:border-zinc-800 shadow-sm flex items-center justify-center text-lasu-navy font-bold text-sm overflow-hidden uppercase hover:ring-2 hover:ring-lasu-blue hover:ring-offset-2 hover:ring-offset-white dark:hover:ring-offset-zinc-900 transition-all">
            {user?.avatar ? (
              <img src={user.avatar} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              user ? `${user.first_name[0] || ""}${user.last_name[0] || ""}` : "??"
            )}
          </div>
        </Link>
      </div>
    </header>
  );
}
