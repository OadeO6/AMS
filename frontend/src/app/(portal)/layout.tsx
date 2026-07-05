"use client";
import React, { useEffect, useState } from "react";
import { AppLayout } from "@/components/layout/app-layout";
import { useAuthStore } from "@/store/authStore";
import { useRouter, usePathname } from "next/navigation";
import { AiTutorOverlay } from "@/components/student/ai-tutor-overlay";

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, fetchProfile } = useAuthStore();
  const router = useRouter();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    setMounted(true);
    
    // Client-side hydration
    const hydrateAuth = async () => {
      // We must dynamically import js-cookie inside useEffect to avoid SSR mismatch
      const Cookies = (await import("js-cookie")).default;
      const token = Cookies.get("access_token");
      
      if (token && !user) {
        try {
          await fetchProfile();
        } catch (e) {
          console.error("Hydration failed", e);
        }
      }
      setIsInitializing(false);
    };
    
    hydrateAuth();
  }, [user, fetchProfile]);

  useEffect(() => {
    if (!mounted || isInitializing) return;

    // We can just rely on the user object being hydrated now
    if (!user) {
      router.push("/auth/login");
      return;
    }

    if (pathname === "/dashboard") {
      router.push(`/${user.role}`);
      return;
    }

    // Role-based route protection
    if (pathname.startsWith("/admin") && user.role !== "admin") {
      router.push(`/${user.role}`);
    } else if (pathname.startsWith("/hod") && user.role !== "hod" && user.role !== "admin") {
      router.push(`/${user.role}`);
    } else if (pathname.startsWith("/lecturer") && user.role !== "lecturer" && user.role !== "admin") {
      router.push(`/${user.role}`);
    } else if (pathname.startsWith("/student") && user.role !== "student") {
      router.push(`/${user.role}`);
    }
  }, [user, pathname, router, mounted, isInitializing]);

  // Prevent hydration mismatch or flashing by waiting to render children until mounted and authenticated
  if (!mounted || isInitializing || !user) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-black">
        <div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin"></div>
        <p className="mt-4 text-sm text-slate-500 font-medium">Authenticating...</p>
      </div>
    );
  }

  return (
    <AppLayout>
      {children}
      {user.role === "student" && <AiTutorOverlay />}
    </AppLayout>
  );
}
