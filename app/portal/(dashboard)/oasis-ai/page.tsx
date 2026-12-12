"use client";

import { PageHeader } from "@/components/portal/PageHeader";
import { OasisAiChat } from "@/components/ai/OasisAiChat";

export default function PortalOasisAiPage() {
  return (
    <div>
      <PageHeader
        title="OASIS AI"
        description="Ask about every school on OASIS: registrations waiting for review, school status, students and logins."
        breadcrumbs={[{ label: "Dashboard", href: "/portal/dashboard" }, { label: "OASIS AI" }]}
      />
      <OasisAiChat />
    </div>
  );
}
