import type { DirectorDecision, EventCandidate } from "@/engine/types";
import { constrainDecision, fallbackDecision } from "@/engine/world-clock";
import {
  chosenProvider,
  liveTarget,
  mergeKeys,
  resolveProvider,
  streamProviderReply,
  type ChatTurn,
  type NarratorKeys,
} from "./providers";

export interface DirectorInput {
  shortlist: EventCandidate[];
  arcText?: string;
  provider?: string;
  keys?: Partial<NarratorKeys>;
  generate?: (chat: ChatTurn[]) => Promise<string>;
}

function storedKeys(keys: Partial<NarratorKeys> | undefined): NarratorKeys {
  return {
    openai: keys?.openai?.trim() ?? "",
    xai: keys?.xai?.trim() ?? "",
    compatible: keys?.compatible?.trim() ?? "",
    anthropic: keys?.anthropic?.trim() ?? "",
    google: keys?.google?.trim() ?? "",
  };
}

function parseDecision(raw: string, shortlist: EventCandidate[]): DirectorDecision | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as {
      candidateIds?: unknown;
      flavor?: unknown;
      why?: unknown;
    };
    if (!Array.isArray(parsed.candidateIds) || !parsed.candidateIds.every((id) => typeof id === "string")) return null;
    const flavor: Record<string, string> = {};
    if (parsed.flavor && typeof parsed.flavor === "object" && !Array.isArray(parsed.flavor)) {
      for (const [key, value] of Object.entries(parsed.flavor as Record<string, unknown>)) {
        if (typeof value === "string") flavor[key] = value;
      }
    }
    return constrainDecision(shortlist, {
      candidateIds: parsed.candidateIds,
      flavor,
      why: typeof parsed.why === "string" ? parsed.why : "The director chose from the shortlist.",
      source: "model",
    });
  } catch {
    return null;
  }
}

export async function directPlot(input: DirectorInput): Promise<DirectorDecision> {
  const shortlist = input.shortlist.filter((item) => item.allowed);
  if (shortlist.length === 0) {
    return { candidateIds: [], flavor: {}, why: "The shortlist was empty.", source: "none" };
  }

  const keys = mergeKeys(storedKeys(input.keys));
  const requested = chosenProvider(input.provider);
  const active = resolveProvider(requested, keys);
  const standin = fallbackDecision(shortlist, input.arcText ?? "");
  if (!input.generate && active === "standin") {
    return { ...standin, source: "standin", why: "The stand-in director chose from the shortlist." };
  }

  const messages: ChatTurn[] = [
    {
      role: "system",
      content: [
        "You are the plot director. Choose at most two candidate ids from the shortlist.",
        "Favor the current story arc when a candidate clearly belongs to it.",
        "Return only JSON: {\"candidateIds\":[\"...\"],\"flavor\":{\"id\":\"short flavor\"},\"why\":\"reason\"}.",
        "Never invent a candidate that is not listed. Never write world state.",
      ].join(" "),
    },
    {
      role: "user",
      content: JSON.stringify({
        arc: input.arcText ?? "",
        shortlist: shortlist.map((item) => ({
          id: item.id,
          kind: item.kind,
          summary: item.summary,
          factions: item.factionIds,
          placeId: item.placeId,
        })),
      }),
    },
  ];

  try {
    let text = "";
    if (input.generate) {
      text = await input.generate(messages);
    } else {
      if (active === "standin") throw new Error("standin");
      const target = liveTarget(active, keys);
      for await (const chunk of streamProviderReply(target.provider, target.key, messages, target)) {
        text += chunk;
        if (text.length > 2000) break;
      }
    }
    const parsed = parseDecision(text, shortlist);
    if (!parsed || parsed.candidateIds.length === 0) return { ...standin, source: "fallback", why: "The director reply was unusable, so the fallback picked from the shortlist." };
    return parsed;
  } catch {
    return { ...standin, source: "fallback", why: "The director failed, so the fallback picked from the shortlist." };
  }
}
