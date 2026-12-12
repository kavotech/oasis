"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

type Msg = { role: "user" | "assistant"; content: string; error?: boolean };
type Info = { role: string; name: string; school: string | null; suggestions: string[]; enabled: boolean };

const STORE = "oasis-ai-chat";

/** OASIS AI chat - answers from the signed-in person's own school data
 * (POST /api/oasis-ai). Used as a full page and as the floating panel. */
export function OasisAiChat({ compact = false, onClose }: { compact?: boolean; onClose?: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/oasis-ai")
      .then((r) => r.json())
      .then((j) => !j.error && setInfo(j))
      .catch(() => {});
    try {
      const saved = sessionStorage.getItem(STORE);
      if (saved) setMsgs(JSON.parse(saved));
    } catch {}
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30)));
    } catch {}
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, busy]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next: Msg[] = [...msgs.filter((m) => !m.error), { role: "user", content: question }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/oasis-ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })) }),
      });
      const j = await res.json();
      setMsgs([...next, j.answer ? { role: "assistant", content: j.answer } : { role: "assistant", content: j.error ?? "Something went wrong.", error: true }]);
    } catch {
      setMsgs([...next, { role: "assistant", content: "Couldn't reach OASIS AI - check your connection.", error: true }]);
    }
    setBusy(false);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(text);
  }

  return (
    <div className={cn("flex min-h-0 flex-col", compact ? "h-full" : "h-[calc(100vh-180px)] min-h-[520px] rounded-2xl border border-slate-200 bg-white")}>
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-oasis-300 to-oasis-600 text-white">
          <Sparkles className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">OASIS AI</p>
          <p className="truncate text-xs text-slate-500">{info ? `Answers from ${info.role === "super_admin" ? "every school on OASIS" : info.role === "parent" ? "your children's records" : info.role === "student" ? "your own records" : info.role === "teacher" ? "your classes" : info.school ?? "your school"}` : "Your school's assistant"}</p>
        </div>
        {msgs.length > 0 && (
          <button type="button" onClick={() => setMsgs([])} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="New chat" title="New chat">
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {msgs.length === 0 && (
          <div className="py-6 text-center">
            <p className="font-serif text-xl text-slate-900">Ask about your school</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">Attendance, students, fees, staff, timetables and events - answered from live OASIS data.</p>
            {info && !info.enabled && (
              <p className="mx-auto mt-3 max-w-sm rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">OASIS AI isn&rsquo;t switched on yet. An OASIS developer needs to add the Claude API key in Vercel.</p>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {(info?.suggestions ?? []).map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-oasis-200 bg-oasis-50 px-3 py-1.5 text-xs font-medium text-oasis-700 hover:bg-oasis-100">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                m.role === "user" ? "bg-oasis-500 text-white" : m.error ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-800"
              )}
            >
              {m.content}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Looking it up…
          </div>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-slate-100 p-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(text);
            }
          }}
          rows={1}
          placeholder="Ask OASIS AI…"
          className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2.5 text-[15px] outline-none focus:border-oasis-400 focus:ring-2 focus:ring-oasis-100"
          aria-label="Your question"
        />
        <button type="submit" disabled={busy || !text.trim()} className="grid h-11 w-11 place-items-center rounded-xl bg-oasis-500 text-white transition hover:bg-oasis-600 disabled:opacity-50" aria-label="Send">
          <ArrowUp className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}

/** Floating "Ask OASIS AI" button + slide-up panel, on every dashboard page. */
export function OasisAiLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && (
        <div className="fixed inset-x-3 bottom-3 top-20 z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:top-auto sm:h-[600px] sm:w-[400px]">
          <OasisAiChat compact onClose={() => setOpen(false)} />
        </div>
      )}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full bg-oasis-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-oasis-500/30 transition hover:bg-oasis-600"
        >
          <Sparkles className="h-4 w-4" /> Ask OASIS AI
        </button>
      )}
    </>
  );
}
