"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { UserCircle, ShieldCheck, CheckCircle, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";

interface User {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  department?: { id: string; name: string };
  authorized?: boolean;
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const { data } = await api.get("/admin/users");
      setUsers(data.users || data || []);
    } catch (e) {
      console.error("Failed to fetch users", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleAuthorize = async (id: string) => {
    if (!confirm("Are you sure you want to authorize this staff member?")) return;
    try {
      await api.post("/admin/staff/authorize", { user_ids: [id] });
      fetchUsers();
    } catch (e) {
      console.error("Failed to authorize user", e);
    }
  };

  const getRoleBadgeColor = (role: string) => {
    switch(role.toLowerCase()) {
      case "admin": return "bg-red-500/10 text-red-600 border-red-200/50";
      case "hod": return "bg-purple-500/10 text-purple-600 border-purple-200/50";
      case "lecturer": return "bg-orange-500/10 text-orange-600 border-orange-200/50";
      case "student": return "bg-emerald-500/10 text-emerald-600 border-emerald-200/50";
      default: return "bg-slate-500/10 text-slate-600 border-slate-200/50";
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white mb-2">User Management</h1>
          <p className="text-slate-500 dark:text-slate-400">View all users and authorize new staff accounts.</p>
        </div>
        
        <div className="flex items-center gap-2 bg-white/40 dark:bg-black/40 border border-slate-200/50 dark:border-slate-800/50 rounded-xl px-4 py-2 backdrop-blur-sm w-full md:w-64">
          <MagnifyingGlass className="text-slate-400" />
          <input 
            type="text" 
            placeholder="Search users..." 
            className="bg-transparent border-none outline-none text-sm w-full text-slate-700 dark:text-slate-300"
          />
        </div>
      </div>

      <SpatialCard className="p-1">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading users...</div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No users found in the system.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-transparent border-none shadow-none backdrop-blur-none">
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                        <UserCircle size={24} weight="duotone" />
                      </div>
                      <div>
                        <p className="font-medium text-lasu-navy dark:text-white">
                          {u.first_name} {u.last_name}
                        </p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wide uppercase border ${getRoleBadgeColor(u.role)}`}>
                      {u.role}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="text-slate-600 dark:text-slate-400 text-sm">
                      {u.department?.name || "N/A"}
                    </span>
                  </TableCell>
                  <TableCell>
                    {u.role !== "student" && u.authorized === false ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-orange-500/10 text-orange-600 text-xs font-semibold">
                        Pending Auth
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-600 text-xs font-semibold">
                        <ShieldCheck weight="fill" /> Active
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      {u.role !== "student" && u.authorized === false && (
                        <MagneticButton intensity={0} onClick={() => handleAuthorize(u.id)} className="px-4 py-1.5 text-xs h-auto w-auto">
                          Authorize
                        </MagneticButton>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SpatialCard>
    </div>
  );
}
