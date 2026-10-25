import { z } from "zod";
import { dnsRecordSchema, type Infrai } from "./infrai.js";

export const domainSetupSchema = z.object({
  domain: z.string().min(3).regex(/^[a-z0-9.-]+$/),
  sender: z.string().min(1).regex(/^[a-z0-9._-]+$/),
  records: z.array(dnsRecordSchema).min(1)
});

export const rotationRequestSchema = z.object({
  domain: z.string().min(3).regex(/^[a-z0-9.-]+$/)
});

const rotationSchema = z.object({ records: z.array(dnsRecordSchema).min(1) }).passthrough();

export async function configureSendingDomain(
  input: z.infer<typeof domainSetupSchema>,
  infrai: Infrai
) {
  const setup = domainSetupSchema.parse(input);
  const { zone_id } = await infrai.dns.domain.add({ domain: setup.domain });
  for (const record of setup.records) {
    await infrai.dns.record.upsert({ zone_id, ...record });
  }
  await infrai.dns.domain.verify({ domain: setup.domain });
  const email = await infrai.email.domain.verify({ domain: setup.domain });
  return {
    domain: setup.domain,
    zone_id,
    from: `${setup.sender}@${setup.domain}`,
    verificationStatus: email.verification.status,
    recordsPublished: setup.records.length
  };
}

export async function rotateCreatorDkim(domain: string, infrai: Infrai) {
  const request = rotationRequestSchema.parse({ domain });
  const { zone_id } = await infrai.dns.domain.add({ domain: request.domain });
  const rotation = rotationSchema.parse(await infrai.email.domain.rotate_dkim());
  for (const record of rotation.records) {
    await infrai.dns.record.upsert({ zone_id, ...record });
  }
  await infrai.dns.domain.verify({ domain: request.domain });
  const email = await infrai.email.domain.verify({ domain: request.domain });
  return {
    domain: request.domain,
    zone_id,
    recordsPublished: rotation.records.length,
    verificationStatus: email.verification.status
  };
}
