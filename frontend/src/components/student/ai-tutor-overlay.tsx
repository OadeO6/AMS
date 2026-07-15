"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkle, X, PaperPlaneRight, Robot, Minus, CaretDown, Plus, ChatCircleDots, ClockCounterClockwise, Trash, PencilSimple } from "@phosphor-icons/react/dist/ssr";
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

type Message = {
  id: string;
  backendId?: string;
  role: "user" | "ai";
  text: string;
  streaming?: boolean;
  forkSuggestion?: { topic: string; reason: string };
};

type ChatSession = {
  id: string;
  backendSessionId?: string;
  title: string;
  context: { type: "general" | "course" | "material"; id?: string; name: string };
  messages: Message[];
  updatedAt: number;
};

export function AiTutorOverlay() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [mounted, setMounted] = useState(false);

  // New advanced states
  const [courses, setCourses] = useState<any[]>([]);
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  // Initialize with an empty setup
  const [chats, setChats] = useState<ChatSession[]>([
    {
      id: "default-1",
      title: "New Chat",
      context: { type: "course", id: "", name: "Select a Course" },
      messages: [
        {
          id: "welcome-1",
          role: "ai",
          text: "Hi there! I'm your AMS AI Tutor, here to guide your learning journey. Please select a course from the dropdown above to begin."
        }
      ],
      updatedAt: Date.now()
    }
  ]);
  const [activeChatId, setActiveChatId] = useState<string>("default-1");

  const activeChat = chats.find(c => c.id === activeChatId) || chats[0];
  const messages = activeChat?.messages || [];

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const contextDropdownRef = useRef<HTMLDivElement>(null);

  // Mount logic to prevent hydration mismatch with portals
  useEffect(() => {
    setMounted(true);
  }, []);

  // Listen for custom event from other parts of the app
  useEffect(() => {
    const handleOpenTutor = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { type, id, name } = customEvent.detail.context;
      
      setIsOpen(true);
      setIsMinimized(false);
      
      const newChatId = Date.now().toString();
      const newChat: ChatSession = {
        id: newChatId,
        title: `Chat: ${name}`,
        context: { type, id, name },
        messages: [
          {
            id: `welcome-${newChatId}`,
            role: "ai",
            text: `Hi! I've loaded "${name}". What would you like to know about this document?`
          }
        ],
        updatedAt: Date.now()
      };
      
      setChats(prev => {
        // Only keep default chat if it has messages, otherwise replace it
        const filtered = prev.filter(c => !(c.id === "default-1" && c.messages.length === 1));
        return [newChat, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveChatId(newChatId);
    };

    window.addEventListener("open-ai-tutor", handleOpenTutor);
    return () => window.removeEventListener("open-ai-tutor", handleOpenTutor);
  }, []);

  // Fetch courses on mount
  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const { data } = await api.get("/student/courses");
        const loadedCourses = data.courses || data || [];
        setCourses(loadedCourses);
        
        // Auto-select first course if we don't have a context ID yet
        if (loadedCourses.length > 0) {
          setChats(prev => {
            if (prev.length === 1 && prev[0].id === "default-1" && !prev[0].context.id) {
              return [{
                ...prev[0],
                context: { type: "course", id: loadedCourses[0].id, name: loadedCourses[0].code },
                messages: [{
                  id: "welcome-1",
                  role: "ai",
                  text: `Hi there! I'm tuned to ${loadedCourses[0].code}. I'm here to guide you through the course and explain concepts. How can I help you today?`
                }]
              }];
            }
            return prev;
          });
        }
      } catch (e) {
        console.error("Failed to fetch courses for AI context", e);
      }
    };
    fetchCourses();
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (contextDropdownRef.current && !contextDropdownRef.current.contains(event.target as Node)) {
        setIsContextOpen(false);
      }
    };
    if (isContextOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isContextOpen]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    if (isOpen && !isMinimized && !isHistoryOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen, isMinimized, isTyping, isHistoryOpen]);

  const updateChatMessages = useCallback((chatId: string, updater: (msgs: Message[]) => Message[]) => {
    setChats(prev => prev.map(chat => {
      if (chat.id !== chatId) return chat;
      const newMessages = updater(chat.messages);
      let newTitle = chat.title;
      if (newTitle === "New Chat" && newMessages.length > 1) {
        const firstUserMsg = newMessages.find(m => m.role === "user")?.text ?? "New Chat";
        newTitle = firstUserMsg.length > 25 ? firstUserMsg.slice(0, 25) + "…" : firstUserMsg;
      }
      return { ...chat, messages: newMessages, title: newTitle, updatedAt: Date.now() };
    }));
  }, []);

  const patchMessageText = useCallback((chatId: string, msgId: string, text: string, streaming: boolean, metadata?: any) => {
    setChats(prev => prev.map(chat => {
      if (chat.id !== chatId) return chat;
      return { 
        ...chat, 
        messages: chat.messages.map(m => m.id === msgId ? { 
          ...m, 
          text, 
          streaming,
          backendId: metadata?.message_id ? metadata.message_id : m.backendId,
          forkSuggestion: metadata?.fork_suggestion ? metadata.fork_suggestion : m.forkSuggestion
        } : m) 
      };
    }));
  }, []);

  const handleSend = async () => {
    if (!inputText.trim() || isTyping) return;

    // Require a course context
    if (!activeChat.context.id) {
      const hint: Message = {
        id: Date.now().toString(),
        role: "ai",
        text: "Please select a course context from the dropdown above before chatting."
      };
      updateChatMessages(activeChatId, prev => [...prev, hint]);
      return;
    }

    const userMsg: Message = { id: `user-${Date.now()}`, role: "user", text: inputText.trim() };
    const aiMsgId = `ai-${Date.now() + 1}`;
    const currentChatId = activeChatId;

    // Optimistically add user message + blank streaming bubble
    updateChatMessages(currentChatId, prev => [
      ...prev,
      userMsg,
      { id: aiMsgId, role: "ai", text: "", streaming: true },
    ]);
    setInputText("");
    setIsTyping(true);

    try {
      // Step 1: Ensure we have a backend session
      let sessionId = activeChat.backendSessionId;
      if (!sessionId) {
        const { data: sessionData } = await api.post("/tutor/sessions", {
          offering_id: activeChat.context.id,
          title: `Chat: ${activeChat.context.name}`,
        });
        sessionId = sessionData.id as string;
        setChats(prev => prev.map(c =>
          c.id === currentChatId ? { ...c, backendSessionId: sessionId } : c
        ));
      }

      // Step 2: Stream via SSE, updating the bubble in-place
      const { text: fullText, metadata } = await streamTutorChat(
        sessionId,
        userMsg.text,
        (partial) => patchMessageText(currentChatId, aiMsgId, partial, true)
      );

      patchMessageText(
        currentChatId,
        aiMsgId,
        fullText || "I've processed your message. Is there anything else you'd like to know?",
        false,
        metadata
      );
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      let errorMsg = "I'm having trouble connecting to the server right now — please try again in a moment.";
      if (status === 403) errorMsg = "You don't appear to be enrolled in this course. Please contact your administrator.";
      patchMessageText(currentChatId, aiMsgId, errorMsg, false);
    } finally {
      setIsTyping(false);
    }
  };

  const handleFork = async (messageBackendId: string) => {
    const session = chats.find(c => c.id === activeChatId);
    if (!session || !session.backendSessionId) return;

    const msg = session.messages.find(m => m.backendId === messageBackendId);
    const topic = msg?.forkSuggestion?.topic || "the new topic";

    try {
      const { data } = await api.post(`/tutor/sessions/${session.backendSessionId}/fork`, {
        message_id: messageBackendId
      });
      
      const newChatId = `local-${Date.now()}`;
      const aiMsgId = `ai-${Date.now()}`;
      
      const newChat: ChatSession = {
        id: newChatId,
        backendSessionId: data.id,
        title: data.title || "New Discussion",
        context: session.context,
        messages: [
          { id: "sys-fork", role: "user", text: `Let's explore: ${topic}` },
          { id: aiMsgId, role: "ai", text: "", streaming: true }
        ],
        updatedAt: Date.now()
      };
      
      setChats(prev => [newChat, ...prev].sort((a, b) => b.updatedAt - a.updatedAt));
      setActiveChatId(newChatId);

      try {
        const { text: fullText, metadata } = await streamTutorChat(
          data.id,
          `Please expand on the suggested topic: ${topic}`,
          (partial) => patchMessageText(newChatId, aiMsgId, partial, true)
        );
        patchMessageText(newChatId, aiMsgId, fullText || "I've processed your request.", false, metadata);
      } catch (err) {
        console.error(err);
        patchMessageText(newChatId, aiMsgId, "I'm having trouble connecting to the server.", false);
      }
    } catch (err) {
      console.error("Failed to fork session", err);
      alert("Failed to start a new discussion. Please try again.");
    }
  };

  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);

  const handleDeleteSession = async () => {
    if (!sessionToDelete) return;
    const sessionId = sessionToDelete;
    const session = chats.find(c => c.id === sessionId);
    
    setChats(prev => prev.filter(c => c.id !== sessionId));
    setSessionToDelete(null);
    
    if (activeChatId === sessionId) {
      const remaining = chats.filter(c => c.id !== sessionId);
      if (remaining.length > 0) {
        setActiveChatId(remaining[0].id);
      } else {
        startNewChat();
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

  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [sidebarEditTitle, setSidebarEditTitle] = useState("");

  const startEditingChat = (e: React.MouseEvent, chatId: string, currentTitle: string) => {
    e.stopPropagation();
    setEditingChatId(chatId);
    setSidebarEditTitle(currentTitle);
  };

  const saveEditingChat = async () => {
    if (editingChatId && sidebarEditTitle.trim()) {
      const session = chats.find(c => c.id === editingChatId);
      if (session) {
        setChats(prev => prev.map(c => c.id === editingChatId ? { ...c, title: sidebarEditTitle.trim() } : c));
        if (session.backendSessionId) {
          try {
            await api.patch(`/tutor/sessions/${session.backendSessionId}`, { title: sidebarEditTitle.trim() });
          } catch (err) {
            console.error("Failed to update title", err);
          }
        }
      }
    }
    setEditingChatId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSend();
    }
  };

  const startNewChat = () => {
    const newChatId = Date.now().toString();
    const newChat: ChatSession = {
      id: newChatId,
      title: "New Chat",
      context: courses.length > 0 
        ? { type: "course", id: courses[0].id, name: courses[0].code }
        : { type: "course", id: "", name: "Select a Course" },
      messages: [
        {
          id: "welcome-new",
          role: "ai",
          text: courses.length > 0 
            ? `Hi again! I'm tuned to ${courses[0].code}. What would you like to explore next?`
            : "Please select a course from the dropdown above to begin."
        }
      ],
      updatedAt: Date.now()
    };
    setChats(prev => [newChat, ...prev].sort((a, b) => b.updatedAt - a.updatedAt));
    setActiveChatId(newChatId);
    setIsHistoryOpen(false);
  };

  const switchContext = (context: ChatSession["context"]) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === activeChatId) {
        return { ...chat, context };
      }
      return chat;
    }));
    setIsContextOpen(false);
  };

  if (!mounted) return null;

  return createPortal(
    <>
      {/* Floating Action Button */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
            }}
            className="fixed bottom-6 right-6 w-14 h-14 bg-lasu-gradient rounded-full shadow-[0_8px_30px_rgb(15,156,211,0.4)] flex items-center justify-center text-white z-50 group hover:shadow-[0_8px_40px_rgb(15,156,211,0.6)] transition-shadow"
          >
            <Sparkle size={28} weight="fill" className="group-hover:animate-pulse" />
            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 border-2 border-white dark:border-slate-900 rounded-full"></span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat Window */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9, originY: 1, originX: 1 }}
            animate={{ 
              opacity: 1, 
              y: isMinimized ? 0 : 0, 
              scale: 1,
              height: isMinimized ? 65 : 550
            }}
            exit={{ opacity: 0, y: 50, scale: 0.9 }}
            transition={{ type: "spring", stiffness: 300, damping: 25 }}
            className="fixed bottom-6 right-6 w-[380px] max-w-[calc(100vw-3rem)] bg-white/90 dark:bg-zinc-950/90 backdrop-blur-2xl border border-slate-200/50 dark:border-slate-800/50 shadow-2xl rounded-3xl overflow-hidden z-[100] flex flex-col"
          >
            {/* Header */}
            <div 
              className="h-[65px] min-h-[65px] bg-lasu-gradient px-4 flex items-center justify-between cursor-pointer relative z-20 shadow-md"
              onClick={() => setIsMinimized(!isMinimized)}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-white shrink-0">
                  <Robot size={22} weight="fill" />
                </div>
                {!isMinimized && (
                  <div className="relative" ref={contextDropdownRef} onClick={(e) => e.stopPropagation()}>
                    <button 
                      onClick={() => setIsContextOpen(!isContextOpen)}
                      className="flex items-center gap-1.5 text-white hover:bg-white/10 px-2 py-1 -ml-2 rounded-lg transition-colors"
                    >
                      <div className="flex flex-col items-start">
                        <span className="font-bold text-sm tracking-wide leading-tight text-white">AMS AI Tutor</span>
                        <span className="text-white/80 text-[10px] font-semibold truncate max-w-[200px] leading-tight flex items-center gap-1">
                          {activeChat.context.id ? activeChat.context.name : "Select Course"}
                        </span>
                      </div>
                      <CaretDown size={12} weight="bold" className={`text-white transition-transform ${isContextOpen ? 'rotate-180' : ''}`} />
                    </button>
                    
                    <AnimatePresence>
                      {isContextOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden py-1 z-50"
                        >
                          <div className="px-3 py-2 text-xs font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-slate-800">My Courses</div>
                          
                          {courses.map(course => (
                            <button
                              key={course.id}
                              onClick={() => switchContext({ type: "course", id: course.id, name: course.code })}
                              className={`w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 ${
                                activeChat.context.id === course.id 
                                  ? "bg-lasu-blue/5 text-lasu-blue font-semibold" 
                                  : "text-slate-700 dark:text-slate-300"
                              }`}
                            >
                              <span className="truncate">{course.code}</span>
                            </button>
                          ))}
                          {courses.length === 0 && (
                            <p className="px-4 py-3 text-sm text-slate-400 italic">No enrolled courses found.</p>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
                {isMinimized && <h3 className="text-white font-bold text-sm tracking-wide">AMS Tutor</h3>}
              </div>
              <div className="flex items-center gap-1">
                {!isMinimized && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); setIsHistoryOpen(!isHistoryOpen); }}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${isHistoryOpen ? 'bg-white/20 text-white' : 'text-white/80 hover:bg-white/20 hover:text-white'}`}
                  >
                    <ClockCounterClockwise size={18} weight="bold" />
                  </button>
                )}
                <button 
                  onClick={(e) => { e.stopPropagation(); setIsMinimized(!isMinimized); setIsHistoryOpen(false); setIsContextOpen(false); }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                >
                  <Minus size={16} weight="bold" />
                </button>
                <button 
                  onClick={(e) => { e.stopPropagation(); setIsOpen(false); setIsHistoryOpen(false); setIsContextOpen(false); }}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            </div>

            {/* Chat Area & History Panel Container (hidden when minimized) */}
            {!isMinimized && (
              <div className="flex-1 relative overflow-hidden bg-transparent">
                
                {/* Active Chat Interface */}
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="absolute inset-0 flex flex-col"
                >
                  {/* Messages */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-4 scroll-smooth">
                    {messages.length === 1 && messages[0].role === "ai" && (
                       <div className="flex flex-col items-center justify-center py-8 text-center px-4">
                          <div className="w-16 h-16 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mb-4">
                            <Sparkle size={32} weight="duotone" />
                          </div>
                          <h4 className="text-lg font-bold text-slate-800 dark:text-slate-200 mb-2">How can I help you today?</h4>
                          <p className="text-sm text-slate-500 max-w-[250px]">
                            {activeChat.context.name ? <>I'm tuned to <span className="font-semibold text-lasu-blue">{activeChat.context.name}</span>. Ask me to explain a concept or help with a problem!</> : "Please select a course to begin."}
                          </p>
                       </div>
                    )}
                    
                    {messages.map((msg) => {
                      if (messages.length === 1 && msg.role === "ai") return null;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                        >
                          <div className="flex flex-col gap-2 max-w-[85%]">
                            <div
                              className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                                msg.role === "user"
                                  ? "bg-lasu-blue text-white rounded-tr-sm whitespace-pre-wrap"
                                  : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm border border-slate-200/50 dark:border-slate-700/50"
                              }`}
                            >
                              {msg.role === "ai" ? (
                                <div className="prose prose-sm dark:prose-invert max-w-none prose-p:leading-relaxed prose-pre:bg-slate-900 prose-pre:text-slate-100 prose-a:text-lasu-blue">
                                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                    {msg.text}
                                  </ReactMarkdown>
                                </div>
                              ) : (
                                msg.text
                              )}
                              {msg.streaming && (
                                <span className="inline-block w-0.5 h-3.5 bg-lasu-blue ml-0.5 align-middle animate-pulse" />
                              )}
                            </div>
                            
                            {msg.forkSuggestion && msg.backendId && (
                              <div className="mt-1.5 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-slate-900 border border-blue-100 dark:border-slate-700 rounded-2xl p-3.5 shadow-sm">
                                <div className="flex items-start gap-2.5">
                                  <div className="mt-0.5 w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                                    <Sparkle weight="fill" size={14} />
                                  </div>
                                  <div>
                                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                                      Explore Topic: {msg.forkSuggestion.topic}
                                    </h4>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mb-2.5 leading-relaxed">
                                      {msg.forkSuggestion.reason}
                                    </p>
                                    <button
                                      onClick={() => handleFork(msg.backendId!)}
                                      className="text-[11px] font-semibold px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-lasu-blue dark:hover:border-lasu-blue text-lasu-blue rounded-xl shadow-sm transition-all"
                                    >
                                      Start Discussion
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    
                    {isTyping && !messages.some(m => m.streaming) && (
                      <div className="flex justify-start">
                        <div className="bg-white dark:bg-slate-800 rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5 shadow-sm border border-slate-200/50 dark:border-slate-700/50">
                          <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                          <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                          <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce"></span>
                        </div>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Input Area */}
                  <div className="p-3 border-t border-slate-100 dark:border-slate-800/50 bg-white dark:bg-zinc-950">
                    <div className="relative flex items-center">
                    <input
                      type="text"
                      value={inputText}
                      onChange={e => setInputText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={!activeChat.context.id ? "Select a course to chat..." : "Ask AMS a question..."}
                      className="w-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/50 rounded-full py-3.5 pl-5 pr-14 text-sm outline-none focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue transition-all disabled:opacity-50"
                      disabled={isTyping || !activeChat.context.id}
                    />
                    <button
                      onClick={handleSend}
                      disabled={!inputText.trim() || isTyping || !activeChat.context.id}
                      className="absolute right-2 w-10 h-10 flex items-center justify-center bg-lasu-gradient hover:opacity-90 disabled:opacity-50 text-white rounded-full transition-opacity disabled:cursor-not-allowed shadow-md shadow-lasu-blue/20"
                    >
                        <PaperPlaneRight size={16} weight="fill" />
                      </button>
                    </div>
                  </div>
                </motion.div>

                {/* History Slide-out Panel */}
                <AnimatePresence>
                  {isHistoryOpen && (
                    <motion.div
                      initial={{ x: "-100%" }}
                      animate={{ x: 0 }}
                      exit={{ x: "-100%" }}
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                      className="absolute inset-0 bg-white dark:bg-zinc-950 z-10 flex flex-col border-r border-slate-200 dark:border-slate-800"
                    >
                      <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-4">
                         <div className="flex items-center justify-between">
                            <h3 className="font-bold text-slate-800 dark:text-slate-200">Chat History</h3>
                         </div>
                         <button 
                           onClick={startNewChat}
                           className="w-full py-2.5 px-4 bg-lasu-blue/10 hover:bg-lasu-blue/20 text-lasu-blue font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
                         >
                           <Plus size={16} weight="bold" /> New Chat
                         </button>
                      </div>
                      <div className="flex-1 overflow-y-auto p-2 space-y-1">
                        {chats.map(chat => (
                          <div
                            key={chat.id}
                            onClick={() => { setActiveChatId(chat.id); setIsHistoryOpen(false); }}
                            className={`w-full text-left p-3 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors group ${activeChatId === chat.id ? "bg-slate-100 dark:bg-slate-800/80" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="mt-1 shrink-0 text-slate-400">
                                <ChatCircleDots size={20} weight={activeChatId === chat.id ? "fill" : "regular"} className={activeChatId === chat.id ? "text-lasu-blue" : ""} />
                              </div>
                              <div className="flex-1 overflow-hidden">
                                {editingChatId === chat.id ? (
                                  <input
                                    autoFocus
                                    value={sidebarEditTitle}
                                    onChange={e => setSidebarEditTitle(e.target.value)}
                                    onBlur={saveEditingChat}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') saveEditingChat();
                                      if (e.key === 'Escape') setEditingChatId(null);
                                    }}
                                    onClick={e => e.stopPropagation()}
                                    className="w-full bg-transparent border-b border-lasu-blue outline-none text-sm font-semibold text-slate-800 dark:text-slate-200"
                                  />
                                ) : (
                                  <p className={`text-sm font-semibold truncate ${activeChatId === chat.id ? "text-lasu-blue dark:text-lasu-blue" : "text-slate-700 dark:text-slate-300"}`}>{chat.title}</p>
                                )}
                                 <p className="text-xs text-slate-500 truncate mt-0.5">{chat.context.name}</p>
                              </div>
                            </div>
                            {!editingChatId && (
                              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-all shrink-0">
                                <button
                                  onClick={(e) => startEditingChat(e, chat.id, chat.title)}
                                  className="p-1.5 text-slate-400 hover:text-lasu-blue hover:bg-lasu-blue/10 rounded-md transition-all"
                                  title="Edit title"
                                >
                                  <PencilSimple size={16} />
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); setSessionToDelete(chat.id); }}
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
                    </motion.div>
                  )}
                </AnimatePresence>

              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal rendered inside the portal */}
      <Dialog open={!!sessionToDelete} onOpenChange={(open) => !open && setSessionToDelete(null)}>
        <DialogContent className="z-[9999]">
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
    </>,
    document.body
  );
}
