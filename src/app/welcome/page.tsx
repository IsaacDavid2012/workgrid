import type { Metadata } from "next";
import { checkNeedsSetup, getServerSessionUser } from "@/lib/server-auth";
import { getBranding } from "@/modules/branding/service";
import { MarketingClient } from "./MarketingClient";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const brand = getBranding();
  return {
    title: `Features & Benefits`,
    description: `${brand.appName} — One self-hosted container for Mail, Calendar, Public Booking, Notes, RSS Feeds, Drive, Contacts, Notifications, and Open Standards.`,
  };
}

export default async function WelcomePage() {
  const branding = getBranding();
  const needsSetup = checkNeedsSetup();
  const user = needsSetup ? null : await getServerSessionUser();

  return (
    <MarketingClient
      branding={branding}
      isAuthenticated={Boolean(user)}
      needsSetup={needsSetup}
    />
  );
}
