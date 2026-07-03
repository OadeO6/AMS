"use client";
import React, { useEffect, useState } from "react";
import { AppLayout } from "@/components/layout/app-layout";
import { useAuthStore } from "@/store/authStore";
import { useRouter, usePathname } from "next/navigation";

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, token } = useAuthStore();
  const router = useRouter();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;

    if (!token || !user) {
      router.push("/auth/login");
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
  }, [user, token, pathname, router, mounted]);

  // Prevent hydration mismatch or flashing by waiting to render children until mounted and authenticated
  if (!mounted || !token || !user) {
    return <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-black"><div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin"></div></div>;
  }

  return <AppLayout>{children}</AppLayout>;
}
