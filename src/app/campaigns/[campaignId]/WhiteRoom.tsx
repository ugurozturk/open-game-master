"use client";

import { useState, type FormEvent } from "react";
import { useT } from "@/lib/locale";
import type { CampaignMessage } from "@/lib/db/messages";

export function WhiteRoom({
  campaignId,
  messages,
  refresh,
}: {
  campaignId: string;
  messages: CampaignMessage[];
  refresh: () => void;
}) {
  const t = useT();
  const [power, setPower] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const question = messages.filter((line) => line.authorType === "dm").at(-1);

  async function answer(event: FormEvent) {
    event.preventDefault();
    if (!question || busy || !power.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/isekai`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: question.id, power: power.trim() }),
      });
      if (!response.ok) throw new Error();
      await refresh();
      setPower("");
    } catch {
      setError(t("Your wish could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-stone-50 p-6 text-stone-900">
      <form onSubmit={answer} className="w-full max-w-xl space-y-5">
        <h1 className="font-serif text-3xl">{t("White room")}</h1>
        <p className="whitespace-pre-line text-lg">{question?.content}</p>
        <label className="block">
          {t("Your unique power")}
          <textarea
            className="mt-2 block w-full rounded border border-stone-400 bg-white p-3"
            rows={4}
            value={power}
            onChange={(event) => setPower(event.target.value)}
            maxLength={2000}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button
          className="rounded bg-stone-900 px-4 py-2 text-white disabled:opacity-50"
          disabled={!question || !power.trim() || busy}
        >
          {busy ? t("Waiting for the storyteller…") : t("Speak your wish")}
        </button>
      </form>
    </main>
  );
}
