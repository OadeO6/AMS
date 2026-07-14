import { create } from "zustand";
import Cookies from "js-cookie";
import { api } from "@/lib/api";

export interface UserProfile {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  roles: string[];
  role: string;
  department?: { id: string; name: string };
  department_id?: string;
  phone?: string;
  avatar?: string;
  matric_num?: string;
  staff_id?: string;
  authorized?: boolean;
}

interface AuthState {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  registerStudent: (payload: any) => Promise<void>;
  registerLecturer: (payload: any) => Promise<void>;
  logout: () => Promise<void>;
  fetchProfile: () => Promise<void>;
  setActiveRole: (role: string) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,

  login: async (email, password) => {
    set({ isLoading: true });
    try {
      const { data } = await api.post("/auth/login", { email, password });
      Cookies.set("access_token", data.access_token);
      Cookies.set("refresh_token", data.refresh_token);
      set({ isAuthenticated: true });
      await get().fetchProfile();
    } finally {
      set({ isLoading: false });
    }
  },

  registerStudent: async (payload) => {
    set({ isLoading: true });
    try {
      const { data } = await api.post("/auth/register/student", payload);
      Cookies.set("access_token", data.access_token);
      Cookies.set("refresh_token", data.refresh_token);
      set({ isAuthenticated: true });
      await get().fetchProfile();
    } finally {
      set({ isLoading: false });
    }
  },

  registerLecturer: async (payload) => {
    set({ isLoading: true });
    try {
      const { data } = await api.post("/auth/register/lecturer", payload);
      Cookies.set("access_token", data.access_token);
      Cookies.set("refresh_token", data.refresh_token);
      set({ isAuthenticated: true });
      await get().fetchProfile();
    } finally {
      set({ isLoading: false });
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      const refreshToken = Cookies.get("refresh_token");
      if (refreshToken) {
        await api.post("/auth/logout", { refresh_token: refreshToken });
      }
    } catch (e) {
      console.error("Logout error", e);
    } finally {
      Cookies.remove("access_token");
      Cookies.remove("refresh_token");
      set({ user: null, isAuthenticated: false, isLoading: false });
      if (typeof window !== "undefined") {
        window.location.href = "/";
      }
    }
  },

  fetchProfile: async () => {
    set({ isLoading: true });
    try {
      const { data } = await api.get("/auth/me");
      
      // Check if user previously selected a specific role
      const savedRole = typeof window !== "undefined" ? localStorage.getItem("activeRole") : null;
      
      if (savedRole && data.roles && data.roles.includes(savedRole)) {
        data.role = savedRole;
      } else {
        // Fallback to first available role
        data.role = data.roles && data.roles.length > 0 ? data.roles[0] : "student";
      }
      
      set({ user: data, isAuthenticated: true, isLoading: false });
    } catch (error) {
      set({ user: null, isAuthenticated: false, isLoading: false });
      throw error;
    }
  },

  setActiveRole: (role: string) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("activeRole", role);
    }
    set((state) => ({
      user: state.user ? { ...state.user, role } : null
    }));
  },
}));
