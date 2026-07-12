import { AuroraBackground } from "@/components/ui/aurora-background";
import { SpatialCard } from "@/components/ui/spatial-card";
import { MagneticButton } from "@/components/ui/magnetic-button";
import { 
  GraduationCap, 
  Books, 
  ChalkboardTeacher, 
  ShieldCheck, 
  ArrowRight 
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

export default function Home() {
  return (
    <AuroraBackground>
      <div className="z-10 w-full min-h-screen flex flex-col pt-6 px-6">
        
        {/* Navigation Bar */}
        <nav className="sticky top-6 z-50 w-full max-w-7xl mx-auto flex items-center justify-between py-6 px-8 rounded-full bg-white/40 dark:bg-black/40 backdrop-blur-2xl border border-white/40 shadow-md">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 flex items-center justify-center">
              <img src="/logo.png" alt="Lagos State University Logo" className="w-full h-full object-contain drop-shadow-md" />
            </div>
            <span className="font-display font-bold text-2xl tracking-tight text-lasu-navy dark:text-white">Maven.</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-700 dark:text-slate-300">
            <a href="#" className="hover:text-lasu-blue transition-colors">Portals</a>
            <a href="#" className="hover:text-lasu-blue transition-colors">Admissions</a>
            <a href="#" className="hover:text-lasu-blue transition-colors">About LASU</a>
          </div>
          <MagneticButton intensity={20} className="px-6 py-2 text-sm shadow-none">
            Get Support
          </MagneticButton>
        </nav>

        {/* Hero Section */}
        <div className="flex-1 flex flex-col items-center justify-center text-center max-w-5xl mx-auto mt-12 mb-16 px-4">
          
          <h1 className="text-4xl sm:text-5xl md:text-7xl lg:text-8xl font-display font-bold tracking-tighter text-lasu-navy dark:text-white mb-6 leading-tight">
            Academic Management <br />
            <span className="text-transparent bg-clip-text bg-lasu-gradient">Redefined.</span>
          </h1>
          
          <p className="text-base sm:text-lg md:text-2xl font-light text-slate-600 dark:text-slate-300 max-w-2xl mx-auto mb-12 md:mb-16 leading-relaxed">
            Experience a seamless, spatial, and hyper-modern platform for students, lecturers, and administrators.
          </p>

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 w-full max-w-6xl">
            
            {/* Student Card */}
            <Link href="/auth/login" className="block w-full">
              <SpatialCard className="flex flex-col items-start p-8 group cursor-pointer hover:bg-white/60 transition-colors h-full">
                <div className="w-12 h-12 rounded-2xl bg-blue-100 text-lasu-blue flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                  <Books weight="duotone" size={28} />
                </div>
                <h3 className="font-display font-bold text-xl text-lasu-navy mb-2">Student</h3>
                <p className="text-sm text-slate-500 mb-8 text-left">Access your courses, results, and fees.</p>
                <div className="mt-auto flex items-center gap-2 text-lasu-blue font-semibold text-sm group-hover:gap-3 transition-all">
                  Login <ArrowRight weight="bold" />
                </div>
              </SpatialCard>
            </Link>

            {/* Lecturer Card */}
            <Link href="/auth/login" className="block w-full">
              <SpatialCard className="flex flex-col items-start p-8 group cursor-pointer hover:bg-white/60 transition-colors h-full">
                <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                  <ChalkboardTeacher weight="duotone" size={28} />
                </div>
                <h3 className="font-display font-bold text-xl text-lasu-navy mb-2">Lecturer</h3>
                <p className="text-sm text-slate-500 mb-8 text-left">Manage grades, attendance, and curriculum.</p>
                <div className="mt-auto flex items-center gap-2 text-indigo-600 font-semibold text-sm group-hover:gap-3 transition-all">
                  Login <ArrowRight weight="bold" />
                </div>
              </SpatialCard>
            </Link>

            {/* HOD Card */}
            <Link href="/auth/login" className="block w-full">
              <SpatialCard className="flex flex-col items-start p-8 group cursor-pointer hover:bg-white/60 transition-colors h-full">
                <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                  <GraduationCap weight="duotone" size={28} />
                </div>
                <h3 className="font-display font-bold text-xl text-lasu-navy mb-2">H.O.D</h3>
                <p className="text-sm text-slate-500 mb-8 text-left">Departmental oversight and approvals.</p>
                <div className="mt-auto flex items-center gap-2 text-purple-600 font-semibold text-sm group-hover:gap-3 transition-all">
                  Login <ArrowRight weight="bold" />
                </div>
              </SpatialCard>
            </Link>

            {/* Admin Card */}
            <Link href="/auth/login" className="block w-full">
              <SpatialCard className="flex flex-col items-start p-8 group cursor-pointer hover:bg-white/60 transition-colors h-full">
                <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                  <ShieldCheck weight="duotone" size={28} />
                </div>
                <h3 className="font-display font-bold text-xl text-lasu-navy mb-2">Admin</h3>
                <p className="text-sm text-slate-500 mb-8 text-left">System configuration and security.</p>
                <div className="mt-auto flex items-center gap-2 text-rose-600 font-semibold text-sm group-hover:gap-3 transition-all">
                  Login <ArrowRight weight="bold" />
                </div>
              </SpatialCard>
            </Link>

          </div>
        </div>

      </div>
    </AuroraBackground>
  );
}
