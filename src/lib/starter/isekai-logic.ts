import { z } from "zod";

export const answerSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("clarify"), narration: z.string().trim().min(1).max(1000) }),
  z.object({
    action: z.literal("grant"),
    name: z.string().trim().min(1).max(80),
    roadside: z.string().trim().min(1).max(80),
    narration: z.string().trim().min(1).max(2000),
  }),
]);

export type WhiteRoomAnswer = z.infer<typeof answerSchema>;
