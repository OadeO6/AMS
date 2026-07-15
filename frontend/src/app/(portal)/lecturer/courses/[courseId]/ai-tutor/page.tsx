"use client";

import React, { use, useState, useEffect, useRef } from "react";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from "@/lib/api";
import { streamTutorChat } from "@/lib/tutor-sse";
import { 
  Sparkle, 
  Robot, 
  PaperPlaneRight, 
  ClockCounterClockwise,
  CheckCircle,
  WarningCircle,
  Hourglass,
  ArrowsClockwise
} from "@phosphor-icons/react/dist/ssr";

type MaterialStatus = {
  material_id: string;
  title: string;
  type: string;
  visibility: string;
  eligible_for_indexing: boolean;
  indexed: boolean;
  status: string;
  last_indexed_at: string | null;
  error: string | null;
  gemini_document_name: string | null;
};

type AiStatusResponse = {
  store_provisioned: boolean;
  gemini_store_name: string | null;
  materials: MaterialStatus[];
};

type Message = {
  id: string;
  backendId?: string;
  role: "user" | "ai";
  text: string;
  streaming?: boolean;
  forkSuggestion?: { topic: string; reason: string };
};

export default function LecturerAiTutorPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);

  // Status state
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [reindexingId, setReindexingId] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchStatus();
  }, [courseId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  const fetchStatus = async () => {
    setLoadingStatus(true);
    try {
      const { data } = await api.get(`/lecturer/courses/${courseId}/ai-status`);
      setAiStatus(data);
    } catch (err) {
      console.error("Failed to fetch AI status", err);
    } finally {
      setLoadingStatus(false);
    }
  };

  const handleReindex = async (materialId: string) => {
    setReindexingId(materialId);
    try {
      await api.post(`/lecturer/courses/${courseId}/materials/${materialId}/index`);
      // Re-fetch after a short delay to let the background job start
      setTimeout(fetchStatus, 1500);
    } catch (err) {
      console.error("Failed to trigger re-index", err);
    } finally {
      setReindexingId(null);
    }
  };

  const resetChat = () => {
    setSessionId(null);
    setMessages([]);
  };

  const handleSend = async () => {
    if (!inputText.trim() || isTyping) return;

    const userText = inputText.trim();
    setInputText("");
    
    const userMsg: Message = { id: `user-${Date.now()}`, role: "user", text: userText };
    const aiMsgId = `ai-${Date.now() + 1}`;
    
    setMessages(prev => [...prev, userMsg, { id: aiMsgId, role: "ai", text: "", streaming: true }]);
    setIsTyping(true);

    try {
      let activeSessionId = sessionId;
      
      if (!activeSessionId) {
        const { data: sessionData } = await api.post("/tutor/lecturer-test/sessions", {
          offering_id: courseId,
          title: "Lecturer Test Session"
        });
        activeSessionId = sessionData.id as string;
        setSessionId(activeSessionId);
      }

      const { text: fullText, metadata } = await streamTutorChat(
        activeSessionId,
        userText,
        (partial) => {
          setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: partial, streaming: true } : m));
        },
        "lecturer"
      );

      setMessages(prev => prev.map(m => 
        m.id === aiMsgId ? { 
          ...m, 
          text: fullText || "I've processed your message.", 
          streaming: false,
          backendId: metadata?.message_id ? metadata.message_id : m.backendId,
          forkSuggestion: metadata?.fork_suggestion ? metadata.fork_suggestion : m.forkSuggestion
        } : m
      ));
    } catch (err: any) {
      setMessages(prev => prev.map(m => 
        m.id === aiMsgId ? { 
          ...m, 
          text: "I'm having trouble connecting to the server. Check console for details.", 
          streaming: false 
        } : m
      ));
      console.error(err);
    } finally {
      setIsTyping(false);
    }
  };

  const handleFork = async (messageBackendId: string) => {
    if (!sessionId) return;
    
    const msg = messages.find(m => m.backendId === messageBackendId);
    const topic = msg?.forkSuggestion?.topic || "the new topic";

    try {
      const { data } = await api.post(`/tutor/lecturer-test/sessions/${sessionId}/fork`, {
        message_id: messageBackendId
      });
      // Start a fresh session with the newly created fork
      setSessionId(data.id);
      
      const aiMsgId = `ai-${Date.now()}`;
      setMessages([
        { id: "sys-fork", role: "user", text: `Let's explore: ${topic}` },
        { id: aiMsgId, role: "ai", text: "", streaming: true }
      ]);
      
      try {
        const { text: fullText, metadata } = await streamTutorChat(
          data.id,
          `Please expand on the suggested topic: ${topic}`,
          (partial) => {
            setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: partial, streaming: true } : m));
          },
          "lecturer"
        );

        setMessages(prev => prev.map(m => 
          m.id === aiMsgId ? { 
            ...m, 
            text: fullText || "I've processed your request.", 
            streaming: false,
            backendId: metadata?.message_id ? metadata.message_id : m.backendId,
            forkSuggestion: metadata?.fork_suggestion ? metadata.fork_suggestion : m.forkSuggestion
          } : m
        ));
      } catch (err) {
        console.error(err);
        setMessages(prev => prev.map(m => 
          m.id === aiMsgId ? { 
            ...m, 
            text: "I'm having trouble connecting to the server.", 
            streaming: false 
          } : m
        ));
      }
      
    } catch (err) {
      console.error("Failed to fork test session", err);
      alert("Failed to start a new discussion. Please try again.");
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-[calc(100vh-12rem)]">
      
      {/* Left Panel: Materials Index Status */}
      <div className="flex flex-col bg-white dark:bg-black/40 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-2">
              <Sparkle weight="fill" className="text-lasu-blue" />
              Materials Indexing Status
            </h2>
            <p className="text-sm text-slate-500 mt-1">Verify which materials the AI Tutor can see.</p>
          </div>
          <button 
            onClick={fetchStatus}
            className="w-10 h-10 rounded-xl bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-lasu-blue flex items-center justify-center transition-colors dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <ArrowsClockwise size={20} className={loadingStatus ? "animate-spin" : ""} />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/50 dark:bg-slate-900/20">
          {loadingStatus && !aiStatus ? (
            <div className="flex items-center justify-center h-full text-slate-400">Loading...</div>
          ) : !aiStatus?.materials.length ? (
            <div className="flex flex-col items-center justify-center h-full text-center text-slate-500 p-8">
              <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 flex items-center justify-center mb-4 shadow-sm border border-slate-200 dark:border-slate-700">
                <Sparkle size={32} weight="duotone" className="text-lasu-blue opacity-50" />
              </div>
              <p className="font-medium">No materials uploaded yet</p>
              <p className="text-sm mt-1">Upload materials to the course to see their indexing status here.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Gemini File Store:</span>
                {aiStatus.store_provisioned ? (
                  <span className="flex items-center gap-1 text-green-600 bg-green-50 px-2 py-0.5 rounded-md text-xs font-medium dark:bg-green-500/10 dark:text-green-400">
                    <CheckCircle weight="fill" /> Provisioned
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md text-xs font-medium dark:bg-slate-800 dark:text-slate-400">
                    Not created yet
                  </span>
                )}
              </div>
              
              <div className="space-y-3">
                {aiStatus.materials.map(mat => (
                  <div key={mat.material_id} className="bg-white dark:bg-slate-900 rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
                    <div className="min-w-0 pr-4">
                      <h4 className="font-semibold text-lasu-navy dark:text-white truncate">{mat.title}</h4>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="text-xs text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded uppercase tracking-wider">{mat.type.replace('_', ' ')}</span>
                        {mat.status === 'indexed' && (
                          <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle weight="fill" /> Indexed
                          </span>
                        )}
                        {mat.status === 'pending' && (
                          <span className="flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <Hourglass weight="fill" className="animate-spin-slow" /> Pending
                          </span>
                        )}
                        {mat.status === 'failed' && (
                          <span className="flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                            <WarningCircle weight="fill" /> Failed
                          </span>
                        )}
                        {mat.status === 'not_eligible' && (
                          <span className="text-xs text-slate-400">Not eligible (visibility)</span>
                        )}
                      </div>
                    </div>
                    
                    {mat.eligible_for_indexing && (
                      <button
                        onClick={() => handleReindex(mat.material_id)}
                        disabled={reindexingId === mat.material_id}
                        className="shrink-0 px-3 py-1.5 text-sm font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-50 hover:text-lasu-blue dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
                      >
                        {reindexingId === mat.material_id ? "Triggering..." : "Re-index"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Panel: Lecturer Chat Test */}
      <div className="flex flex-col bg-white dark:bg-black/40 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-lasu-gradient flex items-center justify-center text-white shadow-md shadow-lasu-blue/20">
              <Robot size={22} weight="duotone" />
            </div>
            <div>
              <h3 className="font-bold text-lasu-navy dark:text-white leading-tight">Student Experience Test</h3>
              <p className="text-xs text-slate-500 font-medium">Test exactly what the AI Tutor will say.</p>
            </div>
          </div>
          {messages.length > 0 && (
            <button
              onClick={resetChat}
              className="text-slate-400 hover:text-lasu-blue bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2 rounded-xl transition-colors shadow-sm"
              title="Reset Chat"
            >
              <ClockCounterClockwise size={18} weight="bold" />
            </button>
          )}
        </div>

        {/* Chat Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-6">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500">
              <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-4 text-lasu-blue/50">
                <Robot size={32} weight="duotone" />
              </div>
              <p className="font-medium text-slate-700 dark:text-slate-300">Test Chat Session</p>
              <p className="text-sm max-w-xs mx-auto mt-2">
                Ask a question about your course materials to verify the AI's understanding.
              </p>
            </div>
          ) : (
            messages.map(msg => (
              <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className="flex flex-col gap-2 max-w-[85%]">
                  <div 
                    className={`rounded-3xl px-5 py-3.5 text-sm shadow-sm leading-relaxed ${
                      msg.role === "user" 
                        ? "bg-lasu-blue text-white rounded-tr-sm whitespace-pre-wrap" 
                        : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 rounded-tl-sm border border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {msg.role === "ai" ? (
                      <div className="prose prose-sm dark:prose-invert max-w-none prose-p:leading-relaxed prose-pre:bg-slate-800 prose-pre:text-slate-100 prose-a:text-lasu-blue">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.text}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      msg.text
                    )}
                    {msg.streaming && (
                      <span className="inline-block w-0.5 h-4 bg-lasu-blue ml-1 align-middle animate-pulse" />
                    )}
                  </div>
                  
                  {msg.forkSuggestion && msg.backendId && (
                    <div className="mt-2 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-slate-900 border border-blue-100 dark:border-slate-700 rounded-2xl p-4 shadow-sm">
                      <div className="flex items-start gap-3">
                        <div className="mt-1 w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                          <Sparkle weight="fill" size={16} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 mb-1">
                            Explore Topic: {msg.forkSuggestion.topic}
                          </h4>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mb-3 leading-relaxed">
                            {msg.forkSuggestion.reason}
                          </p>
                          <button
                            onClick={() => handleFork(msg.backendId!)}
                            className="text-xs font-semibold px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-lasu-blue dark:hover:border-lasu-blue text-lasu-blue rounded-xl shadow-sm transition-all"
                          >
                            Start Discussion
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          
          {isTyping && !messages.some(m => m.streaming) && (
            <div className="flex justify-start">
              <div className="bg-white dark:bg-slate-900 rounded-3xl rounded-tl-sm px-5 py-4 flex items-center gap-1.5 shadow-sm border border-slate-200 dark:border-slate-800">
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"></span>
              </div>
            </div>
          )}
        </div>

        {/* Input Area */}
        <div className="p-4 bg-white dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex items-center">
            <input
              type="text"
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleSend()}
              placeholder="Ask a test question..."
              className="w-full bg-slate-100 dark:bg-slate-800 border-none rounded-2xl pl-5 pr-14 py-4 text-sm focus:ring-2 focus:ring-lasu-blue outline-none"
              disabled={isTyping}
            />
            <button
              onClick={handleSend}
              disabled={!inputText.trim() || isTyping}
              className="absolute right-2 w-10 h-10 bg-lasu-blue text-white rounded-xl flex items-center justify-center hover:bg-lasu-navy disabled:opacity-50 disabled:hover:bg-lasu-blue transition-colors shadow-md shadow-lasu-blue/30"
            >
              <PaperPlaneRight size={18} weight="fill" />
            </button>
          </div>
        </div>
      </div>
      
    </div>
  );
}
