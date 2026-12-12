import { supabase } from "./supabase";

// OASIS AI runs on the website's server (it holds the Claude key); the app
// calls it with the signed-in person's access token, so answers only ever
// cover what that account may see.
export const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL || "https://oasis-five-orcin.vercel.app").replace(/\/$/, "");

export type AiMessage = { role: "user" | "assistant"; content: string };

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function oasisAiInfo(): Promise<{ suggestions: string[]; enabled: boolean } | null> {
  const t = await token();
  if (!t) return null;
  try {
    const res = await fetch(`${SITE_URL}/api/oasis-ai`, { headers: { Authorization: `Bearer ${t}` } });
    const j = await res.json();
    return j.error ? null : { suggestions: j.suggestions ?? [], enabled: !!j.enabled };
  } catch {
    return null;
  }
}

export async function askOasisAi(messages: AiMessage[]): Promise<{ answer?: string; error?: string }> {
  const t = await token();
  if (!t) return { error: "Please sign in again." };
  try {
    const res = await fetch(`${SITE_URL}/api/oasis-ai`, {
      method: "POST",
      headers: { Authorization: `Bearer ${t}`, "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    });
    const j = await res.json();
    return j.answer ? { answer: j.answer } : { error: j.error ?? "Something went wrong." };
  } catch {
    return { error: "Couldn't reach OASIS AI - check your connection." };
  }
}
