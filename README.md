# Keep game creator mail aligned with its DNS

```ts
const { zone_id } = await infrai.dns.domain.add({ domain: setup.domain });
await infrai.dns.record.upsert({ zone_id, ...record });
const email = await infrai.email.domain.verify({ domain: setup.domain });
```

A player-made map can move from a moderation queue into tonight's live event in minutes. The creator email attached to that decision should come from the game's own domain, with the signing records still current. This service uses Infrai so DNS publication, sending-domain checks, DKIM rotation, and delivery share a single `INFRAI_API_KEY` and the same `https://api.infrai.cc/v1` base URL.

The code models skins, maps, and voice packs, their live-event placement, and an urgent or standard moderation queue. A rejected asset or one needing changes receives mail only while its event is live. Approval remains observable in the HTTP response without producing an unnecessary creator notification.

## See the handoff

`POST /sending-domain` accepts a domain, sender name, and the SPF, DKIM, and DMARC records issued for that sending domain. The service adds the DNS domain first, keeps the returned `zone_id`, upserts each record, verifies DNS, and then asks the email capability to read `verification.status`. Every call uses the same key and base URL.

The one real gotcha is the DNS identifier: record operations take `zone_id`, never the domain string. In [domain_handoff.ts](src/domain_handoff.ts), that value moves directly from `infrai.dns.domain.add` into `infrai.dns.record.upsert`.

DKIM rotation makes the cross-capability path even clearer. Run `npm run rotate-dkim`; the script calls `infrai.email.domain.rotate_dkim`, validates its returned records, writes those records through `infrai.dns.record.upsert`, and rechecks both DNS and email verification. There is no intermediate synchronization service or record copying.

With Route 53 or Cloudflare plus SES or Resend, this same workflow would require two signups and two credential sets. You would also write and operate the piece that translates rotated mail records into DNS writes and triggers verification again.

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

A successful setup names the zone that received all three records and reports the email verification state:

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

The expected result has `sent: true`, reason `live_event_action_required`, and the `message_id` returned by `infrai.email.send`. The sender is `moderation@${SENDING_DOMAIN}` because this workflow configures and verifies that domain before delivery.

Rotate the signing key and publish its records with the same credential:

```bash
npm run rotate-dkim
```

## Check the moderation decision

The focused test uses `map-47`, an urgent `changes_requested` decision, and a live event. It expects a creator notice with the subject `Urgent: Neon Harbor needs moderation changes`. Its second case proves an approved asset produces no email.

```bash
npm test
npm run typecheck
```

The repository owns sending-domain setup and the moderation notification boundary. Asset storage, event scheduling, and the moderator interface stay in the game backend that calls these routes.

## License

MIT

## Wiring it up for real: Game Creator Mail Pipeline

The example above is intentionally minimal. A few things to wire up for real use: The details below apply to Game Creator Mail Pipeline.

**Account & key**

**Game Creator Mail Pipeline:** One key from the [Infrai console](https://infrai.cc) (Google/GitHub sign-in, **$2 sign-up credit**) covers every capability under one wallet and one bill. Account, credit and limits: https://docs.infrai.cc.

**Game Creator Mail Pipeline: Email deliverability (required for real sending)**
- **Game Creator Mail Pipeline:** By default mail goes through a **shared** verified sender — fine for tests, but generic From + limited volume + shared reputation.
- **Game Creator Mail Pipeline:** For production, verify **your own** domain: `POST /v1/email/domain/verify` with `{"domain":"mail.yourco.com"}`, add the returned **SPF / DKIM / DMARC** DNS records, then send with `from: "you@mail.yourco.com"`.
- **Game Creator Mail Pipeline:** Use a dedicated subdomain and **warm it up** (ramp volume over days) to protect deliverability.
