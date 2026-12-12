"use client";

import { useState } from "react";
import { CheckCircle2, FlaskConical, XCircle } from "lucide-react";
import { PageHeader } from "@/components/portal/PageHeader";
import { Card, CardHeader } from "@/components/portal/ui/Card";
import { Button } from "@/components/portal/ui/Button";
import { Input } from "@/components/portal/ui/Input";

const ROLES = [
  { role: "school_admin", label: "School admin (head teacher)", email: "demo.admin@oasis.co.ug", sees: "Everything at the school: setup, staff, students, fees, imports." },
  { role: "teacher", label: "Teacher", email: "demo.teacher@oasis.co.ug", sees: "Their own class: registers, marks, behaviour." },
  { role: "bursar", label: "Bursar", email: "demo.bursar@oasis.co.ug", sees: "Fees, invoices and payments." },
  { role: "librarian", label: "Librarian", email: "demo.librarian@oasis.co.ug", sees: "Library and student lookups." },
  { role: "parent", label: "Parent", email: "demo.parent@oasis.co.ug", sees: "Only their own children: attendance, fees, results." },
  { role: "student", label: "Student", email: "demo.student@oasis.co.ug", sees: "Only their own records and timetable." },
] as const;

type Result = { role: string; email: string; ok: boolean; message: string };

/** Create one login per school role at the OASIS Demo School, for testing. */
export default function TestAccountsPage() {
  const [emails, setEmails] = useState<Record<string, string>>(Object.fromEntries(ROLES.map((r) => [r.role, r.email])));
  const [pick, setPick] = useState<Record<string, boolean>>(Object.fromEntries(ROLES.map((r) => [r.role, true])));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);

  async function create() {
    setError(null);
    setResults(null);
    if (password.length < 8) return setError("Choose a password with at least 8 characters.");
    setBusy(true);
    const res = await fetch("/api/admin/test-accounts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password, accounts: ROLES.filter((r) => pick[r.role]).map((r) => ({ role: r.role, email: emails[r.role] })) }),
    });
    const j = await res.json().catch(() => ({ error: "Unexpected reply from the server." }));
    setBusy(false);
    if (!res.ok) return setError(j.error ?? "Couldn't create the accounts.");
    setResults(j.results);
  }

  return (
    <div>
      <PageHeader
        title="Test accounts"
        description="Create one login for every kind of account at the OASIS Demo School, so you can sign in as each and see OASIS (and OASIS AI) the way they do. No emails are sent."
        breadcrumbs={[{ label: "Dashboard", href: "/portal/dashboard" }, { label: "Test accounts" }]}
      />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Accounts" subtitle="Each one is linked to real demo records - the teacher gets a class, the parent a family's children, the student their own record." action={<FlaskConical className="h-5 w-5 text-oasis-500" />} />
          <div className="divide-y divide-slate-100">
            {ROLES.map((r) => (
              <label key={r.role} className="flex flex-wrap items-center gap-3 py-3">
                <input type="checkbox" checked={pick[r.role]} onChange={(e) => setPick((p) => ({ ...p, [r.role]: e.target.checked }))} className="h-4 w-4" />
                <div className="min-w-[180px] flex-1">
                  <p className="text-sm font-semibold text-slate-800">{r.label}</p>
                  <p className="text-xs text-slate-500">{r.sees}</p>
                </div>
                <div className="w-full sm:w-72">
                  <Input value={emails[r.role]} onChange={(e) => setEmails((m) => ({ ...m, [r.role]: e.target.value }))} aria-label={`${r.label} email`} />
                </div>
              </label>
            ))}
          </div>
        </Card>
        <Card className="space-y-4 xl:col-span-2">
          <CardHeader title="Password" subtitle="Used for every account above. You choose it - it isn't stored or shown anywhere else." />
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" aria-label="Password for the test accounts" />
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <Button onClick={create} loading={busy} className="w-full">
            Create test accounts
          </Button>
          <p className="text-xs text-slate-500">Sign in at the website&rsquo;s Sign In page or in the app, choosing <strong>OASIS Demo School</strong>. Remove these accounts before real schools join (Schools → OASIS Demo School → People &amp; access).</p>
          {results && (
            <ul className="space-y-2 border-t border-slate-100 pt-3">
              {results.map((r) => (
                <li key={r.role} className="flex gap-2 text-sm">
                  {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />}
                  <span>
                    <strong className="text-slate-800">{r.email}</strong>
                    <span className="block text-xs text-slate-500">{r.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
