"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { 
  CaretLeft, ListChecks, Robot, FilePdf, Users, CheckCircle, 
  Clock, Plus, UploadSimple, X, CircleNotch, Question, CaretDown, CaretUp
} from "@phosphor-icons/react/dist/ssr";

export default function LecturerTaskDetailPage({ params }: { params: Promise<{ courseId: string, taskId: string }> }) {
  const { courseId, taskId } = use(params);
  const [task, setTask] = useState<any>(null);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Bulk Approve State
  const [selectedSubmissions, setSelectedSubmissions] = useState<string[]>([]);
  const [approving, setApproving] = useState(false);

  // Tab State
  const [activeTab, setActiveTab] = useState<"overview" | "submissions">("overview");

  // Add/Edit Question Modal State
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionData, setQuestionData] = useState({ text: "", type: "free_text", score: 10, options: "" });
  const [addingQuestion, setAddingQuestion] = useState(false);
  
  // Collapsible state for sub-questions
  const [expandedQuestions, setExpandedQuestions] = useState<Record<string, boolean>>({});

  const toggleQuestionExpand = (qId: string) => {
    setExpandedQuestions(prev => ({
      ...prev,
      [qId]: !prev[qId]
    }));
  };

  // Edit Task State
  const [isEditTaskModalOpen, setIsEditTaskModalOpen] = useState(false);
  const [editTaskData, setEditTaskData] = useState({ title: "", description: "", due_date: "" });
  const [savingTask, setSavingTask] = useState(false);

  // Upload Marking Guide State
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [uploadingGuide, setUploadingGuide] = useState(false);

  const fetchTaskDetails = async () => {
    try {
      const [taskRes, subsRes] = await Promise.all([
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}`),
        api.get(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions`)
      ]);
      setTask(taskRes.data);
      setSubmissions(subsRes.data.submissions || []);
    } catch (e) {
      console.error("Failed to fetch task details", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTaskDetails();
  }, [courseId, taskId]);

  const handleToggleAIGrading = async (enabled: boolean) => {
    try {
      // Optimistic update
      setTask({ ...task, ai_grading: enabled });
      await api.patch(`/lecturer/courses/${courseId}/tasks/${taskId}/ai-grading`, { enabled });
    } catch (e) {
      console.error(e);
      // Revert on failure
      setTask({ ...task, ai_grading: !enabled });
      alert("Failed to toggle AI Grading.");
    }
  };

  const handleOpenEditTask = () => {
    const dt = new Date(task.due_date);
    const tzOffset = dt.getTimezoneOffset() * 60000;
    const localISOTime = (new Date(dt.getTime() - tzOffset)).toISOString().slice(0, 16);
    
    setEditTaskData({
      title: task.title,
      description: task.description || "",
      due_date: localISOTime
    });
    setIsEditTaskModalOpen(true);
  };

  const handleEditTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingTask(true);
      const payload = {
        title: editTaskData.title,
        description: editTaskData.description,
        due_date: new Date(editTaskData.due_date).toISOString()
      };
      await api.patch(`/lecturer/courses/${courseId}/tasks/${taskId}`, payload);
      setIsEditTaskModalOpen(false);
      await fetchTaskDetails();
    } catch (err) {
      console.error(err);
      alert("Failed to update task.");
    } finally {
      setSavingTask(false);
    }
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setAddingQuestion(true);
      const payload: any = {
        text: questionData.text,
        type: questionData.type,
        score: questionData.score
      };
      
      if (questionData.type === "mcq" && questionData.options) {
        payload.options = questionData.options.split(",").map(s => s.trim());
      }

      if (editingQuestionId) {
        await api.patch(`/lecturer/courses/${courseId}/tasks/${taskId}/questions/${editingQuestionId}`, payload);
      } else {
        await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/questions`, payload);
      }
      
      setQuestionData({ text: "", type: "free_text", score: 10, options: "" });
      setEditingQuestionId(null);
      setIsQuestionModalOpen(false);
      await fetchTaskDetails();
    } catch (e) {
      console.error(e);
      alert("Failed to save question.");
    } finally {
      setAddingQuestion(false);
    }
  };

  const handleEditQuestion = (q: any) => {
    setEditingQuestionId(q.id);
    setQuestionData({
      text: q.text,
      type: q.type,
      score: q.score,
      options: q.options ? q.options.join(", ") : ""
    });
    setIsQuestionModalOpen(true);
  };

  const handleDeleteQuestion = async (qId: string) => {
    if (!confirm("Are you sure you want to delete this question?")) return;
    try {
      await api.delete(`/lecturer/courses/${courseId}/tasks/${taskId}/questions/${qId}`);
      await fetchTaskDetails();
    } catch (e) {
      console.error(e);
      alert("Failed to delete question.");
    }
  };

  const handleUploadGuide = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    
    try {
      setUploadingGuide(true);
      // Mocking file upload to cloud, just sending a mock URL to backend
      const mockUrl = `https://storage.example.com/guides/${e.target.files[0].name}`;
      
      // Step 1: Generate the marking guide structure via AI parsing
      const genRes = await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/marking-guide/generate`, {
        file_url: mockUrl
      });
      const generatedQuestions = genRes.data.questions || [];
      
      // Step 2: Save the generated marking guide structure
      await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/marking-guide`, {
        questions: generatedQuestions,
        replace: true
      });
      
      setIsGuideModalOpen(false);
      await fetchTaskDetails();
    } catch (err) {
      console.error(err);
      alert("Failed to upload marking guide.");
    } finally {
      setUploadingGuide(false);
    }
  };

  const handleBulkApprove = async () => {
    if (selectedSubmissions.length === 0) return;
    try {
      setApproving(true);
      await api.post(`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/approve-ai-grades`, {
        submission_ids: selectedSubmissions
      });
      setSelectedSubmissions([]);
      await fetchTaskDetails();
    } catch (err) {
      console.error(err);
      alert("Failed to approve AI grades.");
    } finally {
      setApproving(false);
    }
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      const aiGraded = submissions.filter(s => s.grading_status === "ai_graded").map(s => s.id);
      setSelectedSubmissions(aiGraded);
    } else {
      setSelectedSubmissions([]);
    }
  };

  const handleSelectOne = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedSubmissions(prev => [...prev, id]);
    } else {
      setSelectedSubmissions(prev => prev.filter(x => x !== id));
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-slate-500">Loading task details...</div>;
  }

  if (!task) {
    return <div className="p-12 text-center text-slate-500">Task not found.</div>;
  }

  return (
    <div className="flex flex-col gap-6 mt-4 relative">
      {/* Back button & Header */}
      <div className="flex items-center gap-4">
        <Link href={`/lecturer/courses/${courseId}/tasks`} className="p-2 bg-white/40 dark:bg-black/40 rounded-xl border border-slate-200/50 dark:border-slate-800/50 hover:bg-white dark:hover:bg-slate-900 transition-colors text-slate-500">
          <CaretLeft size={20} weight="bold" />
        </Link>
        <div>
          <h2 className="text-2xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-2">
            <ListChecks weight="duotone" className="text-lasu-blue" />
            {task.title}
          </h2>
        </div>
      </div>

      {/* Internal Tabs */}
      <div className="flex bg-slate-100 dark:bg-slate-800/50 p-1 rounded-xl w-fit">
        <button 
          onClick={() => setActiveTab("overview")}
          className={`px-6 py-2 text-sm font-medium rounded-lg transition-colors ${activeTab === "overview" ? "bg-white dark:bg-slate-700 text-lasu-navy dark:text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
        >
          Overview & Questions
        </button>
        <button 
          onClick={() => setActiveTab("submissions")}
          className={`px-6 py-2 text-sm font-medium rounded-lg transition-colors flex items-center gap-2 ${activeTab === "submissions" ? "bg-white dark:bg-slate-700 text-lasu-navy dark:text-white shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
        >
          Submissions
          <span className="bg-slate-200 dark:bg-slate-600 px-2 py-0.5 rounded-full text-xs">{submissions.length}</span>
        </button>
      </div>

      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Task Details & Grading Settings */}
          <div className="flex flex-col gap-6 lg:col-span-1">
            <SpatialCard className="p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-lg text-lasu-navy dark:text-white">Task Details</h3>
                <button onClick={handleOpenEditTask} className="text-sm font-medium text-lasu-blue hover:underline">Edit</button>
              </div>
              <div className="flex flex-col gap-4 text-sm">
                <div>
                  <span className="block text-slate-500 mb-1">Description</span>
                  <p className="text-lasu-navy dark:text-slate-300">{task.description || "No description provided."}</p>
                </div>
                <div className="flex justify-between items-center py-3 border-t border-slate-100 dark:border-slate-800/50">
                  <span className="text-slate-500">Due Date</span>
                  <span className="font-medium text-lasu-navy dark:text-white">
                    {new Date(task.due_date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
                <div className="flex justify-between items-center py-3 border-t border-slate-100 dark:border-slate-800/50">
                  <span className="text-slate-500">Total Score</span>
                  <span className="font-medium text-lasu-navy dark:text-white">{task.total_score} pts</span>
                </div>
              </div>
            </SpatialCard>

            <SpatialCard className="p-6">
              <h3 className="font-bold text-lg text-lasu-navy dark:text-white mb-4">Grading Settings</h3>
              
              <div className="flex items-center justify-between p-3 bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/30 rounded-xl mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-900/30 flex items-center justify-center text-purple-600 dark:text-purple-400">
                    <Robot size={18} weight="fill" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-lasu-navy dark:text-white">AI Grading</h4>
                    {!task.marking_guide_id && (
                      <span className="text-[10px] text-purple-500 font-medium">Requires marking guide</span>
                    )}
                  </div>
                </div>
                <label className={`relative inline-flex items-center ${!task.marking_guide_id ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
                  <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={!!task?.ai_grading}
                    disabled={!task?.marking_guide_id}
                    onChange={(e) => handleToggleAIGrading(e.target.checked)}
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-lasu-blue/20 dark:peer-focus:ring-lasu-blue/10 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-lasu-blue"></div>
                </label>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800/50">
                <span className="block text-slate-500 text-sm mb-2">Marking Guide</span>
                {task.marking_guide_id ? (
                  <div className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-700 rounded-lg">
                    <div className="flex items-center gap-2">
                      <FilePdf size={20} className="text-red-500" />
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Marking Guide Configured</span>
                    </div>
                    <button onClick={() => setIsGuideModalOpen(true)} className="text-xs text-lasu-blue hover:underline font-medium">Replace</button>
                  </div>
                ) : (
                  <button 
                    onClick={() => setIsGuideModalOpen(true)}
                    className="w-full py-2 border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    <UploadSimple size={16} />
                    Upload Guide
                  </button>
                )}
              </div>
            </SpatialCard>
          </div>

          {/* Right Column: Questions */}
          <div className="lg:col-span-2">
            <SpatialCard className="p-6 h-full">
              <div className="flex justify-between items-center mb-6">
                <h3 className="font-bold text-lg text-lasu-navy dark:text-white flex items-center gap-2">
                  <Question size={20} className="text-lasu-blue" weight="duotone" />
                  Questions ({task.questions?.length || 0})
                </h3>
                <button 
                  onClick={() => {
                    setEditingQuestionId(null);
                    setQuestionData({ text: "", type: "free_text", score: 10, options: "" });
                    setIsQuestionModalOpen(true);
                  }}
                  className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-lasu-navy dark:text-white px-3 py-1.5 rounded-lg font-medium text-sm transition-colors flex items-center gap-1.5"
                >
                  <Plus size={14} weight="bold" />
                  Add Question
                </button>
              </div>

              {task.questions && task.questions.length > 0 ? (
                <div className="flex flex-col gap-4">
                  {task.questions.map((q: any, idx: number) => (
                    <div key={q.id} className="p-4 bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 rounded-xl relative group">
                      <div className="absolute top-4 right-4 flex items-center gap-3">
                        <div className="text-xs font-bold text-slate-400 bg-white dark:bg-slate-800 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700">
                          {q.score} pts
                        </div>
                        <button onClick={() => handleEditQuestion(q)} className="text-xs text-lasu-blue hover:underline">Edit</button>
                        <button onClick={() => handleDeleteQuestion(q.id)} className="text-xs text-red-500 hover:underline">Delete</button>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <div className="w-full pr-16">
                          <p className="font-medium text-lasu-navy dark:text-white mb-2">{q.text}</p>
                          <span className="text-xs uppercase font-bold text-slate-400 tracking-wider">Type: {(q.type || "free_text").replace('_', ' ')}</span>
                          
                          {q.type === "mcq" && q.options && (
                            <div className="mt-3 flex flex-col gap-2">
                              {q.options.map((opt: string, i: number) => (
                                <div key={i} className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-600 dark:text-slate-300">
                                  {opt}
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Sub questions display */}
                          {q.sub_questions && q.sub_questions.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-800/80">
                              <button 
                                type="button"
                                onClick={() => toggleQuestionExpand(q.id)}
                                className="flex items-center gap-1.5 text-xs font-semibold text-lasu-blue hover:text-lasu-blue/80 transition-colors"
                              >
                                {expandedQuestions[q.id] ? <CaretUp size={14} weight="bold" /> : <CaretDown size={14} weight="bold" />}
                                {expandedQuestions[q.id] ? "Hide Sub-Questions" : `Show Sub-Questions (${q.sub_questions.length})`}
                              </button>
                              
                              {expandedQuestions[q.id] && (
                                <div className="mt-3 flex flex-col gap-3 pl-4 border-l-2 border-slate-200 dark:border-slate-700">
                                  {q.sub_questions.map((sq: any) => (
                                    <div key={sq.id} className="flex justify-between items-start gap-4 text-sm text-slate-600 dark:text-slate-300">
                                      <div>
                                        <span className="font-bold text-xs text-slate-400 mr-2">{q.number || (idx + 1)}.{sq.number}</span>
                                        {sq.text}
                                      </div>
                                      <span className="text-xs font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200/50 dark:border-slate-700 shrink-0">
                                        {sq.score} pts
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-500">
                  <p>No questions added yet.</p>
                </div>
              )}
            </SpatialCard>
          </div>
        </div>
      )}

      {activeTab === "submissions" && (
        <SpatialCard className="overflow-hidden">
          {submissions.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              No students have submitted this task yet.
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/50 dark:bg-slate-900/20">
                <div className="text-sm text-slate-500">
                  {selectedSubmissions.length} selected
                </div>
                {selectedSubmissions.length > 0 && (
                  <button 
                    onClick={handleBulkApprove}
                    disabled={approving}
                    className="bg-lasu-blue hover:bg-lasu-blue/90 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {approving ? <CircleNotch className="animate-spin" /> : <CheckCircle weight="bold" />}
                    Approve AI Grades
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                      <th className="px-6 py-4 w-12">
                        <input 
                          type="checkbox" 
                          className="rounded border-slate-300 text-lasu-blue focus:ring-lasu-blue"
                          onChange={handleSelectAll}
                          checked={
                            submissions.filter(s => s.grading_status === "ai_graded").length > 0 &&
                            selectedSubmissions.length === submissions.filter(s => s.grading_status === "ai_graded").length
                          }
                        />
                      </th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Student</th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Matric No.</th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Submitted At</th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Score</th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">Status</th>
                      <th className="px-6 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                    {submissions.map((sub: any) => (
                      <tr key={sub.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors">
                        <td className="px-6 py-4">
                          {sub.grading_status === "ai_graded" && (
                            <input 
                              type="checkbox" 
                              className="rounded border-slate-300 text-lasu-blue focus:ring-lasu-blue"
                              checked={selectedSubmissions.includes(sub.id)}
                              onChange={(e) => handleSelectOne(sub.id, e.target.checked)}
                            />
                          )}
                        </td>
                        <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-lasu-blue/10 flex items-center justify-center text-lasu-blue font-bold text-xs uppercase">
                            {sub.student_name.charAt(0)}
                          </div>
                          <span className="font-medium text-lasu-navy dark:text-white">
                            {sub.student_name}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-mono text-sm text-slate-700 dark:text-slate-300">
                          {sub.matric_num || <span className="text-slate-400 italic text-xs">N/A</span>}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-500">
                        {new Date(sub.submitted_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                      </td>
                      <td className="px-6 py-4">
                        {sub.total_score !== null ? (
                          <span className="font-bold text-lasu-navy dark:text-white">
                            {sub.total_score} <span className="text-slate-400 font-normal">/ {task.total_score}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">- / {task.total_score}</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        {sub.grading_status === "ungraded" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            <Clock weight="fill" /> Ungraded
                          </span>
                        )}
                        {sub.grading_status === "pending_ai_grade" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 animate-pulse">
                            <CircleNotch weight="bold" className="animate-spin" /> Pending AI Grading
                          </span>
                        )}
                        {sub.grading_status === "ai_graded" && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
                            <Robot weight="fill" /> AI Graded
                          </span>
                        )}
                        {(sub.grading_status === "approved" || sub.grading_status === "manually_adjusted") && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                            <CheckCircle weight="fill" /> Graded
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <Link href={`/lecturer/courses/${courseId}/tasks/${taskId}/submissions/${sub.id}?studentName=${encodeURIComponent(sub.student_name)}&matricNum=${encodeURIComponent(sub.matric_num || "")}`} className="text-sm font-medium text-lasu-blue hover:underline">
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SpatialCard>
    )}

      {/* Add Question Modal */}
      {isQuestionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-lasu-navy dark:text-white">
                {editingQuestionId ? "Edit Question" : "Add Question"}
              </h3>
              <button onClick={() => setIsQuestionModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleAddQuestion} className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Question Text</label>
                <textarea 
                  value={questionData.text}
                  onChange={(e) => setQuestionData({...questionData, text: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue resize-none h-20"
                  placeholder="Enter the question..."
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Type</label>
                  <select 
                    value={questionData.type}
                    onChange={(e) => setQuestionData({...questionData, type: e.target.value})}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  >
                    <option value="free_text">Free Text</option>
                    <option value="mcq">Multiple Choice</option>
                    <option value="document_upload">Document Upload</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Score</label>
                  <input 
                    type="number" 
                    value={questionData.score}
                    onChange={(e) => setQuestionData({...questionData, score: Number(e.target.value)})}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                    min="1"
                    required
                  />
                </div>
              </div>

              {questionData.type === "mcq" && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Options (comma separated)</label>
                  <input 
                    type="text" 
                    value={questionData.options}
                    onChange={(e) => setQuestionData({...questionData, options: e.target.value})}
                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                    placeholder="Option A, Option B, Option C"
                    required
                  />
                </div>
              )}

              <div className="mt-4 flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsQuestionModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={addingQuestion || !questionData.text}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {addingQuestion ? <CircleNotch size={16} className="animate-spin" /> : "Save Question"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upload Marking Guide Modal */}
      {isGuideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-200 p-6 text-center">
            <h3 className="text-xl font-bold text-lasu-navy dark:text-white mb-2">Upload Marking Guide</h3>
            <p className="text-sm text-slate-500 mb-6">Select a PDF to act as the ground-truth marking guide for AI Grading.</p>
            
            <div className="relative flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer mb-4">
              {uploadingGuide ? (
                <CircleNotch size={32} className="animate-spin text-lasu-blue mb-2" />
              ) : (
                <UploadSimple size={32} weight="duotone" className="text-slate-400 mb-2" />
              )}
              <input 
                type="file" 
                accept=".pdf"
                onChange={handleUploadGuide}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                disabled={uploadingGuide}
              />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {uploadingGuide ? "Uploading..." : "Click to select file"}
              </p>
            </div>

            <button 
              onClick={() => setIsGuideModalOpen(false)}
              className="text-sm font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Edit Task Modal */}
      {isEditTaskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-6 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-lasu-navy dark:text-white">Edit Task</h3>
              <button onClick={() => setIsEditTaskModalOpen(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X size={20} weight="bold" />
              </button>
            </div>
            
            <form onSubmit={handleEditTaskSubmit} className="p-6 flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Title</label>
                <input 
                  type="text" 
                  value={editTaskData.title}
                  onChange={(e) => setEditTaskData({...editTaskData, title: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea 
                  value={editTaskData.description}
                  onChange={(e) => setEditTaskData({...editTaskData, description: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue resize-none h-24"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Due Date</label>
                <input 
                  type="datetime-local" 
                  value={editTaskData.due_date}
                  onChange={(e) => setEditTaskData({...editTaskData, due_date: e.target.value})}
                  className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-lasu-blue"
                  required
                />
              </div>

              <div className="mt-4 flex justify-end gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsEditTaskModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={savingTask || !editTaskData.title}
                  className="px-4 py-2 text-sm font-medium text-white bg-lasu-blue hover:bg-lasu-blue/90 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {savingTask ? <CircleNotch size={16} className="animate-spin" /> : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
