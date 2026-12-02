import fs from "node:fs";
import { SMTPServer } from "smtp-server";
import { getConfig } from "../../lib/config";
import { acceptInboundEmail } from "./inbound";
import { resolveInboundRouting } from "./routing";

let smtpServerInstance: SMTPServer | null = null;

export function startSmtpInboundServer(): SMTPServer | null {
  const { smtpInboundPort, smtpTlsKeyPath, smtpTlsCertPath, maxInboundBytes } = getConfig().mail;
  if (!smtpInboundPort || smtpInboundPort <= 0) {
    return null;
  }

  const tlsOptions: { key?: Buffer; cert?: Buffer } = {};
  if (smtpTlsKeyPath && smtpTlsCertPath) {
    try {
      tlsOptions.key = fs.readFileSync(smtpTlsKeyPath);
      tlsOptions.cert = fs.readFileSync(smtpTlsCertPath);
    } catch (err) {
      console.warn("[smtp] Failed to load TLS key/cert; STARTTLS disabled:", err);
    }
  }

  const server = new SMTPServer({
    name: getConfig().rpId,
    banner: "WorkGrid ESMTP Ready",
    authOptional: true,
    disabledCommands: ["AUTH"],
    size: maxInboundBytes,
    secure: false,
    ...(tlsOptions.key && tlsOptions.cert ? { key: tlsOptions.key, cert: tlsOptions.cert } : {}),
    onRcptTo(address, session, callback) {
      const fromAddr =
        session.envelope.mailFrom && typeof session.envelope.mailFrom === "object"
          ? session.envelope.mailFrom.address
          : "";
      const decision = resolveInboundRouting({
        fromAddr,
        toAddr: address.address,
      });
      if (decision.action === "reject") {
        const err = new Error(decision.reason) as Error & { responseCode?: number };
        err.responseCode = 550;
        return callback(err);
      }
      callback();
    },
    onData(stream, session, callback) {
      const chunks: Buffer[] = [];
      let total = 0;

      stream.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total <= maxInboundBytes) {
          chunks.push(chunk);
        }
      });

      stream.on("end", () => {
        if (stream.sizeExceeded || total > maxInboundBytes) {
          const err = new Error("Message size exceeds fixed limit") as Error & {
            responseCode?: number;
          };
          err.responseCode = 552;
          return callback(err);
        }

        const rawBody = Buffer.concat(chunks);
        const fromAddr =
          session.envelope.mailFrom && typeof session.envelope.mailFrom === "object"
            ? session.envelope.mailFrom.address
            : "";
        const recipients = session.envelope.rcptTo.map((r) => r.address);

        Promise.all(
          recipients.map((toAddr) =>
            acceptInboundEmail({
              fromAddr,
              toAddr,
              rawBody,
              fromTrustedRelay: false,
            }),
          ),
        )
          .then(() => callback())
          .catch((err) => callback(err instanceof Error ? err : new Error(String(err))));
      });
    },
  });

  server.listen(smtpInboundPort, "0.0.0.0", () => {
    console.log(`[smtp] Inbound SMTP listener active on port ${smtpInboundPort}`);
  });

  server.on("error", (err) => {
    console.error("[smtp] Server error:", err);
  });

  smtpServerInstance = server;
  return server;
}

export function stopSmtpInboundServer(): void {
  if (smtpServerInstance) {
    smtpServerInstance.close();
    smtpServerInstance = null;
  }
}
