"use client";
import React, { useState, useRef, useEffect, use } from "react";
import { api } from "@/lib/api";
import { SpatialCard } from "@/components/ui/spatial-card";
import { Robot, PaperPlaneRight, UserCircle } from "@phosphor-icons/react/dist/ssr";

export default function CourseAiTutorPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [messages, setMessages] = useState<{role: "user" | "ai", content: string}[]>([
    { role: "ai", content: "Hello! I am your AI Tutor for this course. You can ask me to explain concepts, clarify materials, or help you understand upcoming assignments. How can I assist you today?" }
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = input.trim();
    setMessages(prev => [...prev, { role: "user", content: userMessage }]);
    setInput("");
    setLoading(true);

    try {
      const historyPayload = messages.map(m => ({
        role: m.role === "ai" ? "assistant" : "user",
        content: m.content
      }));

      const { data } = await api.post(`/student/courses/${courseId}/ai-tutor`, { 
        message: userMessage,
        history: historyPayload
      });
      setMessages(prev => [...prev, { role: "ai", content: data.reply || "I'm sorry, I couldn't process that request." }]);
    } catch (error) {
      console.error(error);
      setMessages(prev => [...prev, { role: "ai", content: "Oops! I seem to have encountered a server error. Please try again later." }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-[85vh] mt-4">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
          <Robot weight="duotone" className="text-lasu-blue" />
          Course AI Tutor
        </h2>
        <span className="px-3 py-1 bg-emerald-500/10 text-emerald-600 text-xs font-semibold rounded-full flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Online
        </span>
      </div>

      <SpatialCard className="flex-1 p-0 overflow-hidden relative">
        <div className="flex flex-col h-full">
          <div className="absolute top-0 left-0 w-full h-32 bg-lasu-gradient opacity-5 rounded-t-2xl pointer-events-none"></div>
          
          {/* Chat History */}
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-6 scroll-smooth">
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex gap-4 max-w-[80%] ${msg.role === "user" ? "self-end flex-row-reverse" : "self-start"}`}>
              <div className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${msg.role === "user" ? "bg-lasu-blue text-white shadow-lg shadow-lasu-blue/20" : "bg-purple-100 text-purple-600 dark:bg-purple-500/20"}`}>
                {msg.role === "user" ? <UserCircle size={24} weight="duotone" /> : <Robot size={24} weight="duotone" />}
              </div>
              <div className={`p-4 rounded-2xl text-sm leading-relaxed ${msg.role === "user" ? "bg-lasu-blue text-white rounded-tr-sm shadow-md" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm border border-slate-200/50 dark:border-slate-700/50"}`}>
                {msg.content}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex gap-4 max-w-[80%] self-start">
              <div className="w-10 h-10 shrink-0 rounded-xl flex items-center justify-center bg-purple-100 text-purple-600 dark:bg-purple-500/20">
                <Robot size={24} weight="duotone" />
              </div>
              <div className="p-4 rounded-2xl text-sm leading-relaxed bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-tl-sm flex items-center gap-2">
                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: "0ms" }}></span>
                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: "150ms" }}></span>
                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: "300ms" }}></span>
              </div>
            </div>
          )}
        </div>

        {/* Chat Input */}
        <div className="p-4 bg-white/50 dark:bg-black/50 backdrop-blur-md border-t border-slate-100 dark:border-slate-800">
          <form onSubmit={handleSend} className="relative flex items-center">
            <input 
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question about the course materials..."
              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-full py-4 pl-6 pr-16 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-lasu-blue focus:ring-1 focus:ring-lasu-blue shadow-sm"
              disabled={loading}
            />
            <button 
              type="submit" 
              disabled={loading || !input.trim()}
              className="absolute right-2 w-10 h-10 bg-lasu-blue hover:bg-blue-700 disabled:opacity-50 disabled:hover:bg-lasu-blue text-white rounded-full flex items-center justify-center transition-colors shadow-md"
            >
              <PaperPlaneRight weight="fill" size={18} />
            </button>
          </form>
          <p className="text-center text-[10px] text-slate-400 mt-3 font-medium tracking-wide">
            AI TUTOR RESPONSES ARE GENERATED AND MAY INACCURATELY REFLECT COURSE MATERIAL
          </p>
          </div>
        </div>
      </SpatialCard>
    </div>
  );
}
