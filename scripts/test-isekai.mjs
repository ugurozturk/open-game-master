// Persisted prologue turns, including a replay after the client loses a response.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "ogm-isekai-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_SQLITE_DRIVER = "node";
register("./lib/register-alias.mjs", import.meta.url);

try {
  const { openWhiteRoom, finishWhiteRoomTurn } = await import("../src/lib/starter/isekai-store.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { getSheetForUser, patchSheet } = await import("../src/lib/db/sheets.ts");
  const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
  const { getLatestDmMessage, listAllMessages } = await import("../src/lib/db/messages.ts");
  const { createUser } = await import("../src/lib/db/users.ts");
  const { spendDowntime, downtimeProblem } = await import("../src/lib/dm/lifestyle.ts");
  const { classGrantsFor } = await import("../src/lib/characters/catalog.ts");
  const { populateFeaturesForClasses } = await import("../src/lib/srd/features.ts");
  const { earnedAsiCount } = await import("../src/lib/srd/asi.ts");
  const user = createUser("Traveler", "x");
  const campaign = openWhiteRoom(
    user.id,
    {
      title: "Test world",
      description: "",
      theme: "",
      difficulty: "normal",
      startingLevel: 1,
      maxPlayers: 1,
      gameSettings: { genre: "high_fantasy", tableLanguage: "turkish" },
    },
    "Deniz",
    "Beyaz odada bir ses soruyor. Hangi gücü istersin?",
  );
  const id = campaign.id;
  const hero = () => getSheetForUser(id, user.id);
  const question = () => getLatestDmMessage(id).id;
  const first = question();
  assert.equal(hero().appearance, "18 yaşında.");
  assert.equal(hero().class, "isekai");
  assert.equal(classGrantsFor("isekai").hitDie, 8);
  assert.equal(earnedAsiCount(20, "isekai"), 0);
  assert.deepEqual(hero().features, []);
  assert.deepEqual(hero().feats, []);
  assert.equal(hero().spellcasting, null);
  assert.equal(getCurrentLocation(id), null);

  finishWhiteRoomTurn(campaign, user.id, first, "Fly and stop time", {
    action: "clarify",
    narration: "Choose one power.",
  });
  assert.equal(getCampaignById(id).status, "lobby");
  assert.deepEqual(hero().features, []);
  const grant = { action: "grant", name: "Still time", roadside: "East Road", narration: "You wake beside the road." };
  assert.equal(finishWhiteRoomTurn(campaign, user.id, first, "Fly", grant), null);
  const current = question();
  const wish = "I can stop time for as long as I choose.";
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const db = getDatabase();
  db.exec(
    "CREATE TEMP TRIGGER interrupt_arrival BEFORE INSERT ON locations BEGIN SELECT RAISE(ABORT, 'test interruption'); END",
  );
  assert.throws(() => finishWhiteRoomTurn(campaign, user.id, current, wish, grant), /test interruption/);
  assert.deepEqual(hero().features, []);
  assert.equal(question(), current);
  assert.equal(getCampaignById(id).status, "lobby");
  db.exec("DROP TRIGGER interrupt_arrival");
  assert.equal(finishWhiteRoomTurn(campaign, user.id, current, wish, grant)?.length, 2);
  assert.equal(finishWhiteRoomTurn(campaign, user.id, current, wish, grant), null);
  assert.equal(getCampaignById(id).status, "active");
  assert.equal(getCurrentLocation(id).name, grant.roadside);
  assert.equal(listAllMessages(id).filter((line) => line.content === grant.narration).length, 1);
  assert.equal(hero().currentHp, hero().maxHp);
  const firstPower = { name: grant.name, source: "story", powerOrigin: "white_room", powerText: wish };
  assert.deepEqual(hero().features, [firstPower]);
  assert.deepEqual(populateFeaturesForClasses(hero().features, [{ id: "isekai", subclass: "", level: 20 }], "human"), [
    firstPower,
  ]);

  const { buildLevelUp } = await import("../src/lib/srd/level-up.ts");
  const advancement = buildLevelUp(
    { ...hero(), xp: 300 },
    {},
    {
      classOf: classGrantsFor,
      hpMethod: "average",
      multiclassAllowed: false,
      racialCantrips: 0,
      spellOf: () => null,
      featOf: () => null,
      subclassOffered: () => false,
      rollDie: () => 1,
    },
  );
  assert.ok(advancement.patch, advancement.error);
  assert.ok(advancement.hpGained > 0);
  assert.deepEqual(advancement.patch.features, [firstPower]);
  patchSheet(hero().id, { gold: 250 });
  const training = { characterId: hero().id, activity: "training", subject: "Read forgotten scripts", kind: "power" };
  assert.equal(downtimeProblem(campaign, hero(), training), null);
  spendDowntime(campaign, "", training, 249);
  assert.deepEqual(hero().features, [firstPower]);
  spendDowntime(campaign, "", training, 1);
  assert.deepEqual(hero().features, [
    firstPower,
    { name: training.subject, powerText: training.subject, source: "story", powerOrigin: "training" },
  ]);
  assert.ok(downtimeProblem(campaign, hero(), training));
  console.log("Isekai opening, replay, progression and training checks passed");
} finally {
  removeTempDir(dir);
}
