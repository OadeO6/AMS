"use client";

import React, { useState, useRef, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkle,
  PaperPlaneRight,
  Robot,
  Plus,
  ChatCircleDots,
  BookOpen,
  PencilSimple,
  Trash,
} from "@phosphor-icons/react/dist/ssr";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from "@/lib/api";
import { streamTutorChat } from "@/lib/tutor-sse";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Message = {
  id: string;
  backendId?: string; // real DB UUID for the message (from metadata)
  role: "user" | "ai";
  text: string;
  streaming?: boolean; // true while SSE is still arriving
  forkSuggestion?: { topic: string; reason: string }; // captured from metadata
};

type ChatSession = {
  id: string;               // local UI id
  backendSessionId?: string; // real backend UUID, set after first session create
  title: string;
  context: { type: "course"; id: string; name: string };
  messages: Message[];
  updatedAt: number;
};

const WELCOME_TEXT =
  "Hi there! I'm your AMS AI Tutor. I'm here to guide you through the course, explain complex concepts, and support your overall learning journey. How can I help you today?";

// ---------------------------------------------------------------------------
// Page entry
// ---------------------------------------------------------------------------

export default function AiTutorPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <AiTutorContent />
    </Suspense>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function AiTutorContent() {
  const [courses, setCourses] = useState<any[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchCourses();
  }, []);

  const fetchCourses = async () => {
    try {
      const { data } = await api.get("/student/courses");
      setCourses(data.courses || data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // 1. Landing View: Show enrolled courses
  if (!selectedCourse) {
    return (
      <div className="flex flex-col h-[calc(100vh-12rem)]">
        <div className="mb-8">
          <h1 className="text-3xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-lasu-gradient flex items-center justify-center text-white shadow-md shadow-lasu-blue/20">
              <Sparkle weight="fill" />
            </div>
            AI Tutor
          </h1>
          <p className="text-slate-500 mt-2 text-lg">Select a course to start a dedicated study session.</p>
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin" />
          </div>
        ) : courses.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-500 bg-white/40 dark:bg-black/40 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-900 flex items-center justify-center mb-4 shadow-sm border border-slate-200 dark:border-slate-800">
              <BookOpen size={32} weight="duotone" className="text-lasu-blue opacity-50" />
            </div>
            <p className="font-medium text-lg text-slate-700 dark:text-slate-300">No courses available</p>
            <p className="text-sm mt-2 max-w-md">You need to be enrolled in at least one course to use the AI Tutor. Head over to the Explore page to register for classes.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 auto-rows-max">
            {courses.map((course) => (
              <motion.div
                key={course.id}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setSelectedCourse(course)}
                className="bg-white dark:bg-black/40 backdrop-blur-xl p-6 rounded-3xl border border-slate-200/50 dark:border-slate-800/50 shadow-sm hover:shadow-xl hover:border-lasu-blue/30 dark:hover:border-lasu-blue/30 transition-all cursor-pointer group"
              >
                <div className="w-12 h-12 rounded-xl bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mb-4 group-hover:scale-110 group-hover:bg-lasu-blue group-hover:text-white transition-all">
                  <Robot size={24} weight="duotone" />
                </div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold rounded-md tracking-wider">
                    {course.code}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-lasu-navy dark:text-white leading-tight mb-2 line-clamp-2">
                  {course.title}
                </h3>
                <p className="text-sm text-slate-500 font-medium group-hover:text-lasu-blue transition-colors flex items-center gap-2 mt-4">
                  Open Tutor Workspace &rarr;
                </p>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 2. Chat Workspace for selected course
  return (
    <CourseTutorWorkspace 
      course={selectedCourse} 
      onBack={() => setSelectedCourse(null)} 
    />
  );
}

// ---------------------------------------------------------------------------
// Course Tutor Workspace (Sidebar + Chat)
// ---------------------------------------------------------------------------

function CourseTutorWorkspace({ course, onBack }: { course: any; onBack: () => void }) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  
  // We use a "New Chat" fake local session when the user clicks the plus button.
  // It only gets persisted (and a backend ID assigned) when they send the first message.
  const createLocalNewChat = useCallback(() => {
    const newSession: ChatSession = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      title: "New Chat",
      context: { type: "course", id: course.id, name: course.title },
      messages: [{ id: "welcome", role: "ai", text: WELCOME_TEXT }],
      updatedAt: Date.now()
    };
    setSessions(prev => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
  }, [course]);

  const [isLoadingSessions, setIsLoadingSessions] = useState(true);

  // On mount, fetch historical sessions for this course from the backend
  useEffect(() => {
    let isMounted = true;
    
    const fetchHistory = async () => {
      try {
        setIsLoadingSessions(true);
        const { data } = await api.get('/tutor/sessions', {
          params: { offering_id: course.id }
        });
        
        if (!isMounted) return;

        if (data && data.length > 0) {
          const fetchedSessions: ChatSession[] = data.map((s: any) => ({
            id: `fetched-${s.id}`,
            backendSessionId: s.id,
            title: s.title || "Chat Session",
            context: { type: "course", id: course.id, name: course.title },
            messages: [], // loaded lazily
            updatedAt: new Date(s.updated_at).getTime()
          }));
          
          setSessions(fetchedSessions);
          setActiveSessionId(fetchedSessions[0].id);
        } else {
          createLocalNewChat();
        }
      } catch (err) {
        console.error("Failed to load historical sessions:", err);
        if (isMounted) createLocalNewChat();
      } finally {
        if (isMounted) setIsLoadingSessions(false);
      }
    };
    
    fetchHistory();
    
    return () => { isMounted = false; };
  }, [course, createLocalNewChat]);

  // Lazily load messages when a fetched session becomes active
  useEffect(() => {
    if (!activeSessionId) return;
    const session = sessions.find(s => s.id === activeSessionId);
    
    if (session && session.backendSessionId && session.messages.length === 0) {
      let isMounted = true;
      api.get(`/tutor/sessions/${session.backendSessionId}/messages`)
        .then(res => {
          if (!isMounted) return;
          if (res.data && res.data.length > 0) {
            const msgs = res.data.map((m: any) => ({
              id: m.id,
              backendId: m.id,
              role: m.role === 'student' ? 'user' : 'ai',
              text: m.content,
              forkSuggestion: m.metadata_json?.fork_suggestion
            }));
            setSessions(prev => prev.map(s => s.id === session.id ? { ...s, messages: msgs } : s));
          } else {
            // fallback if empty
            setSessions(prev => prev.map(s => s.id === session.id ? { ...s, messages: [{ id: "welcome", role: "ai", text: WELCOME_TEXT }] } : s));
          }
        })
        .catch(err => {
          console.error("Failed to load messages:", err);
        });
        
      return () => { isMounted = false; };
    }
  }, [activeSessionId, sessions]);

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];

  const updateSessionMessages = useCallback((sessionId: string, updater: (msgs: Message[]) => Message[]) => {
    setSessions(prev => prev.map(s => {
      if (s.id !== sessionId) return s;
      const newMsgs = updater(s.messages);
      let newTitle = s.title;
      // Auto-name "New Chat" based on the first user message
      if (newTitle === "New Chat" && newMsgs.length > 1) {
        const firstUser = newMsgs.find(m => m.role === "user");
        if (firstUser) {
          newTitle = firstUser.text.length > 25 ? firstUser.text.slice(0, 25) + "…" : firstUser.text;
        }
      }
      return { ...s, messages: newMsgs, title: newTitle, updatedAt: Date.now() };
    }));
  }, []);

  const patchMessageText = useCallback((sessionId: string, msgId: string, text: string, streaming: boolean, metadata?: any) => {
    setSessions(prev => prev.map(s => {
      if (s.id !== sessionId) return s;
      return { 
        ...s, 
        messages: s.messages.map(m => m.id === msgId ? { 
          ...m, 
          text, 
          streaming,
          backendId: metadata?.message_id ? metadata.message_id : m.backendId,
          forkSuggestion: metadata?.fork_suggestion ? metadata.fork_suggestion : m.forkSuggestion
        } : m) 
      };
    }));
  }, []);

  const handleFork = async (sessionId: string, messageBackendId: string) => {
    const session = sessions.find(s => s.id === sessionId);
    if (!session || !session.backendSessionId) return;

    // Extract the topic from the original message's metadata
    const msg = session.messages.find(m => m.backendId === messageBackendId);
    const topic = msg?.forkSuggestion?.topic || "the new topic";

    try {
      const { data } = await api.post(`/tutor/sessions/${session.backendSessionId}/fork`, {
        message_id: messageBackendId
      });
      
      const newSessionId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const aiMsgId = `ai-${Date.now()}`;
      
      const newSession: ChatSession = {
        id: newSessionId,
        backendSessionId: data.id,
        title: data.title || "New Discussion",
        context: session.context,
        messages: [
          { id: "sys-fork", role: "user", text: `Let's explore: ${topic}` },
          { id: aiMsgId, role: "ai", text: "", streaming: true }
        ],
        updatedAt: Date.now()
      };
      
      setSessions(prev => [newSession, ...prev]);
      setActiveSessionId(newSession.id);

      // Automatically trigger the tutor to expand on the topic
      try {
        const { text: fullText, metadata } = await streamTutorChat(
          data.id,
          `Please expand on the suggested topic: ${topic}`,
          (partial) => patchMessageText(newSessionId, aiMsgId, partial, true)
        );
        patchMessageText(newSessionId, aiMsgId, fullText || "I've processed your request.", false, metadata);
      } catch (err) {
        console.error(err);
        patchMessageText(newSessionId, aiMsgId, "I'm having trouble connecting to the server.", false);
      }

    } catch (err) {
      console.error("Failed to fork session", err);
      alert("Failed to start a new discussion. Please try again.");
    }
  };

  const handleUpdateTitle = async (sessionId: string, newTitle: string) => {
    const session = sessions.find(s => s.id === sessionId);
    if (!session) return;
    
    setSessions(prev => prev.map(s => s.id === sessionId ? { ...s, title: newTitle } : s));
    
    if (session.backendSessionId) {
      try {
        await api.patch(`/tutor/sessions/${session.backendSessionId}`, { title: newTitle });
      } catch (err) {
        console.error("Failed to update title", err);
      }
    }
  };

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sidebarEditTitle, setSidebarEditTitle] = useState("");

  const startEditingSession = (e: React.MouseEvent, sessionId: string, currentTitle: string) => {
    e.stopPropagation();
    setEditingSessionId(sessionId);
    setSidebarEditTitle(currentTitle);
  };

  const saveEditingSession = async () => {
    if (editingSessionId && sidebarEditTitle.trim()) {
      await handleUpdateTitle(editingSessionId, sidebarEditTitle.trim());
    }
    setEditingSessionId(null);
  };

  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);

  const handleDeleteSession = async () => {
    if (!sessionToDelete) return;
    const sessionId = sessionToDelete;
    const session = sessions.find(s => s.id === sessionId);
    
    // Optimistically remove
    setSessions(prev => prev.filter(s => s.id !== sessionId));
    setSessionToDelete(null);
    
    if (activeSessionId === sessionId) {
      const remaining = sessions.filter(s => s.id !== sessionId);
      if (remaining.length > 0) {
        setActiveSessionId(remaining[0].id);
      } else {
        createLocalNewChat();
      }
    }

    if (session && session.backendSessionId) {
      try {
        await api.delete(`/tutor/sessions/${session.backendSessionId}`);
      } catch (err) {
        console.error("Failed to delete session", err);
      }
    }
  };

  return (
    <div className="flex h-[calc(100vh-12rem)] gap-6">
      
      {/* Sidebar: Session List */}
      <div className="w-72 hidden lg:flex flex-col bg-white dark:bg-black/40 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden shrink-0">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col gap-5">
          <button 
            onClick={onBack}
            className="text-sm font-medium text-slate-500 hover:text-lasu-navy dark:hover:text-white flex items-center gap-1.5 transition-colors w-fit"
          >
            &larr; Back to courses
          </button>
          
          <div>
            <div className="text-xs font-bold tracking-widest uppercase text-lasu-blue mb-1 flex items-center gap-1.5">
              <Sparkle weight="fill" /> AI Tutor
            </div>
            <h2 className="font-bold text-lasu-navy dark:text-white truncate" title={course.title}>
              {course.code}
            </h2>
          </div>
          
          <button
            onClick={createLocalNewChat}
            className="w-full flex items-center justify-center gap-2 bg-lasu-navy hover:bg-lasu-blue text-white px-4 py-3 rounded-xl transition-colors font-medium shadow-sm"
          >
            <Plus weight="bold" /> New Chat
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {sessions.map(sess => (
            <div
              key={sess.id}
              onClick={() => setActiveSessionId(sess.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-3 rounded-xl text-left cursor-pointer transition-all group ${
                activeSessionId === sess.id
                  ? "bg-lasu-blue/10 text-lasu-blue"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <ChatCircleDots size={20} weight={activeSessionId === sess.id ? "fill" : "regular"} className="shrink-0" />
                {editingSessionId === sess.id ? (
                  <input
                    autoFocus
                    value={sidebarEditTitle}
                    onChange={e => setSidebarEditTitle(e.target.value)}
                    onBlur={saveEditingSession}
                    onKeyDown={e => {
                      if (e.key === 'Enter') saveEditingSession();
                      if (e.key === 'Escape') setEditingSessionId(null);
                    }}
                    onClick={e => e.stopPropagation()}
                    className="w-full bg-transparent border-b border-lasu-blue outline-none text-sm font-medium"
                  />
                ) : (
                  <div className="truncate text-sm font-medium">
                    {sess.title}
                  </div>
                )}
              </div>
              {!editingSessionId && (
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all shrink-0">
                  <button
                    onClick={(e) => startEditingSession(e, sess.id, sess.title)}
                    className="p-1.5 text-slate-400 hover:text-lasu-blue hover:bg-lasu-blue/10 rounded-md transition-all"
                    title="Edit title"
                  >
                    <PencilSimple size={16} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setSessionToDelete(sess.id); }}
                    className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-all shrink-0"
                    title="Delete session"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col bg-white dark:bg-black/40 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden min-w-0">
        {activeSession && (
          <ChatWindow 
            session={activeSession}
            courseId={course.id}
            onUpdateMessages={(updater) => updateSessionMessages(activeSession.id, updater)}
            onPatchMessage={(msgId, text, stream, metadata) => patchMessageText(activeSession.id, msgId, text, stream, metadata)}
            onSessionIdCreated={(backendId) => {
              setSessions(prev => prev.map(s => s.id === activeSession.id ? { ...s, backendSessionId: backendId } : s));
            }}
            onFork={(messageBackendId) => handleFork(activeSession.id, messageBackendId)}
            onUpdateTitle={(title) => handleUpdateTitle(activeSession.id, title)}
            onBack={onBack}
            courseTitle={course.title}
          />
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <Dialog open={!!sessionToDelete} onOpenChange={(open) => !open && setSessionToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Discussion</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this discussion? This action cannot be undone and will permanently remove the chat history.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <button
              onClick={() => setSessionToDelete(null)}
              className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleDeleteSession}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
            >
              Delete Discussion
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Individual Chat Window
// ---------------------------------------------------------------------------

function ChatWindow({ 
  session, 
  courseId,
  onUpdateMessages,
  onPatchMessage,
  onSessionIdCreated,
  onFork,
  onUpdateTitle,
  onBack,
  courseTitle
}: { 
  session: ChatSession; 
  courseId: string;
  onUpdateMessages: (updater: (msgs: Message[]) => Message[]) => void;
  onPatchMessage: (msgId: string, text: string, stream: boolean, metadata?: any) => void;
  onSessionIdCreated: (backendId: string) => void;
  onFork: (messageBackendId: string) => void;
  onUpdateTitle: (title: string) => void;
  onBack: () => void;
  courseTitle: string;
}) {
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [session.messages, isTyping]);
  
  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, []);

  const handleSend = async () => {
    if (!inputText.trim() || isTyping) return;

    const userText = inputText.trim();
    setInputText("");
    setIsTyping(true);

    const userMsg: Message = { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, role: "user", text: userText };
    const aiMsgId = `ai-${Date.now() + 1}-${Math.random().toString(36).slice(2, 9)}`;

    // Optimistically add the user message + blank streaming bubble
    onUpdateMessages(prev => [...prev, userMsg, { id: aiMsgId, role: "ai", text: "", streaming: true }]);

    try {
      let activeBackendId = session.backendSessionId;
      
      // Persist the session to the backend if it hasn't been yet
      if (!activeBackendId) {
        const { data: sessionData } = await api.post("/tutor/sessions", {
          offering_id: courseId,
          title: session.title === "New Chat" ? userText.slice(0, 30) : session.title,
        });
        activeBackendId = sessionData.id as string;
        onSessionIdCreated(activeBackendId);
      }

      // Stream the response
      const { text: fullText, metadata } = await streamTutorChat(
        activeBackendId,
        userText,
        (partial) => onPatchMessage(aiMsgId, partial, true)
      );

      onPatchMessage(aiMsgId, fullText || "I've processed your message.", false, metadata);
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      let errorMsg = "I'm having trouble connecting to the server. Please try again in a moment.";
      if (status === 403) {
        errorMsg = "You don't appear to be enrolled in this course or lack permissions to use the tutor.";
      }
      onPatchMessage(aiMsgId, errorMsg, false);
      console.error(err);
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <>
      {/* Header */}
      <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/50">
        <div className="flex items-center gap-3 w-full">
          {/* Mobile Back Button */}
          <button 
            onClick={onBack}
            className="lg:hidden p-2 -ml-2 text-slate-500 hover:text-lasu-navy dark:hover:text-white rounded-xl transition-colors shrink-0"
          >
            &larr;
          </button>
          
          <div className="w-10 h-10 rounded-xl bg-lasu-blue/10 flex items-center justify-center text-lasu-blue shrink-0">
            <Robot size={22} weight="duotone" />
          </div>
          <div className="min-w-0 flex-1 group flex flex-col justify-center">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-lasu-navy dark:text-white truncate">{session.title}</h3>
            </div>
            <p className="text-xs text-slate-500 truncate mt-0.5">{courseTitle}</p>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6">
        {session.messages.map(msg => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            {msg.role === "ai" && (
              <div className="w-8 h-8 rounded-full bg-lasu-gradient flex items-center justify-center text-white shadow-sm shrink-0 mt-1 mr-3">
                <Robot size={18} weight="duotone" />
              </div>
            )}
            <div className="flex flex-col gap-2 max-w-[85%] md:max-w-[75%]">
              <div 
                className={`rounded-3xl px-5 py-3.5 text-sm md:text-base shadow-sm leading-relaxed ${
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
              
              {/* Fork Suggestion Card */}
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
                        onClick={() => onFork(msg.backendId!)}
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
        ))}

        {isTyping && !session.messages.some(m => m.streaming) && (
          <div className="flex justify-start">
            <div className="w-8 h-8 rounded-full bg-lasu-gradient flex items-center justify-center text-white shadow-sm shrink-0 mt-1 mr-3">
              <Robot size={18} weight="duotone" />
            </div>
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
        <div className="max-w-4xl mx-auto relative flex items-center">
          <input
            type="text"
            value={inputText}
            onChange={e => setInputText(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSend()}
            placeholder="Ask your tutor a question..."
            className="w-full bg-slate-100 dark:bg-slate-800 border-none rounded-2xl pl-5 pr-14 py-4 text-base focus:ring-2 focus:ring-lasu-blue outline-none shadow-inner"
            disabled={isTyping}
          />
          <button
            onClick={handleSend}
            disabled={!inputText.trim() || isTyping}
            className="absolute right-2 w-10 h-10 bg-lasu-blue text-white rounded-xl flex items-center justify-center hover:bg-lasu-navy disabled:opacity-50 disabled:hover:bg-lasu-blue transition-colors shadow-md shadow-lasu-blue/30"
          >
            <PaperPlaneRight size={20} weight="fill" />
          </button>
        </div>
        <div className="text-center mt-2 text-xs text-slate-400 font-medium">
          AI Tutor may make mistakes. Verify important course information.
        </div>
      </div>
    </>
  );
}
