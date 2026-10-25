import { createServer, type ServerResponse } from "node:http";
import { createInfrai, InfraiError } from "./infrai.js";
import { configureSendingDomain, domainSetupSchema } from "./domain_handoff.js";
import { decideModerationNotice, moderationEventSchema } from "./moderation_notice.js";

const apiKey = process.env.INFRAI_API_KEY;
if (!apiKey) throw new Error("Set INFRAI_API_KEY before starting the service");
const infrai = createInfrai(apiKey);

function reply(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readJson(request: AsyncIterable<Uint8Array>): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = createServer(async (request, response) => {
  try {
    if (request.method === "POST" && request.url === "/sending-domain") {
      const input = domainSetupSchema.parse(await readJson(request));
      reply(response, 201, await configureSendingDomain(input, infrai));
      return;
    }

    if (request.method === "POST" && request.url === "/moderation-notices") {
      const event = moderationEventSchema.parse(await readJson(request));
      const notice = decideModerationNotice(event);
      if (!notice.shouldSend || !notice.subject || !notice.html) {
        reply(response, 200, { sent: false, reason: notice.reason });
        return;
      }
      const sendingDomain = process.env.SENDING_DOMAIN;
      if (!sendingDomain) throw new Error("Set SENDING_DOMAIN before sending moderation notices");
      const mail = await infrai.email.send({
        to: event.asset.creatorEmail,
        subject: notice.subject,
        html: notice.html,
        from: `moderation@${sendingDomain}`
      }, `moderation:${event.asset.id}:${event.moderation.decision}`);
      reply(response, 202, { sent: true, message_id: mail.message_id, reason: notice.reason });
      return;
    }

    reply(response, 404, { error: "Route not found" });
  } catch (error) {
    if (error instanceof InfraiError) {
      const status = error.status >= 400 && error.status < 500 ? error.status : 502;
      reply(response, status, { error: { code: error.code, message: error.message } });
      return;
    }
    reply(response, 400, { error: error instanceof Error ? error.message : "Invalid request" });
  }
});

const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`Moderation mail service listening on http://localhost:${port}`));
