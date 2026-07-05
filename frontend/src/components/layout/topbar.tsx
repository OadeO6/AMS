"use client";
import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { MagnifyingGlass, Bell, CheckCircle, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";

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

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [viewUserOpen, setViewUserOpen] = useState(false);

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

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const { data } = await api.get(`/users?search=${encodeURIComponent(searchQuery)}&limit=5`);
        setSearchResults(data.users || []);
        setIsSearchOpen(true);
      } catch (err) {
        console.error("Search failed", err);
      } finally {
        setIsSearching(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    if (isSearchOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSearchOpen]);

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
      <div className="flex items-center flex-1 max-w-md relative" ref={searchRef}>
        <div className="relative w-full group">
          <MagnifyingGlass 
            size={18} 
            weight="bold" 
            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-lasu-blue transition-colors" 
          />
          <input 
            type="text" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => { if (searchResults.length > 0 || searchQuery.trim()) setIsSearchOpen(true); }}
            placeholder="Search users..." 
            className="w-full bg-white/60 dark:bg-zinc-800/60 border border-slate-200 dark:border-slate-700 rounded-full py-2.5 pl-11 pr-10 text-sm outline-none focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue transition-all"
          />
          {isSearching && (
            <div className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-slate-200 border-t-lasu-blue rounded-full animate-spin"></div>
          )}
        </div>

        {/* Search Results Dropdown */}
        {isSearchOpen && searchQuery.trim() && (
          <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-zinc-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50 max-h-80 overflow-y-auto">
            {searchResults.length > 0 ? (
              <div className="flex flex-col p-2">
                <p className="px-3 py-2 text-xs font-bold text-slate-500 uppercase tracking-wider">Users</p>
                {searchResults.map((u) => (
                  <button 
                    key={u.id}
                    onClick={() => {
                      setSelectedUser(u);
                      setViewUserOpen(true);
                      setIsSearchOpen(false);
                      setSearchQuery("");
                    }}
                    className="flex items-center gap-3 w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 font-bold shrink-0 uppercase text-xs">
                      {u.first_name[0]}{u.last_name[0]}
                    </div>
                    <div className="flex-1 overflow-hidden">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {u.first_name} {u.last_name}
                      </p>
                      <p className="text-xs text-slate-500 truncate capitalize">{u.roles?.[0] || "User"}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-6 text-center text-sm text-slate-500">
                {!isSearching && "No results found for your query."}
              </div>
            )}
          </div>
        )}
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
            <p className="text-xs text-slate-500 font-medium">
              {user ? (user.role.toLowerCase() === "hod" ? "HOD" : user.role.charAt(0).toUpperCase() + user.role.slice(1)) : "Role"}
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

      {/* View User Dialog */}
      <Dialog open={viewUserOpen} onOpenChange={setViewUserOpen}>
        <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl z-[100]">
          <DialogHeader>
            <DialogTitle className="text-xl font-display font-bold text-lasu-navy dark:text-white">
              User Details
            </DialogTitle>
          </DialogHeader>
          {selectedUser && (
            <div className="py-4 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                  {selectedUser.avatar ? (
                    <img src={selectedUser.avatar} alt="Avatar" className="w-full h-full rounded-full object-cover" />
                  ) : (
                    <UserCircle size={40} weight="duotone" />
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800 dark:text-slate-200">
                    {selectedUser.first_name} {selectedUser.last_name}
                  </h3>
                  <p className="text-sm text-slate-500">{selectedUser.email}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800/50">
                <div>
                  <p className="text-xs text-slate-500 font-medium mb-1">Roles</p>
                  <div className="flex flex-wrap gap-1">
                    {selectedUser.roles?.map((r: string) => (
                      <span key={r} className="inline-flex items-center px-2 py-0.5 rounded border bg-slate-200/50 dark:bg-slate-800 border-slate-300/50 dark:border-slate-700 text-[10px] font-semibold uppercase text-slate-700 dark:text-slate-300">
                        {r}
                      </span>
                    )) || <span className="text-xs text-slate-400">None</span>}
                  </div>
                </div>
                <div>
                  <p className="text-xs text-slate-500 font-medium mb-1">Department</p>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{selectedUser.department?.name || "N/A"}</p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="mt-2">
            <MagneticButton intensity={0} type="button" onClick={() => setViewUserOpen(false)} className="w-full bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200">
              Close
            </MagneticButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}
