"use client";
import React, { useRef, useState, forwardRef } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  intensity?: number;
}

export const MagneticButton = forwardRef<HTMLButtonElement, MagneticButtonProps>(
  ({ children, className, intensity = 40, ...props }, forwardedRef) => {
    const localRef = useRef<HTMLButtonElement>(null);
    const [position, setPosition] = useState({ x: 0, y: 0 });

    const handleMouse = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (!localRef.current) return;
      const { clientX, clientY } = e;
      const { height, width, left, top } = localRef.current.getBoundingClientRect();
      const middleX = clientX - (left + width / 2);
      const middleY = clientY - (top + height / 2);
      setPosition({ x: middleX * (intensity / 100), y: middleY * (intensity / 100) });
    };

    const reset = () => {
      setPosition({ x: 0, y: 0 });
    };

    const setRefs = (node: HTMLButtonElement) => {
      // @ts-ignore
      localRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    const { x, y } = position;
    return (
      <motion.button
        ref={setRefs}
        onMouseMove={handleMouse}
        onMouseLeave={reset}
        animate={{ x, y }}
        transition={{ type: "spring", stiffness: 150, damping: 15, mass: 0.1 }}
        className={cn(
          "relative overflow-hidden rounded-full bg-lasu-navy text-white px-8 py-3 font-medium tracking-wide shadow-lg hover:shadow-lasu-blue/30 backdrop-blur-md border border-white/10",
          className
        )}
        {...(props as any)}
      >
        <span className="relative z-10 flex items-center justify-center gap-2">{children}</span>
        <div className="absolute inset-0 bg-lasu-gradient opacity-0 transition-opacity duration-300 hover:opacity-100" />
      </motion.button>
    );
  }
);
MagneticButton.displayName = "MagneticButton";
