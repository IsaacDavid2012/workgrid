import { redirect } from "next/navigation";
import { getServerSessionUser } from "@/lib/server-auth";
import { getPublicIntegrationStatus } from "@/modules/integrations/service";
import { IntegrationsAdminClient } from "./IntegrationsAdminClient";

export const dynamic = "force-dynamic";

export default async function AdminIntegrationsPage() {
  const user = await getServerSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/mail");

  const initialStatus = getPublicIntegrationStatus();
  return <IntegrationsAdminClient initialStatus={initialStatus} />;
}
