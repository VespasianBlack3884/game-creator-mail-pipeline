import { z } from "zod";

const errorSchema = z.object({
  code: z.string(),
  message: z.string().optional()
}).passthrough();

const envelopeSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: errorSchema.optional(),
  metadata: z.unknown().optional()
});

const zoneSchema = z.object({ zone_id: z.string().min(1) }).passthrough();
const verificationSchema = z.object({
  verification: z.object({ status: z.string() }).passthrough()
}).passthrough();
const messageSchema = z.object({ message_id: z.string().min(1) }).passthrough();

export const dnsRecordSchema = z.object({
  record_type: z.enum(["TXT", "CNAME", "MX", "A"]),
  name: z.string().min(1),
  content: z.string().min(1),
  ttl: z.number().int().positive().optional(),
  priority: z.number().int().optional(),
  proxied: z.boolean().optional(),
  record_id: z.string().optional(),
  metadata: z.record(z.unknown()).optional()
});

export type DnsRecord = z.infer<typeof dnsRecordSchema>;
type Method = "GET" | "POST" | "PUT";

export class InfraiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: string,
    status: number,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "InfraiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function createInfrai(apiKey: string) {
  const baseURL = "https://api.infrai.cc/v1";

  async function request<T>(
    path: string,
    method: Method,
    options: { body?: unknown; idempotencyKey?: string } = {}
  ): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await fetch(`${baseURL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {})
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
      });

      const envelope = envelopeSchema.parse(await response.json());
      if (response.status === 429 && attempt < 3) {
        const seconds = Number(response.headers.get("Retry-After"));
        const delay = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 250 * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      if (!envelope.ok) {
        const code = envelope.error?.code ?? "REQUEST_REJECTED";
        throw new InfraiError(code, response.status, envelope.error?.message ?? code, envelope.error);
      }
      if (response.status >= 500) {
        throw new InfraiError("TRANSPORT_ERROR", response.status, "Request could not be completed");
      }
      return envelope.data as T;
    }
    throw new InfraiError("RATE_LIMITED", 429, "Retry window exceeded");
  }

  return {
    dns: {
      domain: {
        add: async (body: { domain: string }) => zoneSchema.parse(await request("/dns/domain/add", "POST", {
          body,
          idempotencyKey: `domain:${body.domain}`
        })),
        verify: (body: { domain: string }) => request("/dns/domain/verify", "POST", {
          body,
          idempotencyKey: `dns-verify:${body.domain}`
        })
      },
      record: {
        upsert: (body: DnsRecord & { zone_id: string }) => request("/dns/record/upsert", "PUT", {
          body,
          idempotencyKey: `record:${body.zone_id}:${body.record_type}:${body.name}:${body.content}`
        })
      }
    },
    email: {
      domain: {
        verify: async (body: { domain: string }) => verificationSchema.parse(await request("/email/domain/verify", "POST", {
          body,
          idempotencyKey: `mail-verify:${body.domain}`
        })),
        rotate_dkim: () => request("/email/domain/rotate_dkim", "POST", {
          body: {}
        })
      },
      send: async (body: { to: string; subject: string; html: string; from: string }, idempotencyKey: string) =>
        messageSchema.parse(await request("/email/send", "POST", { body, idempotencyKey }))
    }
  };
}

export type Infrai = ReturnType<typeof createInfrai>;
