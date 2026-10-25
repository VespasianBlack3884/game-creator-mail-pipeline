import { z } from "zod";

export const moderationEventSchema = z.object({
  asset: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    creatorEmail: z.string().email(),
    kind: z.enum(["skin", "map", "voice_pack"])
  }),
  liveEvent: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    isLive: z.boolean()
  }),
  moderation: z.object({
    queue: z.enum(["standard", "urgent"]),
    decision: z.enum(["approved", "changes_requested", "rejected"]),
    note: z.string().min(1)
  })
});

export type ModerationEvent = z.infer<typeof moderationEventSchema>;

export type ModerationNotice = {
  shouldSend: boolean;
  reason: "live_event_action_required" | "no_creator_action";
  subject?: string;
  html?: string;
};

export function decideModerationNotice(event: ModerationEvent): ModerationNotice {
  const needsCreatorAction = event.moderation.decision !== "approved";
  if (!event.liveEvent.isLive || !needsCreatorAction) {
    return { shouldSend: false, reason: "no_creator_action" };
  }

  const urgency = event.moderation.queue === "urgent" ? "Urgent: " : "";
  return {
    shouldSend: true,
    reason: "live_event_action_required",
    subject: `${urgency}${event.asset.title} needs moderation changes`,
    html: `<h1>${event.asset.title}</h1><p>${event.moderation.note}</p><p>Live event: ${event.liveEvent.title}</p>`
  };
}
