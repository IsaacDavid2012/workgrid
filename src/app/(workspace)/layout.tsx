import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { checkNeedsSetup, getServerSessionUser } from "@/lib/server-auth";
import { getBranding } from "@/modules/branding/service";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  if (checkNeedsSetup()) {
    redirect("/setup");
  }
  const user = await getServerSessionUser();
  if (!user) {
    redirect("/login");
  }
  const branding = getBranding();

  return (
    <AppShell
      user={{
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      }}
      branding={branding}
    >
      {children}
    </AppShell>
  );
}
