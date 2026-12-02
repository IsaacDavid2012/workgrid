import { redirect } from "next/navigation";
import { checkNeedsSetup, getServerSessionUser } from "@/lib/server-auth";
import { getBranding } from "@/modules/branding/service";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (checkNeedsSetup()) {
    redirect("/setup");
  }
  const user = await getServerSessionUser();
  if (user) {
    redirect("/mail");
  }
  const branding = getBranding();
  return <LoginForm branding={branding} />;
}
