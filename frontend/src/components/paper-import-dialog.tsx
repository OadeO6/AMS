"use client";

import React, { useState } from "react";
import { api } from "@/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { CircleNotch, FileArrowUp, Warning, CheckCircle } from "@phosphor-icons/react/dist/ssr";

export type ImportPreviewRow = {
  line: number;
  raw_matric: string;
  raw_name?: string | null;
  raw_value?: string | null;
  student_id?: string | null;
  student_name?: string | null;
  matric_num?: string | null;
  status?: "present" | "absent" | null;
  score?: number | null;
  confidence?: number | null;
  issue?: string | null;
};

export type ImportPreview = {
  kind: "attendance" | "marks";
  source: "tabular" | "scan";
  rows: ImportPreviewRow[];
  missing_students: { student_id: string; name: string; matric_num: string | null }[];
  matched: number;
  issues: number;
  max_score?: number | null;
};

const ACCEPT = ".csv,.xlsx,.xls,.pdf,.jpg,.jpeg,.png,.webp";

/**
 * Upload a paper sheet (CSV/Excel, or a scan/photo read by AI), preview how
 * every row matched the course roster, then confirm.
 *
 * `previewUrl` is the backend preview endpoint; `onConfirm` receives the
 * lecturer-edited preview and performs the actual write.
 */
export function PaperImportDialog({
  open,
  onOpenChange,
  title,
  description,
  previewUrl,
  confirmLabel,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  previewUrl: string | null;
  confirmLabel: string;
  onConfirm: (preview: ImportPreview, rows: ImportPreviewRow[]) => Promise<void>;
  children?: React.ReactNode; // extra controls (e.g. task picker) shown above the file input
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<ImportPreviewRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setRows([]);
    setError(null);
  };

  const handleOpenChange = (o: boolean) => {
    if (!o) reset();
    onOpenChange(o);
  };

  const handlePreview = async () => {
    if (!file || !previewUrl) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data } = await api.post<ImportPreview>(previewUrl, form, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 180000,
      });
      setPreview(data);
      setRows(data.rows);
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Could not read this sheet.");
    } finally {
      setLoading(false);
    }
  };

  const updateScore = (line: number, value: string) => {
    setRows(prev =>
      prev.map(r => {
        if (r.line !== line) return r;
        const score = value === "" ? null : Number(value);
        let issue: string | null = null;
        if (!r.student_id) issue = r.issue ?? "Not matched";
        else if (score === null || Number.isNaN(score)) issue = "Missing or illegible score";
        else if (score < 0) issue = "Score cannot be negative";
        else if (preview?.max_score && score > preview.max_score) issue = `Score exceeds task maximum (${preview.max_score})`;
        return { ...r, score, issue };
      })
    );
  };

  const toggleStatus = (line: number) => {
    setRows(prev =>
      prev.map(r =>
        r.line === line && r.student_id
          ? { ...r, status: r.status === "present" ? "absent" : "present", issue: r.issue?.startsWith("Unrecognised") ? null : r.issue }
          : r
      )
    );
  };

  const readyCount = rows.filter(r => !r.issue).length;

  const handleConfirm = async () => {
    if (!preview) return;
    setLoading(true);
    setError(null);
    try {
      await onConfirm(preview, rows.filter(r => !r.issue));
      handleOpenChange(false);
    } catch (e: any) {
      setError(e?.response?.data?.detail || "Import failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {!preview && (
          <div className="flex flex-col gap-4">
            {children}
            <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 cursor-pointer hover:border-lasu-blue transition-colors">
              <FileArrowUp size={32} className="text-lasu-blue" />
              <span className="text-sm font-medium">{file ? file.name : "Choose a CSV/Excel file, or a scan/photo of the paper sheet"}</span>
              <span className="text-xs text-slate-500">CSV, XLSX, PDF, JPG, PNG — scans are read by AI and must be checked before saving</span>
              <input type="file" accept={ACCEPT} className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} />
            </label>
          </div>
        )}

        {preview && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-3 text-sm">
              <span className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                Source: {preview.source === "scan" ? "Scanned sheet (AI-read)" : "Spreadsheet"}
              </span>
              <span className="px-2 py-1 rounded bg-emerald-100 text-emerald-700">{readyCount} ready</span>
              <span className="px-2 py-1 rounded bg-amber-100 text-amber-700">{rows.length - readyCount} need attention</span>
              <span className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">{preview.missing_students.length} enrolled students not on sheet</span>
              {preview.max_score ? <span className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">Max score: {preview.max_score}</span> : null}
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="p-2">#</th>
                    <th className="p-2">Matric (as read)</th>
                    <th className="p-2">Matched student</th>
                    <th className="p-2">{preview.kind === "attendance" ? "Status" : "Score"}</th>
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.line} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="p-2 text-slate-400">{r.line}</td>
                      <td className="p-2 font-mono">
                        {r.raw_matric}
                        {r.confidence != null && r.confidence < 0.8 && (
                          <span className="ml-1 text-xs text-amber-600">(low confidence)</span>
                        )}
                      </td>
                      <td className="p-2">{r.student_name || <span className="text-slate-400">{r.raw_name || "—"}</span>}</td>
                      <td className="p-2">
                        {preview.kind === "attendance" ? (
                          <button
                            type="button"
                            disabled={!r.student_id}
                            onClick={() => toggleStatus(r.line)}
                            className={`px-2 py-0.5 rounded text-xs font-bold uppercase ${r.status === "present" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-600"}`}
                          >
                            {r.status || r.raw_value || "?"}
                          </button>
                        ) : (
                          <input
                            type="number"
                            step="0.5"
                            value={r.score ?? ""}
                            disabled={!r.student_id}
                            onChange={e => updateScore(r.line, e.target.value)}
                            className="w-20 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-transparent"
                          />
                        )}
                      </td>
                      <td className="p-2 text-xs">
                        {r.issue ? (
                          <span className="flex items-center gap-1 text-amber-600"><Warning size={14} />{r.issue}</span>
                        ) : (
                          <CheckCircle size={16} className="text-emerald-600" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">Rows with a warning are skipped. Fix a score inline, or correct the sheet and re-upload.</p>
          </div>
        )}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <DialogFooter className="gap-2">
          {preview && (
            <button type="button" onClick={reset} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm">
              Upload another
            </button>
          )}
          {!preview ? (
            <button
              type="button"
              onClick={handlePreview}
              disabled={!file || !previewUrl || loading}
              className="px-4 py-2 rounded-lg bg-lasu-blue text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50"
            >
              {loading && <CircleNotch size={16} className="animate-spin" />}
              {loading ? "Reading sheet..." : "Read sheet"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConfirm}
              disabled={loading || readyCount === 0}
              className="px-4 py-2 rounded-lg bg-lasu-blue text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50"
            >
              {loading && <CircleNotch size={16} className="animate-spin" />}
              {confirmLabel} ({readyCount})
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
