import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { answerWhiteRoom } from "@/lib/starter/isekai";

export const runtime = "nodejs";

const wishSchema = z.object({ questionId: z.string().uuid(), power: z.string().trim().min(1).max(2000) });

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) return context;
  const wish = wishSchema.safeParse(await request.json().catch(() => null));
  if (!wish.success) return Response.json({ error: "Describe your power in 1–2000 characters." }, { status: 400 });
  return answerWhiteRoom(context.campaign, context.user.id, wish.data.questionId, wish.data.power);
}
