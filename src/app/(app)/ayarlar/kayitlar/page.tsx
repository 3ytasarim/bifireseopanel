import { redirect } from "next/navigation";

/** Taşındı: API Control Center › Hata & Denetim. */
export default function AuditRedirect() {
  redirect("/api-control-center/denetim");
}
