"use client";
import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { FilePdf, FileText, PresentationChart, Link as LinkIcon, DownloadSimple, BookOpen, CircleNotch, Sparkle } from "@phosphor-icons/react/dist/ssr";

export default function CourseMaterialsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [materials, setMaterials] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    const fetchMaterials = async () => {
      try {
        const { data } = await api.get(`/student/courses/${courseId}/materials`);
        setMaterials(data.materials || data || []);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchMaterials();
  }, [courseId]);

  const getIcon = (type: string) => {
    switch (type) {
      case "pdf": return <FilePdf weight="duotone" size={24} className="text-red-500" />;
      case "presentation": return <PresentationChart weight="duotone" size={24} className="text-orange-500" />;
      case "link": return <LinkIcon weight="duotone" size={24} className="text-blue-500" />;
      default: return <FileText weight="duotone" size={24} className="text-slate-500" />;
    }
  };

  const handleDownload = async (materialId: string) => {
    setDownloadingId(materialId);
    try {
      const { data } = await api.get(`/materials/${materialId}/download`);
      if (data && data.url) {
        window.open(data.url, '_blank');
      }
    } catch (e) {
      console.error(e);
      alert("Failed to get download URL");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <BookOpen weight="duotone" className="text-lasu-blue" />
          Course Materials
        </h2>
      </div>

      {loading ? (
        <div className="p-8 text-center text-slate-500">Loading materials...</div>
      ) : materials.length === 0 ? (
        <SpatialCard className="p-12 text-center border-dashed">
          <div className="flex flex-col items-center justify-center gap-4 text-slate-500">
            <BookOpen size={48} weight="duotone" className="opacity-50" />
            <p>No materials have been uploaded for this course yet.</p>
          </div>
        </SpatialCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {materials.map((m) => (
            <SpatialCard key={m.id} className="p-6 flex flex-col gap-4 group cursor-pointer hover:border-lasu-blue/50">
              <div className="flex items-start justify-between">
                <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center group-hover:scale-110 transition-transform">
                  {getIcon(m.type)}
                </div>
                <button 
                  onClick={() => handleDownload(m.id)}
                  disabled={downloadingId === m.id}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-lasu-navy dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                >
                  {downloadingId === m.id ? (
                    <CircleNotch size={18} className="animate-spin text-lasu-blue" />
                  ) : (
                    <DownloadSimple size={18} />
                  )}
                </button>
              </div>
              <div>
                <h3 className="font-bold text-lasu-navy dark:text-white line-clamp-1">{m.title}</h3>
                <p className="text-xs text-slate-500 mt-1">Uploaded {new Date(m.created_at).toLocaleDateString()}</p>
              </div>
              <div className="mt-2 pt-4 border-t border-slate-100 dark:border-slate-800/50">
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    const event = new CustomEvent("open-ai-tutor", {
                      detail: { context: { type: "material", id: m.id, name: m.title } }
                    });
                    window.dispatchEvent(event);
                  }}
                  className="w-full py-2 bg-lasu-blue/10 hover:bg-lasu-blue/20 text-lasu-blue rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition-colors"
                >
                  <Sparkle size={16} weight="fill" /> Ask Maven
                </button>
              </div>
            </SpatialCard>
          ))}
        </div>
      )}
    </div>
  );
}
