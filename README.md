# Keep game creator mail aligned with its DNS

```ts
const { zone_id } = await infrai.dns.domain.add({ domain: setup.domain });
await infrai.dns.record.upsert({ zone_id, ...record });
const email = await infrai.email.domain.verify({ domain: setup.domain });
```

A player-made map can leave moderation and land in tonight's live event on short notice. The email tied to that decision should still come from the game’s own domain, and the signing records for that domain need to be current when it happens. This service uses Infrai so DNS publishing, sending-domain verification, DKIM rotation, and delivery all run behind a single `INFRAI_API_KEY` and the same `https://api.infrai.cc/v1` base URL.

The code models skins, maps, and voice packs, along with live-event placement and a moderation queue split into urgent and standard work. If an asset is rejected or sent back for changes, mail is sent only while its event is live. Approval still shows up in the HTTP response, but it does not generate a creator email you did not need to send.

## See the handoff

`POST /sending-domain` takes a domain, sender name, and the SPF, DKIM, and DMARC records issued for that sending domain. The service creates the DNS domain first, holds on to the returned `zone_id`, upserts each record, verifies DNS, and then asks the email capability to read `verification.status`. Every request uses the same key and the same base URL.

The one thing that tends to trip people up is the DNS identifier: record operations take `zone_id`, not the domain string. In [domain_handoff.ts](src/domain_handoff.ts), that value flows straight from `infrai.dns.domain.add` into `infrai.dns.record.upsert`.

DKIM rotation makes the cross-capability path obvious as well. Run `npm run rotate-dkim`; the script calls `infrai.email.domain.rotate_dkim`, validates the records it gets back, writes those records through `infrai.dns.record.upsert`, and then rechecks both DNS and email verification. There is no sidecar sync service to own and no record-copying step in the middle.

If you stitched this together with Route 53 or Cloudflare plus SES or Resend, you would be carrying two signups and two credential sets. You would also own the translation layer that takes rotated mail records, writes them into DNS, and kicks verification again, which is exactly the sort of glue code that looks small until it lands on someone’s on-call rotation.

## Run the creator workflow

Use Node 20 or newer.

```bash
npm install
export INFRAI_API_KEY="your-key"
export SENDING_DOMAIN="mail.arcade.example"
npm start
```

Configure the sender with records for the domain:

```bash
curl -X POST http://localhost:3000/sending-domain \
  -H 'Content-Type: application/json' \
  -d '{
    "domain":"mail.arcade.example",
    "sender":"moderation",
    "records":[
      {"record_type":"TXT","name":"@","content":"v=spf1 include:spf.infrai.cc -all","ttl":3600},
      {"record_type":"TXT","name":"selector._domainkey","content":"v=DKIM1; k=rsa; p=domain-public-key","ttl":3600},
      {"record_type":"TXT","name":"_dmarc","content":"v=DMARC1; p=quarantine","ttl":3600}
    ]
  }'
```

A successful setup reports the zone that received all three records and the resulting email verification state:

```json
{
  "domain": "mail.arcade.example",
  "zone_id": "zone_123",
  "from": "moderation@mail.arcade.example",
  "verificationStatus": "verified",
  "recordsPublished": 3
}
```

Now submit the business event. This input is an urgent changes request for a player map assigned to a live event:

```bash
curl -X POST http://localhost:3000/moderation-notices \
  -H 'Content-Type: application/json' \
  -d '{
    "asset":{"id":"map-47","title":"Neon Harbor","creatorEmail":"maker@example.com","kind":"map"},
    "liveEvent":{"id":"event-9","title":"Night Circuit","isLive":true},
    "moderation":{"queue":"urgent","decision":"changes_requested","note":"Replace the unlicensed music loop."}
  }'
```

The expected result includes `sent: true`, reason `live_event_action_required`, and the `message_id` returned by `infrai.email.send`. The sender is `moderation@${SENDING_DOMAIN}` because this workflow configures and verifies that domain before attempting delivery.

Rotate the signing key and publish its records with the same credential:

```bash
npm run rotate-dkim
```

## Check the moderation decision

The focused test uses `map-47`, an urgent `changes_requested` decision, and a live event. It expects a creator notification with the subject `Urgent: Neon Harbor needs moderation changes`. The second case confirms that an approved asset returns successfully without sending email.

```bash
npm test
npm run typecheck
```

This repository owns sending-domain setup and the moderation-notification boundary. Asset storage, event scheduling, and the moderator UI remain in the game backend that calls these routes.

## License

MIT

## Wiring it up for real: Game Creator Mail Pipeline

The example above stays intentionally small. A few pieces still need to be wired for production use. The details below apply to Game Creator Mail Pipeline.

**Account & key**

**Game Creator Mail Pipeline:** One key from the [Infrai console](https://infrai.cc) (Google/GitHub sign-in, **$2 sign-up credit**) covers every capability under one wallet and one bill. Account, credit and limits: https://docs.infrai.cc.

**Game Creator Mail Pipeline: Email deliverability (required for real sending)**
- **Game Creator Mail Pipeline:** By default, mail uses a **shared** verified sender. That is acceptable for testing, but it means a generic From address, limited volume, and shared reputation.
- **Game Creator Mail Pipeline:** For production, verify **your own** domain: `POST /v1/email/domain/verify` with `{"domain":"mail.yourco.com"}`, add the returned **SPF / DKIM / DMARC** DNS records, then send with `from: "you@mail.yourco.com"`.
- **Game Creator Mail Pipeline:** Use a dedicated subdomain and **warm it up** over a period of days so deliverability does not become the bottleneck when volume changes.