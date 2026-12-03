import { z } from "zod";
import { apiError, apiOk } from "@/lib/http";
import { authenticateRequest } from "@/modules/auth/guard";
import { getEffectiveIntegrationConfig } from "@/modules/integrations/service";
import { listUserMailboxes } from "@/modules/mail/access";
import { searchMailboxMessages } from "@/modules/mail/search";
import { searchNotesForUser } from "@/modules/notes/service";

export const dynamic = "force-dynamic";

const AskSchema = z.object({
  prompt: z.string().min(1).max(4000),
});

/**
 * Optional Bring-Your-Own-Key (BYOK) AI Assistant.
 * Uses any OpenAI-compatible endpoint configured via AI_API_URL + AI_API_KEY + AI_MODEL.
 * Zero external calls if unconfigured.
 */
export async function POST(req: Request) {
  const auth = authenticateRequest(req);
  if (!auth.ok) return auth.response;

  const integrations = getEffectiveIntegrationConfig();
  const apiKey = integrations.aiApiKey;
  const apiUrl = integrations.aiApiUrl;
  const model = integrations.aiModel;

  if (!apiKey) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "BYOK AI is not configured. Add an AI API key in Admin → Integrations or set AI_API_KEY in .env.",
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, "VALIDATION_ERROR", "Invalid JSON body");
  }
  const parsed = AskSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "VALIDATION_ERROR", "Prompt is required");

  // Ground with top local FTS5 context from Notes & Mail
  const keywords = parsed.data.prompt
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 3)
    .join(" ");

  const canReadNotes =
    auth.ctx.authType === "session" || auth.ctx.scopes.includes("notes:read");
  const canReadMail =
    auth.ctx.authType === "session" || auth.ctx.scopes.includes("mail:read");

  const noteContext =
    canReadNotes && keywords
      ? searchNotesForUser({ userId: auth.ctx.user.id, query: keywords, limit: 3 })
      : [];
  const mbx = canReadMail ? listUserMailboxes(auth.ctx)[0] : undefined;
  const mailContext =
    canReadMail && mbx && keywords
      ? searchMailboxMessages({ mailboxId: mbx.mailbox.id, query: keywords, limit: 3 }).items
      : [];

  const contextBlock = [
    ...noteContext.map((n) => `[Note: ${n.title}] ${n.snippet}`),
    ...mailContext.map((m) => `[Email: ${m.subject} from ${m.fromAddr}] ${m.snippet}`),
  ].join("\n");

  const aiRes = await fetch(apiUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: `You are WorkGrid's private BYOK workspace assistant. Answer concisely using the provided workspace context when relevant.\n\nContext:\n${contextBlock || "(no matching workspace snippets)"}`,
        },
        { role: "user", content: parsed.data.prompt },
      ],
    }),
  });

  if (!aiRes.ok) {
    return apiError(502, "INTERNAL_ERROR", `Upstream AI provider returned HTTP ${aiRes.status}`);
  }

  const aiData = (await aiRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const answer = aiData.choices?.[0]?.message?.content || "";
  return apiOk({ answer, sourcesCount: noteContext.length + mailContext.length });
}
