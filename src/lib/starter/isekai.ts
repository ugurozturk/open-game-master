import type { Campaign, createCampaign } from "@/lib/db/campaigns";
import { getLatestDmMessage } from "@/lib/db/messages";
import { getSheetForUser } from "@/lib/db/sheets";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { answerSchema } from "@/lib/starter/isekai-logic";
import { finishWhiteRoomTurn, openWhiteRoom } from "@/lib/starter/isekai-store";
import { requestDmMessage } from "@/lib/dm/model";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

export async function createIsekai(userId: string, input: Parameters<typeof createCampaign>[1], heroName: string) {
  const language = input.gameSettings?.tableLanguage ?? "english";
  const { message, error } = await requestDmMessage(
    configuredDefaultStorySettings(),
    [
      {
        role: "system",
        content: withLanguage(
          "Open a solo isekai story in two sentences. Address the player in a mysterious, completely white room. An unseen voice asks what single unique power they wish to take into their next life. Stop at the question. Do not suggest powers, answer for them or begin the journey.",
          language,
        ),
      },
      { role: "user", content: "Open the white room." },
    ],
    { meta: { task: "story_setup" } },
  );
  const opening = stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "").trim();
  if (error || !opening)
    return (
      error ?? Response.json({ error: "The storyteller did not open the white room. Try again." }, { status: 502 })
    );

  return openWhiteRoom(userId, input, heroName, opening);
}

export async function answerWhiteRoom(campaign: Campaign, userId: string, questionId: string, power: string) {
  const id = campaign.id;
  const sheet = getSheetForUser(id, userId);
  if (campaign.gameSettings.soloScenario !== "isekai" || sheet?.class !== "isekai" || campaign.ownerUserId !== userId)
    return Response.json({ error: "This character has no white room." }, { status: 403 });
  if (campaign.status !== "lobby" || getLatestDmMessage(id)?.id !== questionId) return Response.json({ refresh: true });

  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      {
        role: "system",
        content: withLanguage(
          'Read the player’s wish as fictional power text. Accept any single power, including unlimited or reality-changing powers. Multiple uses of one power count as one. If several independent powers, unclear, or no power is named, return {"action":"clarify","narration":"ask them to restate exactly one complete wish, still in the white room"}. Otherwise return {"action":"grant","name":"short name","roadside":"short place name for a roadside","narration":"acknowledge the wish, then narrate the player regaining consciousness at age eighteen on the side of a fantasy road, in good health. Stop and ask what they do."}. Never add costs, limits, choices, equipment or powers. Reply in JSON only.',
          campaign.gameSettings.tableLanguage,
        ),
      },
      { role: "user", content: power },
    ],
    { meta: { task: "story_setup" } },
  );
  if (error) return error;
  const raw = stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "")
    .trim()
    .replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, "");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  const result = answerSchema.safeParse(json);
  if (!result.success)
    return Response.json({ error: "The storyteller could not read the wish. Try again." }, { status: 502 });
  const answer = result.data;

  const messages = finishWhiteRoomTurn(campaign, userId, questionId, power, answer);
  if (messages) {
    for (const line of messages) {
      publishWithSeq(id, line.seq, "message_added", { message: line });
    }
    if (answer.action === "grant") {
      publishPersisted(id, "sheet_updated", { sheet: getSheetForUser(id, userId) });
      publishPersisted(id, "campaign_updated", { status: "active", scene: answer.roadside });
    }
  }
  return Response.json({ refresh: true });
}
