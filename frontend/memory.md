# Maven Frontend - Project Memory

> **Purpose**: A living document to store project-specific context, decisions, and knowledge across sessions.
> I will update this file as we make decisions, encounter specific bugs, or establish patterns.

## Theme & Design System
- **Colors**: White background with LASU Blue as primary.
- **Aesthetic**: Spatial Depth & Aurora (Less common style). Heavy use of glassmorphism, layered blurs, floating elements with z-axis scaling, and breathing aurora background gradients.
- **CSS Framework**: Tailwind CSS
- **Component Library**: Radix UI (headless primitives)
- **Animations**: Framer Motion (Magnetic hover effects, fluid layout morphing, staggered 3D flips, smooth spring physics).
- **Icons**: Phosphor Icons

## Tech Stack Rules
- **Framework**: Next.js (App Router)
- **Language**: TypeScript
- **Package Manager**: npm
- **Backend Communication**: REST APIs (No backend coding, only API integration).
- **Styling**: Tailwind CSS classes only (avoid inline styles unless necessary for dynamic animations).

## API & Backend Context
- Auth is JWT-based. Access token (15 mins), Refresh token in Redis (7 days).
- `:courseId` in Student/Lecturer routes refers to a `CourseOffering`, NOT a course definition.
- Semester activity dictates write access for courses.
- Only materials explicitly marked for AI indexing (`ai_only` or `both`) can be used by the tutor.

## Current State & Next Steps
- We have gathered the requirements and listed all the features and pages.
- Currently in **Phase 1**: Initializing the UI libraries (Tailwind, Radix, Framer Motion, Phosphor Icons).
