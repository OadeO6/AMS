"use client";

import React, { useEffect, useState, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  FilePdf, FileText, PresentationChart, Link as LinkIcon, 
  DownloadSimple, BookOpen, CircleNotch, Plus, X, UploadSimple 
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerCourseMaterialsPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [materials, setMaterials] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Upload Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    type: "note",
    visibility: "students_only"
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const fetchMaterials = async () => {
    try {
      const { data } = await api.get(`/lecturer/courses/${courseId}/materials`);
      setMaterials(data.materials || data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMaterials();
  }, [courseId]);

  const getIcon = (type: string) => {
    switch (type) {
      case "pdf": return <FilePdf weight="duotone" size={24} className="text-red-500" />;
      case "presentation": 
      case "slide": return <PresentationChart weight="duotone" size={24} className="text-orange-500" />;
      case "link": return <LinkIcon weight="duotone" size={24} className="text-blue-500" />;
      default: return <FileText weight="duotone" size={24} className="text-slate-500" />;
    }
  };

  const handleDownload = async (materialId: string, e: React.MouseEvent) => {
    e.stopPropagation();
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      alert("Please select a file to upload.");
      return;
    }
    if (!formData.title) {
      alert("Please enter a title.");
      return;
    }

    setUploading(true);
    const data = new FormData();
    data.append("title", formData.title);
    data.append("type", formData.type);
    data.append("visibility", formData.visibility);
    data.append("file", selectedFile);

    try {
      await api.post(`/lecturer/courses/${courseId}/materials`, data, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      // Reset form and close modal
      setIsModalOpen(false);
      setFormData({ title: "", type: "note", visibility: "students_only" });
      setSelectedFile(null);
      // Refresh materials list
      setLoading(true);
      await fetchMaterials();
    } catch (e) {
      console.error("Upload failed", e);
      alert("Failed to upload material. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4 relative">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <BookOpen weight="duotone" className="text-lasu-blue" />
          Course Materials
        </h2>
        <button 
          onClick={() => setIsModalOpen(true)}
          className="bg-lasu-blue hover:bg-lasu-blue/90 text-white px-4 py-2 rounded-lg font-medium text-sm transition-colors flex items-center gap-2"
        >
          <Plus size={16} weight="bold" />
          Upload Material
        </button>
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
            <SpatialCard key={m.id} className="p-6 flex flex-col justify-between gap-4 group hover:border-lasu-blue/50">
              <div>
                <div className="flex items-start justify-between mb-3">
                  <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center group-hover:scale-110 transition-transform">
                    {getIcon(m.type)}
                  </div>
                  <div className="flex items-center gap-2">
                    {m.visibility === "ai_only" && (
                      <span className="px-2 py-1 bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 text-[10px] uppercase font-bold rounded">AI Only</span>
                    )}
                    <button 
                      onClick={(e) => handleDownload(m.id, e)}
                      disabled={downloadingId === m.id}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-lasu-navy dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                      title="Download"
                    >
                      {downloadingId === m.id ? (
                        <CircleNotch size={18} className="animate-spin text-lasu-blue" />
                      ) : (
                        <DownloadSimple size={18} />
                      )}
                    </button>
                  </div>
                </div>
                <h3 className="font-bold text-lasu-navy dark:text-white line-clamp-1">{m.title}</h3>
                <p className="text-xs text-slate-500 mt-1 capitalize">Type: {m.type}</p>
                <div className="flex items-center gap-2 mt-2">
                  <div className={`w-2 h-2 rounded-full ${m.indexed ? 'bg-emerald-500' : 'bg-amber-500'}`}></div>
                  <span className="text-xs text-slate-500">{m.indexed ? 'Indexed by AI' : 'Pending indexing'}</span>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
                Uploaded {new Date(m.created_at).toLocaleDateString()}
              </p>
            </SpatialCard>
          ))}
        </div>
      )}

      {/* Upload Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Upload Material</h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleUploadSubmit} className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                <input 
                  type="text" 
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  placeholder="e.g. Week 1 Lecture Slides"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Type</label>
                  <select 
                    value={formData.type}
                    onChange={(e) => setFormData({...formData, type: e.target.value})}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  >
                    <option value="note">Note</option>
                    <option value="slide">Slide</option>
                    <option value="document">Document</option>
                    <option value="resource">Resource</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Visibility</label>
                  <select 
                    value={formData.visibility}
                    onChange={(e) => setFormData({...formData, visibility: e.target.value})}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  >
                    <option value="students_only">Students Only</option>
                    <option value="both">Students & AI</option>
                    <option value="ai_only">AI Only (Private)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">File</label>
                <div className="relative flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer">
                  <input 
                    type="file" 
                    onChange={handleFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    required
                  />
                  <UploadSimple size={32} weight="duotone" className="text-slate-400 mb-2" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300 text-center">
                    {selectedFile ? selectedFile.name : "Click or drag file to upload"}
                  </p>
                  {selectedFile && (
                    <p className="text-xs text-slate-500 mt-1">
                      {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={uploading || !selectedFile || !formData.title}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {uploading ? (
                    <><CircleNotch size={16} className="animate-spin" /> Uploading...</>
                  ) : (
                    "Upload"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
