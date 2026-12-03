import { MailSetupBanner } from "@/components/mail/MailSetupBanner";
import { MailWorkspace } from "@/components/mail/MailWorkspace";

export default function MailPage() {
  return (
    <div className="flex h-full flex-col">
      <MailSetupBanner />
      <div className="min-h-0 flex-1">
        <MailWorkspace />
      </div>
    </div>
  );
}
