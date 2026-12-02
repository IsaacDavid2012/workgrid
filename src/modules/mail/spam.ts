import { authenticate } from "mailauth";

export interface SpamEvaluation {
  score: number;
  verdict: "inbox" | "spam";
  signals: string[];
}

const SUSPICIOUS_SUBJECT_RE =
  /\b(urgent wire transfer|verify your bank|bitcoin giveaway|congratulations you won|act now|limited time offer|click here immediately|lottery winner)\b/i;

export async function evaluateSpamAndAuth(params: {
  rawEmail: Buffer;
  fromAddr: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  authResultsHeader?: string;
  fromTrustedRelay?: boolean;
}): Promise<SpamEvaluation> {
  let score = 0;
  const signals: string[] = [];

  // 1. SPF / DKIM / DMARC check
  if (params.fromTrustedRelay && params.authResultsHeader) {
    const ar = params.authResultsHeader.toLowerCase();
    if (ar.includes("dmarc=fail")) {
      score += 50;
      signals.push("dmarc:fail");
    } else if (ar.includes("dmarc=pass")) {
      signals.push("dmarc:pass");
    }
    if (ar.includes("spf=fail") || ar.includes("spf=softfail")) {
      score += 25;
      signals.push("spf:fail");
    } else if (ar.includes("spf=pass")) {
      signals.push("spf:pass");
    }
    if (ar.includes("dkim=fail")) {
      score += 20;
      signals.push("dkim:fail");
    } else if (ar.includes("dkim=pass")) {
      signals.push("dkim:pass");
    }
  } else {
    try {
      const auth = await Promise.race([
        authenticate(params.rawEmail, { trustReceived: false }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (auth) {
        const dmarcRes = auth.dmarc && typeof auth.dmarc === "object" ? auth.dmarc.status?.result : undefined;
        const spfRes = auth.spf && typeof auth.spf === "object" ? auth.spf.status?.result : undefined;
        const dkimPassed = auth.dkim?.results?.some((r) => r.status?.result === "pass");

        if (dmarcRes === "fail") {
          score += 50;
          signals.push("dmarc:fail");
        } else if (dmarcRes === "pass") {
          signals.push("dmarc:pass");
        }

        if (spfRes === "fail" || spfRes === "softfail") {
          score += 25;
          signals.push(`spf:${spfRes}`);
        } else if (spfRes === "pass") {
          signals.push("spf:pass");
        }

        if (dkimPassed) {
          signals.push("dkim:pass");
        } else if (auth.dkim?.results && auth.dkim.results.length > 0) {
          score += 15;
          signals.push("dkim:fail");
        }
      }
    } catch {
      signals.push("auth:lookup_skipped");
    }
  }

  // 2. Content heuristics
  if (SUSPICIOUS_SUBJECT_RE.test(params.subject)) {
    score += 35;
    signals.push("content:suspicious_subject");
  }

  const allCapsSubject =
    params.subject.length >= 12 &&
    params.subject === params.subject.toUpperCase() &&
    /[A-Z]{6}/.test(params.subject);
  if (allCapsSubject) {
    score += 15;
    signals.push("content:all_caps_subject");
  }

  // Count excessive links in HTML body
  const linkCount = (params.htmlBody.match(/<a\b/gi) || []).length;
  if (linkCount > 30 && params.textBody.length < 300) {
    score += 25;
    signals.push("content:link_heavy");
  }

  return {
    score,
    verdict: score >= 60 ? "spam" : "inbox",
    signals,
  };
}
