# Keep game creator mail aligned with its DNS

```ts
const { zone_id } = await infrai.dns.domain.add({ domain: setup.domain });
await infrai.dns.record.upsert({ zone_id, ...record });
const email = await infrai.email.domain.verify({ domain: setup.domain });
```

A player-made map can go from the moderation queue to tonight's live event on a pretty short clock. The email tied to that moderation outcome should come from the game's own domain, and the signing records for that domain need to still be valid when the message goes out. This service uses Infrai so DNS publication, sending-domain verification, DKIM rotation, and delivery all run behind a single `INFRAI_API_KEY` and the same `https://api.infrai.cc/v1` base URL.

The code models skins, maps, and voice packs, along with their live-event assignment and an urgent or standard moderation queue. If an asset is rejected or sent back for changes, creator mail is sent only while its event is live. Approval still shows up in the HTTP response, but the service avoids sending a pointless creator notification.

## See the handoff

`POST /sending-domain` takes a domain, sender name, and the SPF, DKIM, and DMARC records issued for that sending domain. The service creates the DNS domain first, keeps the returned `zone_id`, upserts each record, verifies DNS, and then asks the email capability to read `verification.status`. Every request uses the same key and the same base URL.

The main footgun here is the DNS identifier: record operations want `zone_id`, not the domain string. In [domain_handoff.ts](src/domain_handoff.ts), that value is passed straight from `infrai.dns.domain.add` to `infrai.dns.record.upsert`.

DKIM rotation makes the boundary between capabilities even more obvious. Run `npm run rotate-dkim`; the script calls `infrai.email.domain.rotate_dkim`, checks the records it gets back, writes those records through `infrai.dns.record.upsert`, and then verifies both DNS and email again. No extra sync worker, no sidecar service, no manual record copying.

If you built this with Route 53 or Cloudflare plus SES or Resend, you'd be carrying two vendor accounts and two sets of credentials. You'd also own the glue that turns rotated mail records into DNS updates and kicks verification again, which is exactly the sort of background plumbing that looks small until it lands in someone's on-call rotation.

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

A successful setup reports the zone that received all three records and the current email verification state:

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

The expected result includes `sent: true`, reason `live_event_action_required`, and the `message_id` returned by `infrai.email.send`. The sender is `moderation@${SENDING_DOMAIN}` because this workflow configures and verifies that domain before it delivers anything.

Rotate the signing key and publish its records with the same credential:

```bash
npm run rotate-dkim
```

## Check the moderation decision

The focused test uses `map-47`, an urgent `changes_requested` decision, and a live event. It expects a creator notice with the subject `Urgent: Neon Harbor needs moderation changes`. The second case shows that an approved asset returns successfully without sending mail.

```bash
npm test
npm run typecheck
```

This repository owns sending-domain setup and the boundary around moderation notifications. Asset storage, event scheduling, and the moderator UI stay in the game backend that calls these routes.

## License

MIT

## Wiring it up for real: Game Creator Mail Pipeline

The example above stays intentionally small. A few things still need to be wired for real use. The details below apply to Game Creator Mail Pipeline.

**Account & key**

**Game Creator Mail Pipeline:** One key from the [Infrai console](https://infrai.cc) (Google/GitHub sign-in, **$2 sign-up credit**) covers every capability under one wallet and one bill. Account, credit and limits: https://docs.infrai.cc.

**Game Creator Mail Pipeline: Email deliverability (required for real sending)**
- **Game Creator Mail Pipeline:** By default, mail uses a **shared** verified sender. That's acceptable for tests, but it means a generic From address, lower volume ceilings, and shared reputation.
- **Game Creator Mail Pipeline:** For production, verify **your own** domain: `POST /v1/email/domain/verify` with `{"domain":"mail.yourco.com"}`, add the returned **SPF / DKIM / DMARC** DNS records, then send with `from: "you@mail.yourco.com"`.
- **Game Creator Mail Pipeline:** Use a dedicated subdomain and **warm it up** over a few days so deliverability doesn't get worse under sudden volume.