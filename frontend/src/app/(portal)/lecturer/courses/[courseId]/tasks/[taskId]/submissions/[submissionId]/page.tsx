"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  CaretLeft, UserFocus, CheckCircle, Robot, Clock, CircleNotch, PaperPlaneRight
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerGradingPage({ 
  params,
  searchParams
}: { 
  params: Promise<{ courseId: string, taskId: string, submissionId: string }>,
  searchParams: Promise<{ studentName?: string }>
}) {
  const { courseId, taskId, submissionId } = use(params);
  const resolvedSearchParams = use(searchParams);
  const studentName = resolvedSearchParams.studentName || "Unknown Student";
  const router = useRouter();

  const [task, setTask] = useState<any>(null);
  const [submission, setSubmission] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Grading State maps questionId -> { score, feedback }
  const [grades, setGrades] = useState<Record<string, { score: number | string; feedback: string }>>({});
  const [submitting, setSubmitting] = useState(false);

  const fetchGradingData = async () => {
    try {
      const [taskRes, subRes] = await Promise.all([
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}`),
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/${submissionId}`)
      ]);
      setTask(taskRes.data);
      setSubmission(subRes.data);

      // Initialize grading state from existing answers
      const initialGrades: Record<string, { score: number | string; feedback: string }> = {};
      if (subRes.data.answers) {
        subRes.data.answers.forEach((ans: any) => {
          initialGrades[ans.question_id] = {
            score: ans.score !== null ? ans.score : "",
            feedback: ans.feedback || ""
          };
        });
      }
      setGrades(initialGrades);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGradingData();
  }, [courseId, taskId, submissionId]);

  const handleGradeChange = (questionId: string, field: "score" | "feedback", value: any) => {
    setGrades(prev => ({
      ...prev,
      [questionId]: {
        ...prev[questionId],
        [field]: value
      }
    }));
  };

  const handleSubmitGrades = async () => {
    try {
      setSubmitting(true);
      // Construct payload
      const payload = {
        grades: Object.keys(grades).map(qId => ({
          question_id: qId,
          score: Number(grades[qId].score) || 0,
          feedback: grades[qId].feedback
        }))
      };

      await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/${submissionId}/grade`, payload);
      
      alert("Grades submitted successfully!");
      router.push(`/lecturer/courses/${courseId}/tasks/${taskId}`);
    } catch (e) {
      console.error(e);
      alert("Failed to submit grades.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-slate-500">Loading submission data...</div>;
  }

  if (!task || !submission) {
    return <div className="p-12 text-center text-slate-500">Data not found.</div>;
  }

  const getAnswerForQuestion = (questionId: string) => {
    return submission.answers?.find((a: any) => a.question_id === questionId);
  };

  return (
    <div className="flex flex-col gap-6 mt-4 relative pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href={`/lecturer/courses/${courseId}/tasks/${taskId}`} className="p-2 bg-white/40 dark:bg-black/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 hover:bg-white dark:hover:bg-slate-900 transition-colors text-slate-500">
            <CaretLeft size={20} weight="bold" />
          </Link>
          <div>
            <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-2">
              <UserFocus weight="duotone" className="text-lasu-blue" />
              Grading: {studentName}
            </h2>
            <p className="text-sm text-slate-500 mt-1">Task: {task.title}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-white dark:bg-slate-900 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-sm font-medium text-slate-500">Status:</span>
          {submission.grading_status === "ungraded" && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 uppercase tracking-wider">
              <Clock weight="fill" /> Ungraded
            </span>
          )}
          {submission.grading_status === "ai_draft" && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 uppercase tracking-wider">
              <Robot weight="fill" /> AI Draft
            </span>
          )}
          {(submission.grading_status === "ai_approved" || submission.grading_status === "manually_graded") && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 uppercase tracking-wider">
              <CheckCircle weight="fill" /> Graded
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8">
        {task.questions?.map((q: any, idx: number) => {
          const answer = getAnswerForQuestion(q.id);
          const currentGrade = grades[q.id] || { score: "", feedback: "" };

          return (
            <SpatialCard key={q.id} className="p-0 overflow-hidden flex flex-col md:flex-row">
              {/* Left Side: Question & Answer */}
              <div className="flex-1 p-6 border-b md:border-b-0 md:border-r border-slate-100 dark:border-slate-800/50 bg-slate-50/50 dark:bg-slate-900/20">
                <div className="flex items-start gap-3 mb-6">
                  <span className="w-8 h-8 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center text-sm font-bold shrink-0">
                    Q{idx + 1}
                  </span>
                  <div>
                    <h3 className="font-bold text-lasu-navy dark:text-white text-lg">{q.text}</h3>
                    <span className="text-xs uppercase font-bold text-slate-400 tracking-wider">Worth {q.score} points</span>
                  </div>
                </div>

                <div className="mt-4">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 block">Student's Answer</span>
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 min-h-[100px]">
                    {!answer ? (
                      <span className="text-slate-400 italic">No answer provided.</span>
                    ) : q.type === "mcq" ? (
                      <span className="font-medium text-lasu-navy dark:text-slate-200">{answer.selected_option || "None selected"}</span>
                    ) : q.type === "document_upload" ? (
                      <a href={answer.file_url} target="_blank" rel="noreferrer" className="text-lasu-blue hover:underline font-medium break-all">
                        {answer.file_url || "No file uploaded"}
                      </a>
                    ) : (
                      <p className="text-lasu-navy dark:text-slate-300 whitespace-pre-wrap">{answer.text_answer || "Empty"}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Side: Grading Input */}
              <div className="w-full md:w-80 p-6 flex flex-col gap-4">
                {submission.grading_status === "ai_draft" && answer?.score !== null && (
                  <div className="p-3 bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/30 rounded-lg mb-2">
                    <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 font-bold text-xs uppercase tracking-wider mb-1">
                      <Robot size={14} weight="fill" /> AI Suggestion
                    </div>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Suggested Score: {answer.score}/{q.score}</p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-bold text-lasu-navy dark:text-slate-300 mb-1">Score ({q.score} max)</label>
                  <input 
                    type="number" 
                    value={currentGrade.score}
                    onChange={(e) => handleGradeChange(q.id, "score", e.target.value)}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-lg focus:outline-none focus:border-lasu-blue"
                    min="0"
                    max={q.score}
                    placeholder="0"
                  />
                </div>

                <div className="flex-1 flex flex-col">
                  <label className="block text-sm font-bold text-lasu-navy dark:text-slate-300 mb-1">Feedback</label>
                  <textarea 
                    value={currentGrade.feedback}
                    onChange={(e) => handleGradeChange(q.id, "feedback", e.target.value)}
                    className="w-full flex-1 px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue resize-none min-h-[120px]"
                    placeholder="Add comments..."
                  />
                </div>
              </div>
            </SpatialCard>
          );
        })}
      </div>

      {/* Floating Action Bar for Submission */}
      <div className="fixed bottom-0 left-0 right-0 md:left-[16rem] p-4 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 flex justify-end z-40">
        <div className="flex items-center gap-4 max-w-7xl mx-auto w-full justify-end px-4">
          <button 
            onClick={() => router.push(`/lecturer/courses/${courseId}/tasks/${taskId}`)}
            className="px-6 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmitGrades}
            disabled={submitting}
            className="px-8 py-2.5 text-sm font-bold text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-xl shadow-lg hover:shadow-xl hover:shadow-lasu-blue/20 transition-all disabled:opacity-50 flex items-center gap-2"
          >
            {submitting ? (
              <><CircleNotch size={18} className="animate-spin" /> Saving...</>
            ) : (
              <><PaperPlaneRight size={18} weight="fill" /> Submit Grades</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
