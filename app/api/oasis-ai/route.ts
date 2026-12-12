import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiError, caller, callerFromToken, runOasisAi, SUGGESTIONS, type ChatMessage } from "@/lib/oasis-ai/server";

export const maxDuration = 60;

// The mobile app calls this with its Supabase access token (Bearer); the
// website uses its session cookie.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors });

async function who(request: NextRequest) {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return bearer ? callerFromToken(bearer) : caller(await createClient());
}

export function OPTIONS() {
  return new NextResponse(null, { headers: cors });
}

/** Suggested questions for the signed-in person's role. */
export async function GET(request: NextRequest) {
  try {
    const c = await who(request);
    return reply({ role: c.role, name: c.name, school: c.schoolName, suggestions: SUGGESTIONS[c.role] ?? [], enabled: !!process.env.ANTHROPIC_API_KEY });
  } catch (e) {
    return reply({ error: (e as Error).message }, e instanceof AiError ? e.status : 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const c = await who(request);
    const body = (await request.json()) as { messages?: ChatMessage[] };
    const messages = (body.messages ?? [])
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
    if (!messages.length || messages[messages.length - 1].role !== "user") return reply({ error: "Ask a question first." }, 400);
    const answer = await runOasisAi(c, messages);
    return reply({ answer });
  } catch (e) {
    console.error("OASIS AI", e);
    return reply({ error: (e as Error).message || "Something went wrong." }, e instanceof AiError ? e.status : 500);
  }
}
