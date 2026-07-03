# Maven (LASU AMS) - Frontend Implementation Plan

This document outlines the architecture, feature list, and implementation strategy for the frontend of Maven, the academic management system for Lagos State University.

## Features List

1. **Authentication & Identity**
   - Login, multi-role registration (Student, Lecturer).
   - Password reset, profile management.
2. **Student Portal**
   - Course registration and browsing.
   - Access to course materials, announcements, and sessions.
   - Task submissions and grade viewing.
   - Interactive AI Tutor grounded on course materials.
   - Academic analytics dashboard.
3. **Lecturer Portal**
   - Management of assigned course offerings and enrolled students.
   - Material upload and AI indexing configuration.
   - Task creation, question management, and submission grading (manual and AI-assisted).
   - Class session scheduling and attendance tracking.
   - Gradebook management and course analytics.
4. **HOD Portal**
   - Departmental oversight of students and lecturers.
   - Course definition management.
   - Course offering scheduling and lecturer assignment.
5. **Admin Portal**
   - Global system management (Faculties, Departments, HODs).
   - Academic calendar control (Sessions, Semesters, Activation).
   - Global user management and staff authorization.
6. **Shared Systems**
   - Real-time notifications system.
   - Secure file downloads.

## Pages Grouped

- **Auth**: `/login`, `/register`, `/forgot-password`, `/reset-password`
- **Student**:
  - `/student/dashboard`
  - `/student/courses`, `/student/courses/[courseId]` (Home, Materials, Announcements)
  - `/student/courses/[courseId]/tasks`, `/student/courses/[courseId]/tasks/[taskId]`
  - `/student/courses/[courseId]/sessions`
  - `/student/courses/[courseId]/grades`
  - `/student/courses/[courseId]/tutor`
  - `/student/analytics`
- **Lecturer**:
  - `/lecturer/dashboard`
  - `/lecturer/courses`, `/lecturer/courses/[courseId]` (Home, Students, Announcements)
  - `/lecturer/courses/[courseId]/materials`
  - `/lecturer/courses/[courseId]/tasks` (Manage, Grade Submissions)
  - `/lecturer/courses/[courseId]/sessions` (Attendance)
  - `/lecturer/courses/[courseId]/gradebook`
  - `/lecturer/courses/[courseId]/tutor-settings`
  - `/lecturer/analytics`
- **HOD**:
  - `/hod/dashboard`, `/hod/students`, `/hod/lecturers`, `/hod/courses`
- **Admin**:
  - `/admin/dashboard`, `/admin/faculties`, `/admin/academic-sessions`, `/admin/users`
- **Shared**:
  - `/settings` (Profile, Security, Notifications)

## Proposed Changes (Stack Setup)

The Next.js app is initialized, but we need to install and configure the requested stack.

### [NEW] `frontend/tailwind.config.ts` & `frontend/postcss.config.js`
- Install and configure TailwindCSS (v3). We will define the custom theme colors (White and LASU Blue).

### [MODIFY] `frontend/src/app/layout.tsx` & `frontend/src/app/globals.css`
- Apply base styles, set up Radix UI Theme/Provider if needed, and import Phosphor Icons.

### [NEW] `frontend/src/components/`
- Establish the base UI library using Radix UI primitives and Framer Motion.

> [!IMPORTANT]
> **User Review Required**
> - **Tailwind Version**: Next.js currently defaults to Tailwind v3 when initialized via CLI, but tailwind v4 is out. Since we ran without tailwind initially, I will install **Tailwind CSS v3** unless you prefer v4 (which has a different setup without `tailwind.config.js`). Let me know if you want v3 or v4!
> - **LASU Blue Hex Code**: I'll use a placeholder like `#0f9cd3` (bright) and `#2b3990` (dark) based on the logo provided. We can adjust the exact hex code in the Tailwind config once set up. Please let me know if you have a specific hex code you'd like to use.

## Verification Plan

### Automated Tests
- Run Next.js build (`npm run build`) to ensure there are no compilation or type errors with the new stack.

### Manual Verification
- Start the dev server and verify the UI correctly applies the Tailwind theme and renders a sample Framer Motion animation + Phosphor Icon.
