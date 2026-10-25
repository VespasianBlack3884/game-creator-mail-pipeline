import assert from "node:assert/strict";
import test from "node:test";
import { decideModerationNotice, moderationEventSchema } from "../src/moderation_notice.js";

test("urgent changes to an asset in a live event notify its creator", () => {
  const event = moderationEventSchema.parse({
    asset: { id: "map-47", title: "Neon Harbor", creatorEmail: "maker@example.com", kind: "map" },
    liveEvent: { id: "event-9", title: "Night Circuit", isLive: true },
    moderation: { queue: "urgent", decision: "changes_requested", note: "Replace the unlicensed music loop." }
  });

  const notice = decideModerationNotice(event);
  assert.equal(notice.shouldSend, true);
  assert.equal(notice.reason, "live_event_action_required");
  assert.equal(notice.subject, "Urgent: Neon Harbor needs moderation changes");
});

test("an approved asset leaves the moderation queue without mail", () => {
  const event = moderationEventSchema.parse({
    asset: { id: "skin-12", title: "Copper Pilot", creatorEmail: "maker@example.com", kind: "skin" },
    liveEvent: { id: "event-9", title: "Night Circuit", isLive: true },
    moderation: { queue: "standard", decision: "approved", note: "Review complete." }
  });

  assert.deepEqual(decideModerationNotice(event), { shouldSend: false, reason: "no_creator_action" });
});
