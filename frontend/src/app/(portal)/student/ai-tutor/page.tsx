"use client";

import React, { useState, useRef, useEffect, useCallback, Suspense } from "react";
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
  WarningCircle,
} from "@phosphor-icons/react/dist/ssr";
import { api } from "@/lib/api";
import { streamTutorChat } from "@/lib/tutor-sse";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Message = {
  id: string;
  role: "user" | "ai";
  text: string;
  streaming?: boolean; // true while SSE is still arriving
};

type ChatSession = {
  id: string;               // local UI id
  backendSessionId?: string; // real backend UUID, set after first session create
  title: string;
  context: { type: "general" | "course" | "material"; id?: string; name: string };
  messages: Message[];
  updatedAt: number;
};

const WELCOME_TEXT =
  "Hi there! I'm your AMS AI Tutor. I can help explain course concepts, assist with assignments, or answer questions about your grades. How can I help you today?";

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
  const searchParams = useSearchParams();
  const [inputText, setInputText] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [courses, setCourses] = useState<any[]>([]);
  const [isContextOpen, setIsContextOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const activeChat = chats.find((c) => c.id === activeChatId) ?? chats[0];
  const messages = activeChat?.messages ?? [];

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const contextDropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // -------------------------------------------------------------------------
  // Data fetching
  // -------------------------------------------------------------------------

  useEffect(() => {
    api
      .get("/student/courses")
      .then(({ data }) => setCourses(data.courses ?? data ?? []))
      .catch(() => {});
  }, []);

  // Pre-load context from URL query params (e.g., deep-link from materials page)
  useEffect(() => {
    const contextType = searchParams.get("context");
    const contextId = searchParams.get("id");
    const contextName = searchParams.get("name");
    if (contextType && contextName) {
      openNewChatWithContext(contextType as any, contextId ?? undefined, contextName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for custom event dispatched by other parts of the app
  useEffect(() => {
    const handleOpenTutor = (e: Event) => {
      const { type, id, name } = (e as CustomEvent).detail.context;
      openNewChatWithContext(type, id, name);
    };
    window.addEventListener("open-ai-tutor", handleOpenTutor);
    return () => window.removeEventListener("open-ai-tutor", handleOpenTutor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close context dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        contextDropdownRef.current &&
        !contextDropdownRef.current.contains(event.target as Node)
      ) {
        setIsContextOpen(false);
      }
    };
    if (isContextOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isContextOpen]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  const openNewChatWithContext = (
    type: ChatSession["context"]["type"],
    id: string | undefined,
    name: string
  ) => {
    const newChatId = Date.now().toString();
    const newChat: ChatSession = {
      id: newChatId,
      title: `Chat: ${name}`,
      context: { type, id, name },
      messages: [
        {
          id: `welcome-${newChatId}`,
          role: "ai",
          text: `Hi! I've loaded "${name}". What would you like to know?`,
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

  /** Generic message list mutator */
  const mutateChatMessages = useCallback(
    (chatId: string, updater: (msgs: Message[]) => Message[]) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          const newMessages = updater(chat.messages);
          let newTitle = chat.title;
          if (newTitle === "New Chat" && newMessages.length > 1) {
            const first = newMessages.find((m) => m.role === "user")?.text ?? "New Chat";
            newTitle = first.length > 30 ? first.slice(0, 30) + "…" : first;
          }
          return { ...chat, messages: newMessages, title: newTitle, updatedAt: Date.now() };
        })
      );
    },
    []
  );

  /** Patch a single message's text (used for streaming updates) */
  const patchMessageText = useCallback(
    (chatId: string, msgId: string, text: string, streaming: boolean) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          return {
            ...chat,
            messages: chat.messages.map((m) =>
              m.id === msgId ? { ...m, text, streaming } : m
            ),
          };
        })
      );
    },
    []
  );

  const setBackendSessionId = useCallback(
    (chatId: string, backendSessionId: string) => {
      setChats((prev) =>
        prev.map((c) => (c.id === chatId ? { ...c, backendSessionId } : c))
      );
    },
    []
  );

  // -------------------------------------------------------------------------
  // Send message
  // -------------------------------------------------------------------------

  const handleSend = async () => {
    if (!inputText.trim() || isTyping) return;

    // Require a course context
    if (activeChat.context.type === "general" || !activeChat.context.id) {
      setError(
        "Please select a course from the dropdown above. The AI Tutor is scoped to specific course materials."
      );
      return;
    }

    setError(null);

    const userMsg: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      text: inputText.trim(),
    };
    const aiMsgId = `ai-${Date.now() + 1}`;
    const currentChatId = activeChatId;
    const currentContext = activeChat.context;

    // Optimistically add the user message and a blank streaming AI bubble
    mutateChatMessages(currentChatId, (prev) => [
      ...prev,
      userMsg,
      { id: aiMsgId, role: "ai", text: "", streaming: true },
    ]);
    setInputText("");
    setIsTyping(true);

    try {
      // Step 1: Create a backend session if we don't have one yet
      let sessionId = activeChat.backendSessionId;
      if (!sessionId) {
        const { data: sessionData } = await api.post("/tutor/sessions", {
          offering_id: currentContext.id,
          title: `Chat: ${currentContext.name}`,
        });
        sessionId = sessionData.id as string;
        setBackendSessionId(currentChatId, sessionId);
      }

      // Step 2: Stream the response — update the AI bubble in-place as chunks arrive
      const fullText = await streamTutorChat(
        sessionId,
        userMsg.text,
        (partial) => {
          patchMessageText(currentChatId, aiMsgId, partial, true);
        }
      );

      // Mark streaming done
      patchMessageText(
        currentChatId,
        aiMsgId,
        fullText || "I've processed your message. Is there anything else you'd like to know?",
        false
      );
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      let errorMsg =
        "I'm having trouble connecting to the server right now — please try again in a moment.";
      if (status === 403) {
        errorMsg =
          "You don't appear to be enrolled in this course. Please contact your administrator.";
      } else if (status === 404) {
        errorMsg = "The tutor session could not be found. Please start a new chat.";
        setBackendSessionId(currentChatId, "");
      }
      patchMessageText(currentChatId, aiMsgId, errorMsg, false);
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
    setChats((prev) => [
      {
        id: newChatId,
        title: "New Chat",
        context: { type: "general", name: "General Knowledge" },
        messages: [{ id: "welcome-new", role: "ai", text: "Hi again! What would you like to explore next?" }],
        updatedAt: Date.now(),
      },
      ...prev,
    ]);
    setActiveChatId(newChatId);
    setIsHistoryOpen(false);
    setError(null);
    inputRef.current?.focus();
  };

  const switchContext = (context: ChatSession["context"]) => {
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === activeChatId ? { ...chat, context } : chat
      )
    );
    setIsContextOpen(false);
    setError(null);
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const isGeneralContext = activeChat.context.type === "general";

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
            {isHistoryOpen ? "Hide History" : "History"}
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
                  <h3 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                    Chat History
                  </h3>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {chats.map((chat) => (
                    <button
                      key={chat.id}
                      onClick={() => setActiveChatId(chat.id)}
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
                        <p className="text-xs text-slate-400 truncate mt-0.5">
                          {chat.context.name}
                        </p>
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
                    <span className="font-bold text-sm tracking-wide leading-tight">
                      AMS AI Tutor
                    </span>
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
                        My Courses
                      </div>
                      {courses.map((course) => (
                        <button
                          key={course.id}
                          onClick={() =>
                            switchContext({
                              type: "course",
                              id: course.id,
                              name: course.code,
                            })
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
                      {courses.length === 0 && (
                        <p className="px-4 py-3 text-sm text-slate-400 italic">
                          No enrolled courses found.
                        </p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 scroll-smooth">
            {/* Empty state */}
            {messages.length === 1 && messages[0].role === "ai" && (
              <div className="flex flex-col items-center justify-center py-12 text-center px-4">
                <div className="w-20 h-20 rounded-full bg-lasu-blue/10 text-lasu-blue flex items-center justify-center mb-5">
                  <Sparkle size={40} weight="duotone" />
                </div>
                <h3 className="text-xl font-bold text-slate-800 dark:text-slate-200 mb-2">
                  How can I help you today?
                </h3>
                <p className="text-sm text-slate-500 max-w-[320px]">
                  {isGeneralContext
                    ? "Select a course from the dropdown above to start chatting."
                    : <>I'm tuned to{" "}<span className="font-semibold text-lasu-blue">{activeChat.context.name}</span>. Ask me to explain a concept or help with a problem!</>}
                </p>
              </div>
            )}

            {/* Error banner */}
            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="flex items-start gap-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-4 py-3 text-sm text-amber-800 dark:text-amber-300"
                >
                  <WarningCircle size={18} weight="fill" className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Message bubbles */}
            {messages.map((msg) => {
              // Hide the lone welcome message (shown as empty state above)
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
                    className={`max-w-[75%] rounded-2xl px-5 py-3 text-sm shadow-sm whitespace-pre-wrap ${
                      msg.role === "user"
                        ? "bg-lasu-blue text-white rounded-tr-sm"
                        : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm border border-slate-200/50 dark:border-slate-700/50"
                    }`}
                  >
                    {msg.text}
                    {/* Blinking cursor while streaming */}
                    {msg.streaming && (
                      <span className="inline-block w-0.5 h-4 bg-lasu-blue ml-0.5 align-middle animate-pulse" />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Typing indicator (shown only before first chunk arrives) */}
            {isTyping && !messages.some((m) => m.streaming) && (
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
                placeholder={
                  isGeneralContext
                    ? "Select a course context above to start chatting…"
                    : `Ask AMS about ${activeChat.context.name}…`
                }
                disabled={isGeneralContext || isTyping}
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-full py-3.5 pl-5 pr-14 text-sm outline-none focus:ring-2 focus:ring-lasu-blue/20 focus:border-lasu-blue transition-all dark:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <button
                onClick={handleSend}
                disabled={!inputText.trim() || isTyping || isGeneralContext}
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
