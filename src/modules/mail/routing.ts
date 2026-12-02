import { and, asc, eq, sql } from "drizzle-orm";
import { getDb } from "../../db/index";
import {
  domains,
  mailboxAliases,
  mailboxes,
  routingRules,
  type DomainRow,
  type MailboxRow,
  type RoutingRuleRow,
} from "../../db/schema";

export interface RoutingInput {
  fromAddr: string;
  toAddr: string;
  subject?: string;
  headers?: Record<string, string>;
}

export type RoutingDecision =
  | { action: "reject"; reason: string; matchedRuleId?: string }
  | {
      action: "store";
      domain: DomainRow;
      mailbox: MailboxRow;
      folderId?: string | null;
      statusOverride?: "spam" | "trash";
      forwardTo?: string | null;
      keepCopy: boolean;
      matchedRuleId?: string;
    }
  | {
      action: "forward";
      domain: DomainRow;
      forwardTo: string;
      matchedRuleId?: string;
    };

export function splitEmailAddress(raw: string): { localPart: string; hostname: string } | null {
  const cleaned = raw.trim().replace(/^.*</, "").replace(/>.*$/, "").trim().toLowerCase();
  const atIdx = cleaned.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === cleaned.length - 1) return null;
  const localPart = cleaned.slice(0, atIdx);
  const hostname = cleaned.slice(atIdx + 1);
  return { localPart, hostname };
}

function matchesRule(rule: RoutingRuleRow, input: RoutingInput): boolean {
  if (rule.matchField === "catch_all" || rule.matchValue === "*") {
    return true;
  }

  let candidate = "";
  if (rule.matchField === "to") candidate = input.toAddr.toLowerCase();
  else if (rule.matchField === "from") candidate = input.fromAddr.toLowerCase();
  else if (rule.matchField === "subject") candidate = (input.subject || "").toLowerCase();
  else if (rule.matchField === "header" && input.headers) {
    // Format: "header-name:value"
    const sep = rule.matchValue.indexOf(":");
    if (sep !== -1) {
      const hName = rule.matchValue.slice(0, sep).trim().toLowerCase();
      const expected = rule.matchValue.slice(sep + 1).trim().toLowerCase();
      const actual = (input.headers[hName] || "").toLowerCase();
      return evaluateOp(rule.matchOperator, actual, expected);
    }
    return false;
  }

  const target = rule.matchValue.toLowerCase();
  return evaluateOp(rule.matchOperator, candidate, target);
}

function evaluateOp(
  op: RoutingRuleRow["matchOperator"],
  actual: string,
  expected: string,
): boolean {
  switch (op) {
    case "wildcard":
      return expected === "*" || actual.includes(expected.replace(/\*/g, ""));
    case "equals":
      return actual === expected;
    case "contains":
      return actual.includes(expected);
    case "starts_with":
      return actual.startsWith(expected);
    case "ends_with":
      return actual.endsWith(expected);
    default:
      return false;
  }
}

function bumpRuleMatchCount(ruleId: string): void {
  const db = getDb();
  db.update(routingRules)
    .set({
      matchCount: sql`${routingRules.matchCount} + 1`,
      lastMatchedAt: Date.now(),
    })
    .where(eq(routingRules.id, ruleId))
    .run();
}

/**
 * Deterministic 3-phase inbound recipient resolution:
 * Phase 1: Domain `reject` (block) rules
 * Phase 2: Exact mailbox, alias, or masked address (disabled masked alias rejects!)
 * Phase 3: Domain catch-all (`*`) / forwarding rules
 */
