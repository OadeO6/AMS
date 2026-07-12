"use client";
import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { UserCircle, ShieldCheck, CheckCircle, MagnifyingGlass, Eye } from "@phosphor-icons/react/dist/ssr";

interface User {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  roles: string[];
  department?: { id: string; name: string };
  authorized?: boolean;
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, limit: 20 });

  const [viewUserOpen, setViewUserOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const params: any = { page, limit: pagination.limit };
      if (debouncedSearch) params.search = debouncedSearch;
      if (roleFilter) params.role = roleFilter;
      
      const { data } = await api.get("/admin/users", { params });
      setUsers(data.users || data || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
    } catch (e) {
      console.error("Failed to fetch users", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [debouncedSearch, roleFilter, page]);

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
        
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="flex h-11 w-full sm:w-40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-3 text-sm backdrop-blur-sm focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue text-slate-800 dark:text-slate-200"
          >
            <option value="" className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">All Roles</option>
            <option value="student" className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">Student</option>
            <option value="lecturer" className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">Lecturer</option>
            <option value="hod" className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">HOD</option>
            <option value="admin" className="text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900">Admin</option>
          </select>

          <div className="flex items-center gap-2 bg-white/40 dark:bg-black/40 border border-slate-200/50 dark:border-slate-800/50 rounded-xl px-4 h-11 backdrop-blur-sm w-full md:w-64 focus-within:ring-2 focus-within:ring-lasu-blue/30 focus-within:border-lasu-blue transition-all">
            <MagnifyingGlass className="text-slate-400 shrink-0" />
            <input 
              type="text" 
              placeholder="Search users..." 
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="bg-transparent border-none outline-none text-sm w-full text-slate-700 dark:text-slate-300"
            />
          </div>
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
              {users.map((u) => {
                const primaryRole = u.roles && u.roles.length > 0 ? u.roles[0] : "unknown";
                const isStaff = u.roles && !u.roles.includes("student");
                
                return (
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
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-wide uppercase border ${getRoleBadgeColor(primaryRole)}`}>
                        {primaryRole}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="text-slate-600 dark:text-slate-400 text-sm">
                        {u.department?.name || "N/A"}
                      </span>
                    </TableCell>
                    <TableCell>
                      {isStaff && u.authorized === false ? (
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
                        <button 
                          onClick={() => {
                            setSelectedUser(u);
                            setViewUserOpen(true);
                          }}
                          title="View User Details"
                          className="p-2 text-slate-400 hover:text-lasu-blue transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye size={18} />
                        </button>

                        {isStaff && u.authorized === false && (
                          <MagneticButton intensity={0} onClick={() => handleAuthorize(u.id)} className="px-3 py-1.5 text-xs h-auto w-auto bg-lasu-navy hover:bg-lasu-blue text-white">
                            Authorize
                          </MagneticButton>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SpatialCard>

      {/* Pagination Controls */}
      {!loading && users.length > 0 && pagination.total > pagination.limit && (
        <div className="flex items-center justify-between px-2">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Showing {(page - 1) * pagination.limit + 1} to {Math.min(page * pagination.limit, pagination.total)} of {pagination.total} users
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              Previous
            </button>
            <button
              onClick={() => setPage(p => p + 1)}
              disabled={page * pagination.limit >= pagination.total}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* View User Dialog */}
      <Dialog open={viewUserOpen} onOpenChange={setViewUserOpen}>
        <DialogContent className="sm:max-w-[425px] rounded-3xl border-slate-200/50 dark:border-slate-800/50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-display font-bold text-lasu-navy dark:text-white">
              User Details
            </DialogTitle>
          </DialogHeader>
          {selectedUser && (
            <div className="py-4 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                  <UserCircle size={40} weight="duotone" />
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
                    {selectedUser.roles?.map(r => (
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
                <div>
                  <p className="text-xs text-slate-500 font-medium mb-1">Auth Status</p>
                  {selectedUser.authorized === false ? (
                    <span className="text-orange-600 text-xs font-semibold">Pending Authorization</span>
                  ) : (
                    <span className="text-emerald-600 text-xs font-semibold">Authorized</span>
                  )}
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
    </div>
  );
}
