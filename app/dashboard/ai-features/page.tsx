import { redirect } from "next/navigation";

// The old placeholder page - OASIS AI lives at /dashboard/oasis-ai now.
export default function AiFeaturesPage() {
  redirect("/dashboard/oasis-ai");
}
