import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database.types";

// One login per school role at the OASIS Demo School, wired to real demo
// records so each role sees what it would in a real school: the teacher is a
// class teacher, the parent is linked to a family's children, the student to
// their own record. Only OASIS developers can call it, and they choose the
// password. Needs SUPABASE_SERVICE_ROLE_KEY on the server.

type Role = "school_admin" | "teacher" | "bursar" | "librarian" | "parent" | "student";
const NAMES: Record<Role, string> = {
  school_admin: "Demo Head Teacher",
  teacher: "Demo Class Teacher",
  bursar: "Demo Bursar",
  librarian: "Demo Librarian",
  parent: "Demo Parent",
  student: "Demo Student",
};
const TITLES: Partial<Record<Role, string>> = { school_admin: "Head Teacher", teacher: "Class Teacher", bursar: "Bursar", librarian: "Librarian" };

export async function POST(request: NextRequest) {
  const caller = await createServerClient();
  const {
    data: { user },
  } = await caller.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { data: me } = await caller.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (me?.role !== "super_admin") return NextResponse.json({ error: "Only OASIS developers can create test accounts." }, { status: 403 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY isn't set on the server. Add it in Vercel → Settings → Environment Variables (from Supabase → Project Settings → API Keys), then redeploy." }, { status: 503 });
  }

  const body = (await request.json()) as { password?: string; accounts?: { role: Role; email: string }[] };
  const password = body.password ?? "";
  if (password.length < 8) return NextResponse.json({ error: "Choose a password with at least 8 characters." }, { status: 400 });
  const accounts = (body.accounts ?? []).filter((a) => a.role in NAMES && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email?.trim() ?? ""));
  if (!accounts.length) return NextResponse.json({ error: "Add at least one valid email." }, { status: 400 });

  const db = createServiceClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: school } = await db.from("schools").select("id, name").eq("code", "OASIS-DEMO").maybeSingle();
  if (!school) return NextResponse.json({ error: "The OASIS Demo School wasn't found." }, { status: 400 });

  const results: { role: Role; email: string; ok: boolean; message: string }[] = [];
  for (const a of accounts) {
    const email = a.email.trim().toLowerCase();
    try {
      const { data: created, error } = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: NAMES[a.role], role: a.role, school_id: school.id },
      });
      if (error || !created.user) {
        results.push({ role: a.role, email, ok: false, message: error?.message.toLowerCase().includes("already") ? "Already exists - sign in with its current password." : (error?.message ?? "Couldn't create it.") });
        continue;
      }
      const uid = created.user.id;
      await db.from("profiles").update({ school_id: school.id, role: a.role, full_name: NAMES[a.role], email }).eq("id", uid);
      let detail = "";

      if (TITLES[a.role]) {
        const { data: staff } = await db
          .from("staff")
          .insert({ school_id: school.id, full_name: NAMES[a.role], email, job_title: TITLES[a.role]!, access_role: a.role, profile_id: uid, status: "active" })
          .select("id")
          .single();
        if (a.role === "teacher" && staff) {
          const { data: classes } = await db.from("classes").select("id, name, class_teacher_id").eq("school_id", school.id).order("name");
          const free = classes?.find((k) => !k.class_teacher_id) ?? null;
          const target = free ?? classes?.[0] ?? null;
          if (free) await db.from("classes").update({ class_teacher_id: staff.id }).eq("id", free.id);
          if (target) await db.from("tutor_assignments").insert({ school_id: school.id, class_id: target.id, teacher_id: staff.id });
          detail = target ? `Class teacher of ${target.name}.` : "No classes in the demo school yet.";
        }
      } else if (a.role === "parent") {
        // A family with more than one child if there is one.
        const { data: guardians } = await db.from("guardians").select("id, full_name").eq("school_id", school.id).is("profile_id", null);
        const { data: links } = await db.from("student_guardians").select("guardian_id, student_id").eq("school_id", school.id);
        const kids = new Map<string, string[]>();
        for (const l of links ?? []) kids.set(l.guardian_id, [...(kids.get(l.guardian_id) ?? []), l.student_id]);
        const g = [...(guardians ?? [])].sort((x, y) => (kids.get(y.id)?.length ?? 0) - (kids.get(x.id)?.length ?? 0))[0];
        if (g) {
          await db.from("guardians").update({ profile_id: uid, email }).eq("id", g.id);
          const ids = kids.get(g.id) ?? [];
          if (ids.length) await db.from("students").update({ guardian_profile_id: uid }).in("id", ids);
          detail = `Linked as ${g.full_name}, parent of ${ids.length} child${ids.length === 1 ? "" : "ren"}.`;
        } else detail = "No unlinked parents in the demo school to attach to.";
      } else if (a.role === "student") {
        const { data: st } = await db.from("students").select("id, full_name").eq("school_id", school.id).is("student_profile_id", null).eq("status", "active").limit(1).maybeSingle();
        if (st) {
          await db.from("students").update({ student_profile_id: uid }).eq("id", st.id);
          detail = `Signs in as ${st.full_name}.`;
        } else detail = "No unlinked students in the demo school to attach to.";
      }
      results.push({ role: a.role, email, ok: true, message: detail || "Created." });
    } catch (e) {
      results.push({ role: a.role, email, ok: false, message: (e as Error).message });
    }
  }
  return NextResponse.json({ school: school.name, results });
}
