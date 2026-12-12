import "server-only";
import { createClient as createSupabase, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

// OASIS AI: Claude answers questions about the signed-in person's own school
// data. Every query runs AS that person (their JWT), so row-level security
// applies, and each role is narrowed further here: parents see only their
// children, students only themselves, teachers only their classes. Read-only.

type DB = SupabaseClient<Database>;
export type Role = "super_admin" | "school_admin" | "teacher" | "bursar" | "librarian" | "parent" | "student";
export type ChatMessage = { role: "user" | "assistant"; content: string };

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kampala" }).format(new Date());
const daysAgo = (n: number) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

export class AiError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export async function callerFromToken(token: string) {
  const db = createSupabase<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return caller(db, token);
}

export async function caller(db: DB, token?: string) {
  const { data } = token ? await db.auth.getUser(token) : await db.auth.getUser();
  if (!data.user) throw new AiError("Please sign in again.", 401);
  const { data: profile } = await db.from("profiles").select("id, role, school_id, full_name").eq("id", data.user.id).maybeSingle();
  if (!profile) throw new AiError("Your account has no profile yet.", 403);
  let schoolName: string | null = null;
  if (profile.school_id) {
    const { data: s } = await db.from("schools").select("name").eq("id", profile.school_id).maybeSingle();
    schoolName = s?.name ?? null;
  }
  return { db, userId: data.user.id, role: profile.role as Role, schoolId: profile.school_id, name: profile.full_name ?? "", schoolName };
}
type Caller = Awaited<ReturnType<typeof caller>>;

/** Students this person may see; null = everyone RLS allows (school staff). */
async function visibleStudentIds(c: Caller): Promise<string[] | null> {
  if (c.role === "school_admin" || c.role === "bursar" || c.role === "librarian" || c.role === "super_admin") return null;
  if (c.role === "student") {
    const { data } = await c.db.from("students").select("id").eq("student_profile_id", c.userId);
    return (data ?? []).map((s) => s.id);
  }
  if (c.role === "parent") {
    const ids = new Set<string>();
    const { data: direct } = await c.db.from("students").select("id").eq("guardian_profile_id", c.userId);
    for (const s of direct ?? []) ids.add(s.id);
    const { data: g } = await c.db.from("guardians").select("id").eq("profile_id", c.userId);
    if (g?.length) {
      const { data: links } = await c.db.from("student_guardians").select("student_id").in("guardian_id", g.map((x) => x.id));
      for (const l of links ?? []) ids.add(l.student_id);
    }
    return [...ids];
  }
  // teacher: students in the classes they teach or tutor
  const { data: classIds } = await c.db.rpc("my_class_ids");
  const list = (classIds as string[] | null) ?? [];
  if (!list.length) return [];
  const { data } = await c.db.from("students").select("id").in("class_id", list);
  return (data ?? []).map((s) => s.id);
}

async function classNames(c: Caller) {
  const { data } = await c.db.from("classes").select("id, name");
  return new Map((data ?? []).map((k) => [k.id, k.name]));
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// ---- tools ------------------------------------------------------------------

type Tool = { name: string; description: string; input_schema: Record<string, unknown>; roles: Role[]; run: (c: Caller, input: Record<string, unknown>) => Promise<unknown> };
const SCHOOL: Role[] = ["school_admin", "teacher", "bursar", "librarian", "parent", "student"];
const STAFF: Role[] = ["school_admin", "teacher", "bursar", "librarian"];

const TOOLS: Tool[] = [
  {
    name: "school_overview",
    description: "Headline numbers for the person's school (or, for a teacher, their classes): students, staff, classes, today's attendance and unpaid fees.",
    input_schema: { type: "object", properties: {} },
    roles: ["school_admin", "teacher", "bursar", "librarian"],
    run: async (c) => {
      const ids = await visibleStudentIds(c);
      let sq = c.db.from("students").select("id", { count: "exact", head: true }).eq("status", "active");
      if (ids) sq = sq.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const [{ count: students }, { count: staff }, { count: classes }] = await Promise.all([
        sq,
        c.db.from("staff").select("id", { count: "exact", head: true }).eq("status", "active"),
        c.db.from("classes").select("id", { count: "exact", head: true }),
      ]);
      let aq = c.db.from("attendance_records").select("status, student_id").eq("date", today());
      if (ids) aq = aq.in("student_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const { data: att } = await aq;
      const byStatus: Record<string, number> = {};
      for (const a of att ?? []) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
      let fees = null;
      if (c.role !== "teacher") {
        const { data: inv } = await c.db.from("fee_invoices").select("amount, status").neq("status", "paid");
        fees = { unpaid_invoices: inv?.length ?? 0, unpaid_total_ugx: (inv ?? []).reduce((a, i) => a + Number(i.amount ?? 0), 0) };
      }
      return { date: today(), active_students: students ?? 0, staff: staff ?? 0, classes: classes ?? 0, attendance_today: { marked: att?.length ?? 0, ...byStatus }, fees };
    },
  },
  {
    name: "find_students",
    description: "Search students by name or admission number and/or class name. Returns up to 30.",
    input_schema: { type: "object", properties: { query: { type: "string" }, class_name: { type: "string" } } },
    roles: SCHOOL,
    run: async (c, input) => {
      const ids = await visibleStudentIds(c);
      const names = await classNames(c);
      let q = c.db.from("students").select("id, full_name, admission_number, class_id, form_class, gender, status").order("full_name").limit(30);
      if (ids) q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const text = String(input.query ?? "").trim();
      if (text) q = q.or(`full_name.ilike.%${text.replace(/[%,()]/g, "")}%,admission_number.ilike.%${text.replace(/[%,()]/g, "")}%`);
      const cls = String(input.class_name ?? "").trim().toLowerCase();
      if (cls) {
        const match = [...names].filter(([, n]) => n.toLowerCase() === cls || n.toLowerCase().startsWith(cls)).map(([id]) => id);
        q = q.in("class_id", match.length ? match : ["00000000-0000-0000-0000-000000000000"]);
      }
      const { data } = await q;
      return (data ?? []).map((s) => ({ id: s.id, name: s.full_name, admission_number: s.admission_number, class: names.get(s.class_id ?? "") ?? s.form_class, gender: s.gender, status: s.status }));
    },
  },
  {
    name: "student_details",
    description: "Everything about one student the person may see: class, parents/guardians, attendance (last 30 days), fees, recent marks and behaviour. Use find_students first to get the id.",
    input_schema: { type: "object", properties: { student_id: { type: "string" } }, required: ["student_id"] },
    roles: SCHOOL,
    run: async (c, input) => {
      const id = String(input.student_id ?? "");
      const ids = await visibleStudentIds(c);
      if (ids && !ids.includes(id)) return { error: "You can't see that student." };
      const { data: s } = await c.db.from("students").select("*").eq("id", id).maybeSingle();
      if (!s) return { error: "Student not found." };
      const names = await classNames(c);
      const [att, inv, marks, beh, links] = await Promise.all([
        c.db.from("attendance_records").select("date, status").eq("student_id", id).gte("date", daysAgo(30)),
        c.role === "teacher" ? Promise.resolve({ data: null }) : c.db.from("fee_invoices").select("description, amount, status, due_date").eq("student_id", id),
        c.db.from("assessments").select("subject, score, max_score, term").eq("student_id", id).order("created_at", { ascending: false }).limit(15),
        c.db.from("behaviour_incidents").select("type, description, points, created_at").eq("student_id", id).order("created_at", { ascending: false }).limit(10),
        c.db.from("student_guardians").select("guardian_id").eq("student_id", id),
      ]);
      const gids = (links.data ?? []).map((l) => l.guardian_id);
      const { data: guardians } = gids.length ? await c.db.from("guardians").select("full_name, relationship, phone, email").in("id", gids) : { data: [] };
      const counts: Record<string, number> = {};
      for (const a of att.data ?? []) counts[a.status] = (counts[a.status] ?? 0) + 1;
      const total = (att.data ?? []).length;
      return {
        name: s.full_name,
        admission_number: s.admission_number,
        class: names.get(s.class_id ?? "") ?? s.form_class,
        gender: s.gender,
        date_of_birth: s.date_of_birth,
        status: s.status,
        guardians: guardians?.length ? guardians : s.guardian_name ? [{ full_name: s.guardian_name, phone: s.guardian_phone, email: s.guardian_email }] : [],
        attendance_last_30_days: { days_marked: total, ...counts, present_rate_percent: pct((counts.present ?? 0) + (counts.late ?? 0), total) },
        fees: inv.data ?? "not visible to teachers",
        recent_marks: marks.data ?? [],
        recent_behaviour: beh.data ?? [],
        medical: c.role === "school_admin" || c.role === "parent" ? { allergies: s.allergies, conditions: s.medical_conditions } : undefined,
      };
    },
  },
  {
    name: "attendance_report",
    description: "Attendance between two dates (default today), optionally for one class: totals by status, rate, and who was absent or late.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, class_name: { type: "string" } } },
    roles: SCHOOL,
    run: async (c, input) => {
      const from = String(input.from || today()), to = String(input.to || from);
      let ids = await visibleStudentIds(c);
      const names = await classNames(c);
      const cls = String(input.class_name ?? "").trim().toLowerCase();
      if (cls) {
        const classIds = [...names].filter(([, n]) => n.toLowerCase() === cls || n.toLowerCase().startsWith(cls)).map(([id]) => id);
        const { data } = await c.db.from("students").select("id").in("class_id", classIds.length ? classIds : ["00000000-0000-0000-0000-000000000000"]);
        const inClass = (data ?? []).map((s) => s.id);
        ids = ids ? ids.filter((i) => inClass.includes(i)) : inClass;
      }
      let q = c.db.from("attendance_records").select("date, status, student_id").gte("date", from).lte("date", to).limit(5000);
      if (ids) q = q.in("student_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const { data } = await q;
      const by: Record<string, number> = {};
      const flagged = new Map<string, string[]>();
      for (const r of data ?? []) {
        by[r.status] = (by[r.status] ?? 0) + 1;
        if (r.status === "absent" || r.status === "late") flagged.set(r.student_id, [...(flagged.get(r.student_id) ?? []), `${r.date} ${r.status}`]);
      }
      const fids = [...flagged.keys()].slice(0, 60);
      const { data: st } = fids.length ? await c.db.from("students").select("id, full_name, class_id").in("id", fids) : { data: [] };
      const total = (data ?? []).length;
      return {
        from,
        to,
        records: total,
        ...by,
        present_rate_percent: pct((by.present ?? 0) + (by.late ?? 0), total),
        absent_or_late: (st ?? []).map((s) => ({ name: s.full_name, class: names.get(s.class_id ?? ""), days: flagged.get(s.id) })),
      };
    },
  },
  {
    name: "fees_report",
    description: "School fees: total billed, paid and outstanding, optionally for one class, with the students owing the most.",
    input_schema: { type: "object", properties: { class_name: { type: "string" } } },
    roles: ["school_admin", "bursar", "parent", "student"],
    run: async (c, input) => {
      let ids = await visibleStudentIds(c);
      const names = await classNames(c);
      const cls = String(input.class_name ?? "").trim().toLowerCase();
      if (cls) {
        const classIds = [...names].filter(([, n]) => n.toLowerCase() === cls || n.toLowerCase().startsWith(cls)).map(([id]) => id);
        const { data } = await c.db.from("students").select("id").in("class_id", classIds.length ? classIds : ["00000000-0000-0000-0000-000000000000"]);
        const inClass = (data ?? []).map((s) => s.id);
        ids = ids ? ids.filter((i) => inClass.includes(i)) : inClass;
      }
      let q = c.db.from("fee_invoices").select("student_id, amount, status, description, due_date").limit(5000);
      if (ids) q = q.in("student_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const { data } = await q;
      let billed = 0, paid = 0;
      const owing = new Map<string, number>();
      for (const i of data ?? []) {
        const a = Number(i.amount ?? 0);
        billed += a;
        if (i.status === "paid") paid += a;
        else owing.set(i.student_id, (owing.get(i.student_id) ?? 0) + a);
      }
      const top = [...owing].sort((a, b) => b[1] - a[1]).slice(0, 15);
      const { data: st } = top.length ? await c.db.from("students").select("id, full_name, class_id").in("id", top.map(([id]) => id)) : { data: [] };
      const nm = new Map((st ?? []).map((s) => [s.id, s]));
      return {
        currency: "UGX",
        invoices: data?.length ?? 0,
        billed,
        paid,
        outstanding: billed - paid,
        owing_most: top.map(([id, amt]) => ({ name: nm.get(id)?.full_name, class: names.get(nm.get(id)?.class_id ?? ""), outstanding: amt })),
        note: "Invoices not marked paid count as outstanding in full.",
      };
    },
  },
  {
    name: "list_staff",
    description: "Staff list with job titles, departments and whether they can log in.",
    input_schema: { type: "object", properties: { query: { type: "string" } } },
    roles: ["school_admin", "bursar", "librarian", "teacher"],
    run: async (c, input) => {
      let q = c.db.from("staff").select("full_name, job_title, department, access_role, profile_id, status, email, phone").order("full_name").limit(80);
      const text = String(input.query ?? "").replace(/[%,()]/g, "").trim();
      if (text) q = q.ilike("full_name", `%${text}%`);
      const { data } = await q;
      return (data ?? []).map((s) => ({ name: s.full_name, job_title: s.job_title, department: s.department, status: s.status, login: s.profile_id ? `yes (${s.access_role ?? "staff"})` : s.access_role ? "invited, not signed up" : "no", contact: c.role === "school_admin" ? [s.email, s.phone].filter(Boolean).join(" · ") : undefined }));
    },
  },
  {
    name: "timetable",
    description: "Timetable lessons, optionally filtered by class name and/or day (1=Monday … 7=Sunday).",
    input_schema: { type: "object", properties: { class_name: { type: "string" }, day_of_week: { type: "integer" } } },
    roles: SCHOOL,
    run: async (c, input) => {
      let q = c.db.from("timetable_entries").select("class_name, day_of_week, start_time, end_time, subject, room").order("day_of_week").order("start_time").limit(200);
      if (input.class_name) q = q.ilike("class_name", `%${String(input.class_name).replace(/[%,()]/g, "")}%`);
      if (input.day_of_week) q = q.eq("day_of_week", Number(input.day_of_week));
      const { data } = await q;
      return data ?? [];
    },
  },
  {
    name: "upcoming_events",
    description: "School calendar events from today for the next N days (default 30).",
    input_schema: { type: "object", properties: { days: { type: "integer" } } },
    roles: SCHOOL,
    run: async (c, input) => {
      const end = new Date(`${today()}T12:00:00Z`);
      end.setUTCDate(end.getUTCDate() + Number(input.days || 30));
      const { data } = await c.db.from("calendar_events").select("title, event_date, event_type, description").gte("event_date", today()).lte("event_date", end.toISOString().slice(0, 10)).order("event_date");
      return data ?? [];
    },
  },
  {
    name: "recent_messages",
    description: "The latest school messages and announcements.",
    input_schema: { type: "object", properties: { limit: { type: "integer" } } },
    roles: SCHOOL,
    run: async (c, input) => {
      const { data } = await c.db.from("messages").select("subject, body, audience, created_at").order("created_at", { ascending: false }).limit(Math.min(Number(input.limit || 10), 30));
      return data ?? [];
    },
  },
  {
    name: "platform_overview",
    description: "For OASIS developers: every school by status, registrations waiting for review, files waiting to be imported, and totals.",
    input_schema: { type: "object", properties: {} },
    roles: ["super_admin"],
    run: async (c) => {
      const [{ data: schools }, { data: files }, { count: students }, { count: logins }] = await Promise.all([
        c.db.from("schools").select("id, name, status, district, code, created_at"),
        c.db.from("school_files").select("school_id, category, status"),
        c.db.from("students").select("id", { count: "exact", head: true }),
        c.db.from("profiles").select("id", { count: "exact", head: true }),
      ]);
      const real = (schools ?? []).filter((s) => !s.code?.startsWith("DIR-"));
      const by: Record<string, number> = {};
      for (const s of real) by[s.status] = (by[s.status] ?? 0) + 1;
      return {
        schools_by_status: by,
        waiting_for_review: real.filter((s) => s.status === "pending_review").map((s) => ({ name: s.name, district: s.district, registered: s.created_at.slice(0, 10) })),
        waiting_on_school: real.filter((s) => s.status === "more_info_requested").map((s) => s.name),
        data_files_not_imported: (files ?? []).filter((f) => f.category === "data" && f.status === "received").length,
        total_students_all_schools: students ?? 0,
        total_logins: logins ?? 0,
      };
    },
  },
  {
    name: "find_school",
    description: "For OASIS developers: look up schools by name and get their status and headline numbers.",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    roles: ["super_admin"],
    run: async (c, input) => {
      const { data } = await c.db.from("schools").select("id, name, status, district, contact_name, contact_email, contact_phone, created_at").ilike("name", `%${String(input.query).replace(/[%,()]/g, "")}%`).limit(10);
      const out = [];
      for (const s of data ?? []) {
        const [{ count: st }, { count: pr }] = await Promise.all([
          c.db.from("students").select("id", { count: "exact", head: true }).eq("school_id", s.id),
          c.db.from("profiles").select("id", { count: "exact", head: true }).eq("school_id", s.id),
        ]);
        out.push({ ...s, students: st ?? 0, logins: pr ?? 0 });
      }
      return out;
    },
  },
];

const ROLE_LABEL: Record<Role, string> = {
  super_admin: "OASIS developer (runs the whole platform)",
  school_admin: "school administrator",
  teacher: "teacher",
  bursar: "bursar (fees and finance)",
  librarian: "librarian",
  parent: "parent/guardian",
  student: "student",
};

export const SUGGESTIONS: Record<Role, string[]> = {
  super_admin: ["Which schools are waiting for review?", "How many students are on OASIS in total?", "Are there data files waiting to be imported?"],
  school_admin: ["How is attendance today?", "Which students owe the most fees?", "Who was absent this week?", "Give me a summary of the school"],
  teacher: ["Who is absent in my classes today?", "Show my timetable for Monday", "How is attendance in my classes this week?"],
  bursar: ["How much is outstanding in fees?", "Which students owe the most?", "Fees summary for P5"],
  librarian: ["How many students are there?", "Find student Amina", "What events are coming up?"],
  parent: ["How is my child's attendance?", "Do I owe any school fees?", "What's coming up at school?"],
  student: ["What's my attendance like?", "What's on my timetable today?", "What events are coming up?"],
};

export async function runOasisAi(c: Caller, messages: ChatMessage[]) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AiError("OASIS AI isn't switched on yet: an OASIS developer needs to add the ANTHROPIC_API_KEY in Vercel (Settings → Environment Variables) and redeploy.", 503);
  const tools = TOOLS.filter((t) => t.roles.includes(c.role));
  const system = `You are OASIS AI, the assistant inside OASIS, a school management system used by schools in Uganda.
You're talking to ${c.name || "a user"}, a ${ROLE_LABEL[c.role]}${c.schoolName ? ` at ${c.schoolName}` : ""}. Today is ${today()} (Kampala time).
- Answer from the tools' data only. Never invent students, numbers, names or dates; if the data isn't there, say so.
- You can only read data. To change something, tell them where in OASIS to do it (e.g. Students → Add student, Attendance → take the register, Fees → New invoice, School Setup → Import).
- ${c.role === "parent" ? "They can only see their own children." : c.role === "student" ? "They can only see their own records." : c.role === "teacher" ? "They can only see the classes they teach." : "They can see their whole school."} Respect that; never reveal other people's private details.
- Money is in Ugandan shillings: write it like UGX 1,250,000.
- Be brief and plain: short sentences, small lists or tables when they help. Use the person's language if they write in Luganda, Swahili or another language.`;

  const convo: { role: "user" | "assistant"; content: unknown }[] = messages.slice(-20).map((m) => ({ role: m.role, content: m.content }));
  for (let step = 0; step < 8; step++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, system, tools: tools.map(({ name, description, input_schema }) => ({ name, description, input_schema })), messages: convo }),
    });
    if (!res.ok) {
      console.error("OASIS AI: Claude API error", res.status, await res.text());
      if (res.status === 401) throw new AiError("OASIS AI's API key is invalid - an OASIS developer needs to update ANTHROPIC_API_KEY.", 503);
      if (res.status === 429 || res.status === 529) throw new AiError("OASIS AI is busy right now - try again in a minute.", 503);
      throw new AiError("OASIS AI couldn't answer just now. Please try again.", 502);
    }
    const data = await res.json();
    convo.push({ role: "assistant", content: data.content });
    const uses = (data.content ?? []).filter((b: { type: string }) => b.type === "tool_use") as { id: string; name: string; input: Record<string, unknown> }[];
    if (!uses.length || data.stop_reason !== "tool_use") {
      const text = (data.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("\n").trim();
      return text || "I couldn't find an answer to that.";
    }
    const results = [];
    for (const u of uses) {
      const tool = tools.find((t) => t.name === u.name);
      let out: unknown;
      try {
        out = tool ? await tool.run(c, u.input ?? {}) : { error: "Unknown tool." };
      } catch (e) {
        out = { error: (e as Error).message };
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000) });
    }
    convo.push({ role: "user", content: results });
  }
  return "That question needed too many lookups - try asking something more specific.";
}
