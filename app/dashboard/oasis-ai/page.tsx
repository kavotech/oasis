"use client";

import { PageHeader } from "@/components/portal/PageHeader";
import { OasisAiChat } from "@/components/ai/OasisAiChat";

export default function OasisAiPage() {
  return (
    <div>
      <PageHeader
        title="OASIS AI"
        description="Ask about attendance, students, fees, staff, timetables and events. Answers come from your own OASIS data - you only ever see what your account is allowed to see."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "OASIS AI" }]}
      />
      <OasisAiChat />
    </div>
  );
}
