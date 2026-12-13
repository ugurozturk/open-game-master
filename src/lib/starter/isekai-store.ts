import {
  allocateSeq,
  createCampaign,
  getCampaignById,
  latestSeq,
  setCampaignScene,
  setCampaignStatus,
  setMemberActiveCharacter,
  setMemberReady,
  type Campaign,
} from "@/lib/db/campaigns";
import { ensureOpenChapter } from "@/lib/db/chapters";
import { getDatabase } from "@/lib/db/core";
import { upsertCurrentLocation } from "@/lib/db/locations";
import { getLatestDmMessage, insertCampaignMessage } from "@/lib/db/messages";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { createSheet, getSheetForUser, patchSheet } from "@/lib/db/sheets";
import { captureBoundarySnapshot } from "@/lib/db/snapshots";
import { createSheetSchema } from "@/lib/schemas/sheet";
import type { WhiteRoomAnswer } from "@/lib/starter/isekai-logic";

function narrate(campaignId: string, content: string) {
  return insertCampaignMessage({ campaignId, seq: allocateSeq(campaignId), authorType: "dm", content, speech: [] });
}

export function openWhiteRoom(
  userId: string,
  input: Parameters<typeof createCampaign>[1],
  heroName: string,
  opening: string,
) {
  const language = input.gameSettings?.tableLanguage;
  return getDatabase().transaction(() => {
    const campaign = createCampaign(userId, {
      ...input,
      startingLevel: 1,
      gameSettings: {
        ...input.gameSettings,
        soloScenario: "isekai",
        dmMode: "ai",
        aiStorySetup: false,
        multiclassingEnabled: false,
        multiCharacter: "off",
        midGameJoinOpen: false,
      },
    });
    const sheet = createSheet(
      campaign.id,
      userId,
      1,
      createSheetSchema.parse({
        name: heroName,
        class: "isekai",
        race: "human",
        appearance: language === "turkish" ? "18 yaşında." : "18 years old.",
        abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        maxHp: 8,
        ac: 10,
        acOverride: false,
        hitDice: { die: "d8", total: 1, spent: 0 },
        proficiencies: { saves: [], skills: [], armor: [], weapons: [], tools: [], languages: ["Common"] },
      }),
    );
    setMemberActiveCharacter(campaign.id, userId, sheet.id);
    narrate(campaign.id, opening);
    return campaign;
  })();
}

export function finishWhiteRoomTurn(
  campaign: Campaign,
  userId: string,
  questionId: string,
  power: string,
  answer: WhiteRoomAnswer,
) {
  const id = campaign.id;
  return getDatabase().transaction(() => {
    // A second tab can finish the same question while the model is answering.
    if (getCampaignById(id)?.status !== "lobby" || getLatestDmMessage(id)?.id !== questionId) return null;
    const sheet = getSheetForUser(id, userId);
    if (sheet?.class !== "isekai" || campaign.ownerUserId !== userId) throw new Error("Missing Isekai character.");
    const reply = insertCampaignMessage({
      campaignId: id,
      seq: allocateSeq(id),
      authorType: "player",
      userId,
      characterId: sheet.id,
      content: power,
    });
    if (answer.action === "grant") {
      if (
        !patchSheet(sheet.id, {
          features: [{ name: answer.name, source: "story", powerOrigin: "white_room", powerText: power }],
        })
      )
        throw new Error("Missing Isekai character.");
      const place = upsertCurrentLocation({ campaignId: id, name: answer.roadside });
      placeArrival(id, { locationId: place.id, fromId: null, newIds: [place.id] });
      setCampaignScene(id, answer.roadside);
      setMemberReady(id, userId, true);
      setCampaignStatus(id, "active");
    }
    const narration = narrate(id, answer.narration);
    if (answer.action === "grant") {
      const chapter = ensureOpenChapter(id);
      captureBoundarySnapshot(id, chapter.index, latestSeq(id));
    }
    return [reply, narration];
  })();
}