export function resolveInboundRouting(input: RoutingInput): RoutingDecision {
  const parsed = splitEmailAddress(input.toAddr);
  if (!parsed) {
    return { action: "reject", reason: "Invalid recipient address" };
  }

  const db = getDb();
  const domain = db
    .select()
    .from(domains)
    .where(eq(domains.hostname, parsed.hostname))
    .get();

  if (!domain || domain.status === "disabled") {
    return { action: "reject", reason: "Domain not hosted here" };
  }

  const domainRules = db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.scope, "domain"),
        eq(routingRules.domainId, domain.id),
        eq(routingRules.enabled, true),
      ),
    )
    .orderBy(asc(routingRules.priority))
    .all();

  // --- Phase 1: Domain reject (block) rules ---
  for (const rule of domainRules) {
    if (rule.action === "reject" && matchesRule(rule, input)) {
      bumpRuleMatchCount(rule.id);
      return {
        action: "reject",
        reason: rule.rejectReason || `Blocked by rule "${rule.name}"`,
        matchedRuleId: rule.id,
      };
    }
  }

  // --- Phase 2: Exact mailbox, alias, or masked address ---
  // Support subaddressing: user+tag@domain -> base localPart "user"
  const baseLocalPart = parsed.localPart.split("+")[0] || parsed.localPart;

  const exactMailbox = db
    .select()
    .from(mailboxes)
    .where(and(eq(mailboxes.domainId, domain.id), eq(mailboxes.localPart, baseLocalPart)))
    .get();

  if (exactMailbox) {
    if (exactMailbox.disabled) {
      return { action: "reject", reason: "Mailbox is disabled" };
    }
    return applyMailboxRules(domain, exactMailbox, input);
  }

  const alias = db
    .select()
    .from(mailboxAliases)
    .where(and(eq(mailboxAliases.domainId, domain.id), eq(mailboxAliases.localPart, parsed.localPart)))
    .get();

  if (alias) {
    // Per docs/05-mail.md: disabled masked addresses reject instead of falling through to catch-all
    if (!alias.enabled) {
      return {
        action: "reject",
        reason: alias.isMasked ? "Masked address has been disabled" : "Alias is disabled",
      };
    }
    const targetMailbox = db
      .select()
      .from(mailboxes)
      .where(eq(mailboxes.id, alias.mailboxId))
      .get();
    if (!targetMailbox || targetMailbox.disabled) {
      return { action: "reject", reason: "Target mailbox is disabled" };
    }
    return applyMailboxRules(domain, targetMailbox, input);
  }

  // --- Phase 3: Domain catch-all (`*`) / forwarding rules ---
  for (const rule of domainRules) {
    if (rule.action === "reject") continue;
    if (!matchesRule(rule, input)) continue;

    bumpRuleMatchCount(rule.id);

    if (rule.action === "forward" && rule.forwardTo) {
      if (rule.keepCopy && rule.targetMailboxId) {
        const mbx = db
          .select()
          .from(mailboxes)
          .where(eq(mailboxes.id, rule.targetMailboxId))
          .get();
        if (mbx && !mbx.disabled) {
          return {
            action: "store",
            domain,
            mailbox: mbx,
            folderId: rule.targetFolderId ?? null,
            forwardTo: rule.forwardTo,
            keepCopy: true,
            matchedRuleId: rule.id,
          };
        }
      }
      return {
        action: "forward",
        domain,
        forwardTo: rule.forwardTo,
        matchedRuleId: rule.id,
      };
    }

    if (
      (rule.action === "store" ||
        rule.action === "folder" ||
        rule.action === "spam" ||
        rule.action === "trash") &&
      rule.targetMailboxId
    ) {
      const mbx = db
        .select()
        .from(mailboxes)
        .where(eq(mailboxes.id, rule.targetMailboxId))
        .get();
      if (mbx && !mbx.disabled) {
        return {
          action: "store",
          domain,
          mailbox: mbx,
          folderId: rule.action === "folder" ? rule.targetFolderId ?? null : null,
          statusOverride:
            rule.action === "spam" ? "spam" : rule.action === "trash" ? "trash" : undefined,
          keepCopy: true,
          matchedRuleId: rule.id,
        };
      }
    }
  }

  return { action: "reject", reason: "Recipient not found" };
}

function applyMailboxRules(
  domain: DomainRow,
  mailbox: MailboxRow,
  input: RoutingInput,
): RoutingDecision {
  const db = getDb();
  const rules = db
    .select()
    .from(routingRules)
    .where(
      and(
        eq(routingRules.scope, "mailbox"),
        eq(routingRules.mailboxId, mailbox.id),
        eq(routingRules.enabled, true),
      ),
    )
    .orderBy(asc(routingRules.priority))
    .all();

  for (const rule of rules) {
    if (!matchesRule(rule, input)) continue;
    bumpRuleMatchCount(rule.id);

    if (rule.action === "reject") {
      return {
        action: "reject",
        reason: rule.rejectReason || `Blocked by mailbox rule "${rule.name}"`,
        matchedRuleId: rule.id,
      };
    }
    if (rule.action === "folder") {
      return {
        action: "store",
        domain,
        mailbox,
        folderId: rule.targetFolderId ?? null,
        keepCopy: true,
        matchedRuleId: rule.id,
      };
    }
    if (rule.action === "spam" || rule.action === "trash") {
      return {
        action: "store",
        domain,
        mailbox,
        statusOverride: rule.action,
        keepCopy: true,
        matchedRuleId: rule.id,
      };
    }
    if (rule.action === "forward" && rule.forwardTo) {
      if (!rule.keepCopy) {
        return {
          action: "forward",
          domain,
          forwardTo: rule.forwardTo,
          matchedRuleId: rule.id,
        };
      }
      return {
        action: "store",
        domain,
        mailbox,
        forwardTo: rule.forwardTo,
        keepCopy: true,
        matchedRuleId: rule.id,
      };
    }
  }

  return {
    action: "store",
    domain,
    mailbox,
    keepCopy: true,
  };
}
