"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  CaretLeft, UserFocus, CheckCircle, Robot, Clock, CircleNotch, PaperPlaneRight, Sparkle, FileArrowDown
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerGradingPage({ 
  params,
  searchParams
}: { 
  params: Promise<{ courseId: string, taskId: string, submissionId: string }>,
  searchParams: Promise<{ studentName?: string; matricNum?: string }>
}) {
  const { courseId, taskId, submissionId } = use(params);
  const resolvedSearchParams = use(searchParams);
  const studentName = resolvedSearchParams.studentName || "Unknown Student";
  const matricNum = resolvedSearchParams.matricNum || "";
  const router = useRouter();

  const [task, setTask] = useState<any>(null);
  const [submission, setSubmission] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Grading State maps subQuestionId -> { score, feedback }
  const [grades, setGrades] = useState<Record<string, { score: number | string; feedback: string }>>({});
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState(false);

  const fetchGradingData = async () => {
    try {
      const [taskRes, subRes] = await Promise.all([
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}`),
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/${submissionId}`)
      ]);
      setTask(taskRes.data);
      setSubmission(subRes.data);

      // Initialize grading state from existing breakdown/sub_scores
      const initialGrades: Record<string, { score: number | string; feedback: string }> = {};
      if (subRes.data.breakdown) {
        subRes.data.breakdown.forEach((mq: any) => {
          mq.sub_scores.forEach((sub: any) => {
            initialGrades[sub.sub_question_id] = {
              score: sub.real_score !== null && sub.real_score !== undefined ? sub.real_score : (sub.ai_score !== null && sub.ai_score !== undefined ? sub.ai_score : ""),
              feedback: sub.feedback || ""
            };
          });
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

  const handleGradeChange = (subQuestionId: string, field: "score" | "feedback", value: any) => {
    setGrades(prev => ({
      ...prev,
      [subQuestionId]: {
        ...prev[subQuestionId],
        [field]: value
      }
    }));
  };

  const handleApproveAIGrades = async () => {
    try {
      setApproving(true);
      await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/approve-ai-grades`, {
        submission_ids: [submissionId]
      });
      alert("AI grades approved successfully!");
      await fetchGradingData();
    } catch (e) {
      console.error(e);
      alert("Failed to approve AI grades.");
    } finally {
      setApproving(false);
    }
  };

  const handleSubmitGrades = async () => {
    try {
      setSubmitting(true);
      // Construct payload targeting sub-questions
      const payload = {
        grades: Object.keys(grades).map(qId => ({
          sub_question_id: qId,
          real_score: Number(grades[qId].score) || 0,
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
    return (
      <div className="p-12 text-center text-slate-500 flex flex-col items-center justify-center gap-3">
        <CircleNotch size={32} className="animate-spin text-lasu-blue" />
        <span>Loading submission data...</span>
      </div>
    );
  }

  if (!task || !submission) {
    return <div className="p-12 text-center text-slate-500">Data not found.</div>;
  }

  const getSubQuestionText = (subQuestionId: string) => {
    if (!task?.questions) return "Sub-question details";
    for (const mq of task.questions) {
      if (mq.sub_questions) {
        const sq = mq.sub_questions.find((s: any) => s.id === subQuestionId);
        if (sq) return sq.text;
      }
    }
    return "Sub-question details";
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case "ungraded":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 uppercase tracking-wider">
            <Clock weight="fill" /> Ungraded
          </span>
        );
      case "pending_ai_grade":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 uppercase tracking-wider animate-pulse">
            <CircleNotch weight="bold" className="animate-spin" /> Pending AI Grade
          </span>
        );
      case "ai_graded":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 uppercase tracking-wider">
            <Robot weight="fill" /> AI Graded
          </span>
        );
      case "approved":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 uppercase tracking-wider">
            <CheckCircle weight="fill" /> Approved
          </span>
        );
      case "manually_adjusted":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 uppercase tracking-wider">
            <UserFocus weight="fill" /> Manually Adjusted
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 uppercase tracking-wider">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4 relative pb-28">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Link href={`/lecturer/courses/${courseId}/tasks/${taskId}`} className="p-2 bg-white/40 dark:bg-black/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 hover:bg-white dark:hover:bg-slate-900 transition-colors text-slate-500">
            <CaretLeft size={20} weight="bold" />
          </Link>
          <div>
            <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-2">
              <UserFocus weight="duotone" className="text-lasu-blue" />
              Grading: {studentName}
            </h2>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="text-sm text-slate-500">Task: {task.title}</span>
              {matricNum && (
                <>
                  <span className="text-slate-300 dark:text-slate-700">•</span>
                  <span className="text-sm font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded">
                    Matric No: {matricNum}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 bg-white dark:bg-slate-900 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200 mr-2 flex items-center gap-1.5">
            <span className="text-slate-500 font-medium">Overall Score:</span> 
            {submission.total_score !== null && submission.total_score !== undefined ? (
              <span className="text-lasu-blue font-extrabold">{submission.total_score}</span>
            ) : (
              <span className="text-slate-400 italic font-normal">Not graded</span>
            )}
            <span className="text-slate-400 font-normal">/</span>
            <span className="text-slate-600 dark:text-slate-400">{submission.max_score || task.total_score || 0}</span>
          </div>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-slate-500">Status:</span>
            {renderStatusBadge(submission.grading_status)}
          </div>
          {submission.grading_status === "ai_graded" && (
            <button
              onClick={handleApproveAIGrades}
              disabled={approving}
              className="ml-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 shadow transition-colors disabled:opacity-50"
            >
              {approving ? (
                <CircleNotch size={14} className="animate-spin" />
              ) : (
                <Sparkle size={14} weight="fill" />
              )}
              Approve AI Grade
            </button>
          )}
        </div>
      </div>

      {/* Student Submission File Card */}
      {submission.file_url && (
        <SpatialCard className="p-6 bg-slate-50/50 dark:bg-slate-900/20 border border-slate-200/50 dark:border-slate-800/50">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-3 bg-lasu-blue/10 text-lasu-blue rounded-xl shrink-0">
                <FileArrowDown size={24} weight="duotone" />
              </div>
              <div>
                <h3 className="font-bold text-lasu-navy dark:text-white text-lg">Student Submission Document</h3>
                <p className="text-sm text-slate-500 mt-0.5">Please review the submitted document to grade the questions below.</p>
              </div>
            </div>
            <a 
              href={submission.file_url} 
              target="_blank" 
              rel="noreferrer" 
              className="inline-flex items-center justify-center px-6 py-2.5 text-sm font-bold text-white bg-lasu-gradient hover:opacity-90 rounded-xl shadow-md transition-all gap-2 whitespace-nowrap"
            >
              <PaperPlaneRight size={16} weight="bold" /> View / Download Document
            </a>
          </div>
        </SpatialCard>
      )}

      {/* Questions & Sub-questions breakdown */}
      <div className="grid grid-cols-1 gap-8">
        {submission.breakdown?.map((mq: any, mqIdx: number) => {
          return (
            <div key={mq.question} className="flex flex-col gap-4 border-l-2 border-slate-100 dark:border-slate-800/50 pl-4 md:pl-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-bold text-lasu-navy dark:text-white uppercase tracking-wider">
                  Question {mq.question}
                </h3>
                <div className="text-sm text-slate-500 font-medium">
                  Section Score: <span className="font-bold text-slate-700 dark:text-slate-300">{mq.total}</span> / {mq.max}
                </div>
              </div>

              <div className="flex flex-col gap-6">
                {mq.sub_scores?.map((sub: any) => {
                  const currentGrade = grades[sub.sub_question_id] || { score: "", feedback: "" };
                  const subText = getSubQuestionText(sub.sub_question_id);

                  return (
                    <SpatialCard key={sub.sub_question_id} className="p-0 overflow-hidden flex flex-col md:flex-row">
                      {/* Left Side: Sub-Question & Info */}
                      <div className="flex-1 p-6 border-b md:border-b-0 md:border-r border-slate-100 dark:border-slate-800/50 bg-slate-50/50 dark:bg-slate-900/20">
                        <div className="flex items-start gap-3 mb-4">
                          <span className="w-8 h-8 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center text-sm font-bold shrink-0">
                            {sub.sub}
                          </span>
                          <div>
                            <h4 className="font-bold text-lasu-navy dark:text-white text-base">{subText}</h4>
                            <span className="text-xs uppercase font-bold text-slate-400 tracking-wider">Worth {sub.max} points</span>
                          </div>
                        </div>

                        {sub.ai_score !== null && sub.ai_score !== undefined && (
                          <div className="mt-4 p-3 bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/30 rounded-lg">
                            <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 font-bold text-xs uppercase tracking-wider mb-1">
                              <Robot size={14} weight="fill" /> AI Grading
                            </div>
                            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Suggested Score: {sub.ai_score} / {sub.max}</p>
                          </div>
                        )}
                      </div>

                      {/* Right Side: Grading Input */}
                      <div className="w-full md:w-80 p-6 flex flex-col gap-4">
                        <div>
                          <label className="block text-sm font-bold text-lasu-navy dark:text-slate-300 mb-1">Score ({sub.max} max)</label>
                          <input 
                            type="number" 
                            value={currentGrade.score}
                            onChange={(e) => handleGradeChange(sub.sub_question_id, "score", e.target.value)}
                            className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-lg focus:outline-none focus:border-lasu-blue"
                            min="0"
                            max={sub.max}
                            placeholder="0"
                          />
                        </div>

                        <div className="flex-1 flex flex-col">
                          <label className="block text-sm font-bold text-lasu-navy dark:text-slate-300 mb-1">Feedback</label>
                          <textarea 
                            value={currentGrade.feedback}
                            onChange={(e) => handleGradeChange(sub.sub_question_id, "feedback", e.target.value)}
                            className="w-full flex-1 px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue resize-none min-h-[120px]"
                            placeholder="Add comments..."
                          />
                        </div>
                      </div>
                    </SpatialCard>
                  );
                })}
              </div>
            </div>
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
          
          {submission.grading_status === "ai_graded" && (
            <button 
              onClick={handleApproveAIGrades}
              disabled={approving || submitting}
              className="px-6 py-2.5 text-sm font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl shadow-lg transition-all disabled:opacity-50 flex items-center gap-2"
            >
              {approving ? (
                <><CircleNotch size={18} className="animate-spin" /> Approving...</>
              ) : (
                <><Sparkle size={18} weight="fill" /> Approve AI Grading</>
              )}
            </button>
          )}

          <button 
            onClick={handleSubmitGrades}
            disabled={submitting || approving}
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
