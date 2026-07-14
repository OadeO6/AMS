"use client";

import React, { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkle,
  PaperPlaneRight,
  Robot,
  Plus,
  CaretDown,
  ChatCircleDots,
  ClockCounterClockwise,
  BookOpen,
} from "@phosphor-icons/react/dist/ssr";
import { api } from "@/lib/api";

type Message = {
  id: string;
  role: "user" | "ai";
  text: string;
};

type ChatSession = {
  id: string;
  title: string;
  context: { type: "general" | "course" | "material"; id?: string; name: string };
  messages: Message[];
  updatedAt: number;
};

const WELCOME_TEXT =
  "Hi there! I'm your AMS AI Tutor. I can help explain course concepts, assist with assignments, or answer questions about your grades. How can I help you today?";

export default function AiTutorPage() {
  return (
    <Suspense fallback={
      <div className="flex-1 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-lasu-blue border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <AiTutorContent />
    </Suspense>
  );
}

function AiTutorContent() {
  const searchParams = useSearchParams();
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [courses, setCourses] = useState<any[]>([]);
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const [chats, setChats] = useState<ChatSession[]>([
    {
      id: "default-1",
      title: "New Chat",
      context: { type: "general", name: "General Knowledge" },
      messages: [{ id: "welcome-1", role: "ai", text: WELCOME_TEXT }],
      updatedAt: Date.now(),
    },
  ]);
  const [activeChatId, setActiveChatId] = useState<string>("default-1");

  const activeChat = chats.find((c) => c.id === activeChatId) || chats[0];
  const messages = activeChat?.messages || [];

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const contextDropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Fetch courses for context switching
  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const { data } = await api.get("/student/courses");
        setCourses(data.courses || data || []);
      } catch (e) {
        console.error("Failed to fetch courses for AI context", e);
      }
    };
    fetchCourses();
  }, []);

  // Pre-load context from URL query params (e.g., from materials page)
  useEffect(() => {
    const contextType = searchParams.get("context");
    const contextId = searchParams.get("id");
    const contextName = searchParams.get("name");
    if (contextType && contextName) {
      const newChatId = Date.now().toString();
      const newChat: ChatSession = {
        id: newChatId,
        title: `Chat: ${contextName}`,
        context: { type: contextType as any, id: contextId || undefined, name: contextName },
        messages: [
          {
            id: `welcome-${newChatId}`,
            role: "ai",
            text: `Hi! I've loaded "${contextName}". What would you like to know about this material?`,
          },
        ],
        updatedAt: Date.now(),
      };
      setChats((prev) => {
        const filtered = prev.filter(
          (c) => !(c.id === "default-1" && c.messages.length === 1)
        );
        return [newChat, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveChatId(newChatId);
    }
  // Only run on mount
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for open-ai-tutor events from materials page
  useEffect(() => {
    const handleOpenTutor = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { type, id, name } = customEvent.detail.context;
      const newChatId = Date.now().toString();
      const newChat: ChatSession = {
        id: newChatId,
        title: `Chat: ${name}`,
        context: { type, id, name },
        messages: [
          {
            id: `welcome-${newChatId}`,
            role: "ai",
            text: `Hi! I've loaded "${name}". What would you like to know about this document?`,
          },
        ],
        updatedAt: Date.now(),
      };
      setChats((prev) => {
        const filtered = prev.filter(
          (c) => !(c.id === "default-1" && c.messages.length === 1)
        );
        return [newChat, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveChatId(newChatId);
    };
    window.addEventListener("open-ai-tutor", handleOpenTutor);
    return () => window.removeEventListener("open-ai-tutor", handleOpenTutor);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        contextDropdownRef.current &&
        !contextDropdownRef.current.contains(event.target as Node)
      ) {
        setIsContextOpen(false);
      }
    };
    if (isContextOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isContextOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  const updateChatMessages = (
    chatId: string,
    updater: (msgs: Message[]) => Message[]
  ) => {
    setChats((prev) =>
      prev.map((chat) => {
        if (chat.id !== chatId) return chat;
        const newMessages = updater(chat.messages);
        let newTitle = chat.title;
        if (newTitle === "New Chat" && newMessages.length > 1) {
          const firstUserMsg =
            newMessages.find((m) => m.role === "user")?.text || "New Chat";
          newTitle =
            firstUserMsg.length > 30
              ? firstUserMsg.substring(0, 30) + "..."
              : firstUserMsg;
        }
        return { ...chat, messages: newMessages, title: newTitle, updatedAt: Date.now() };
      })
    );
  };

  const handleSend = async () => {
    if (!inputText.trim() || isTyping) return;
    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      text: inputText.trim(),
    };
    const currentChatId = activeChatId;
    const currentContext = activeChat.context;
    updateChatMessages(currentChatId, (prev) => [...prev, userMessage]);
    setInputText("");
    setIsTyping(true);

    try {
      const payload: any = { message: userMessage.text };
      if (currentContext.type === "course" && currentContext.id) {
        payload.course_offering_id = currentContext.id;
      } else if (currentContext.type === "material" && currentContext.id) {
        payload.material_id = currentContext.id;
      }
      const { data } = await api.post("/student/ai-tutor/chat", payload);
      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        role: "ai",
        text: data.response || data.message || "I'm unable to respond right now. Please try again.",
      };
      updateChatMessages(currentChatId, (prev) => [...prev, aiResponse]);
    } catch (err) {
      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        role: "ai",
        text: `I'm currently tuned to "${currentContext.name}". I'm having trouble connecting to the server right now — please try again in a moment.`,
      };
      updateChatMessages(currentChatId, (prev) => [...prev, aiResponse]);
    } finally {
      setIsTyping(false);
    }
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
      context: { type: "general", name: "General Knowledge" },
      messages: [{ id: "welcome-new", role: "ai", text: "Hi again! What would you like to explore next?" }],
      updatedAt: Date.now(),
    };
    setChats((prev) => [newChat, ...prev].sort((a, b) => b.updatedAt - a.updatedAt));
    setActiveChatId(newChatId);
    setIsHistoryOpen(false);
    inputRef.current?.focus();
  };

  const switchContext = (context: ChatSession["context"]) => {
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === activeChatId ? { ...chat, context } : chat
      )
    );
    setIsContextOpen(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] max-h-[900px] gap-0">
      {/* Page Header */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <div>
          <h1 className="text-2xl font-display font-bold text-lasu-navy dark:text-white flex items-center gap-2">
            <Sparkle weight="fill" className="text-lasu-blue" size={24} />
            AI Tutor
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Powered by course materials &amp; AI — ask anything about your curriculum.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsHistoryOpen(!isHistoryOpen)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-colors ${
              isHistoryOpen
                ? "bg-lasu-blue/10 text-lasu-blue border-lasu-blue/20"
                : "bg-white/60 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 border-slate-200/50 dark:border-slate-800/50 hover:border-lasu-blue/30"
            }`}
          >
            <ClockCounterClockwise size={16} weight="bold" />
            {!isHistoryOpen ? "History" : "Hide History"}
          </button>
          <button
            onClick={startNewChat}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-lasu-gradient text-white shadow-md shadow-lasu-blue/20 hover:shadow-lasu-blue/30 transition-shadow"
          >
            <Plus size={16} weight="bold" />
            New Chat
          </button>
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="flex flex-1 gap-4 min-h-0">
        {/* History Panel */}
        <AnimatePresence>
          {isHistoryOpen && (
            <motion.div
              initial={{ opacity: 0, width: 0 }}
              animate={{ opacity: 1, width: 280 }}
              exit={{ opacity: 0, width: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="shrink-0 overflow-hidden"
            >
              <div className="w-[280px] h-full bg-white/60 dark:bg-black/60 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/50 rounded-2xl flex flex-col">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800/50">
                  <h3 className="font-bold text-slate-700 dark:text-slate-200 text-sm">Chat History</h3>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {chats.map((chat) => (
                    <button
                      key={chat.id}
                      onClick={() => { setActiveChatId(chat.id); }}
                      className={`w-full text-left p-3 rounded-xl flex items-start gap-3 transition-colors ${
                        activeChatId === chat.id
                          ? "bg-lasu-blue/10 text-lasu-blue"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      <ChatCircleDots
                        size={18}
                        weight={activeChatId === chat.id ? "fill" : "regular"}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-semibold truncate">{chat.title}</p>
                        <p className="text-xs text-slate-400 truncate mt-0.5">{chat.context.name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Chat Window */}
        <div className="flex-1 min-w-0 bg-white/60 dark:bg-black/60 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/50 rounded-2xl flex flex-col overflow-hidden">
          {/* Chat Header */}
          <div className="h-[60px] bg-lasu-gradient px-5 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center text-white">
                <Robot size={20} weight="fill" />
              </div>
              <div className="relative" ref={contextDropdownRef}>
                <button
                  onClick={() => setIsContextOpen(!isContextOpen)}
                  className="flex items-center gap-1.5 text-white hover:bg-white/10 px-2 py-1 -ml-2 rounded-lg transition-colors"
                >
                  <div className="flex flex-col items-start">
                    <span className="font-bold text-sm tracking-wide leading-tight">AMS AI Tutor</span>
                    <span className="text-white/80 text-[10px] font-semibold truncate max-w-[200px] leading-tight flex items-center gap-1">
                      <BookOpen size={10} weight="fill" /> {activeChat.context.name}
                    </span>
                  </div>
                  <CaretDown
                    size={12}
                    weight="bold"
                    className={`transition-transform ${isContextOpen ? "rotate-180" : ""}`}
                  />
                </button>

                {/* Context Dropdown */}
                <AnimatePresence>
                  {isContextOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 5 }}
                      className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden py-1 z-50"
                    >
                      <div className="px-3 py-2 text-xs font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-900/50">
                        Context
                      </div>
                      <button
                        onClick={() => switchContext({ type: "general", name: "General Knowledge" })}
                        className={`w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 ${
                          activeChat.context.type === "general"
                            ? "bg-lasu-blue/5 text-lasu-blue font-semibold"
                            : "text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        General Knowledge
                      </button>
                      {courses.length > 0 && (
                        <div className="px-3 py-2 mt-1 text-xs font-bold text-slate-500 uppercase tracking-wider bg-slate-50 dark:bg-zinc-900/50">
                          My Courses
                        </div>
                      )}
                      {courses.map((course) => (
                        <button
                          key={course.id}
                          onClick={() =>
                            switchContext({ type: "course", id: course.id, name: course.code })
                          }
                          className={`w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 ${
                            activeChat.context.id === course.id
                              ? "bg-lasu-blue/5 text-lasu-blue font-semibold"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          <span className="truncate">
                            {course.code} – {course.title}
                          </span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 scroll-smooth">
            {messages.length === 1 && messages[0].role === "ai" && (
              <div className="flex flex-col items-center justify-center py-12 text-center px-4">
                <div className="w-20 h-20 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mb-5">
                  <Sparkle size={40} weight="duotone" />
                </div>
                <h3 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">
                  How can I help you today?
                </h3>
                <p className="text-sm text-slate-500 max-w-[320px]">
                  I'm tuned to{" "}
                  <span className="font-semibold text-lasu-blue">{activeChat.context.name}</span>.
                  Ask me to explain a concept or help with a problem!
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
                  {msg.role === "ai" && (
                    <div className="w-8 h-8 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mr-2 mt-1 shrink-0">
                      <Robot size={16} weight="fill" />
                    </div>
                  )}
                  <div
                    className={`max-w-[75%] rounded-2xl px-5 py-3 text-sm shadow-sm ${
                      msg.role === "user"
                        ? "bg-lasu-blue text-white rounded-tr-sm"
                        : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm border border-slate-200/50 dark:border-slate-700/50"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })}

            {isTyping && (
              <div className="flex justify-start">
                <div className="w-8 h-8 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mr-2 mt-1 shrink-0">
                  <Robot size={16} weight="fill" />
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5 shadow-sm border border-slate-200/50 dark:border-slate-700/50">
                  <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="p-4 border-t border-slate-100 dark:border-slate-800/50 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-sm shrink-0">
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={`Ask AMS about ${activeChat.context.name}...`}
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-full py-3.5 pl-5 pr-14 text-sm outline-none focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue transition-all dark:text-white"
              />
              <button
                onClick={handleSend}
                disabled={!inputText.trim() || isTyping}
                className="absolute right-2 w-10 h-10 flex items-center justify-center bg-lasu-gradient hover:opacity-90 disabled:opacity-40 text-white rounded-full transition-all disabled:cursor-not-allowed shadow-md shadow-lasu-blue/20"
              >
                <PaperPlaneRight size={18} weight="fill" />
              </button>
            </div>
            <p className="text-center text-xs text-slate-400 mt-2">
              AI responses are based on your course materials. Always verify with your lecturer.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
