"use client";

import React from "react";
import { AiTutorOverlay } from "@/components/student/ai-tutor-overlay";

export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <AiTutorOverlay />
    </>
  );
}
