"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-12 w-full rounded-xl border border-slate-200/50 dark:border-slate-800/50 bg-white/40 dark:bg-black/40 px-4 py-2 text-sm text-slate-900 dark:text-slate-100 backdrop-blur-sm transition-all duration-300",
          "placeholder:text-slate-500 dark:placeholder:text-slate-400",
          "focus:outline-none focus:ring-2 focus:ring-lasu-blue/30 focus:border-lasu-blue",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
