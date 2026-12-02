import { redirect } from "next/navigation";
import { checkNeedsSetup } from "@/lib/server-auth";
import { getBranding } from "@/modules/branding/service";
import { SetupWizard } from "./SetupWizard";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (!checkNeedsSetup()) {
    redirect("/login");
  }
  const branding = getBranding();
  return <SetupWizard initialBranding={branding} />;
}
