import { seededRoll } from "./dice";
import { bloodlineCheckBonus, matchSkill, skillsOf, type CharacterSkill } from "./skills";
import { conditionModifier, healthOf } from "./sheet";
import type { CampaignState, EngineSnapshot } from "./types";

export const CHECK_DIFFICULTIES = ["easy", "moderate", "hard", "extreme"] as const;
export type CheckDifficulty = (typeof CHECK_DIFFICULTIES)[number];

export const CHECK_TIERS = ["critical_failure", "failure", "mixed", "success", "critical"] as const;
export type CheckTier = (typeof CHECK_TIERS)[number];

export const DIFFICULTY_TARGET: Record<CheckDifficulty, number> = {
  easy: 8,
  moderate: 12,
  hard: 16,
  extreme: 20,
};

export interface CheckRequest {
  skill: string;
  difficulty: CheckDifficulty | number;
  stakes: string;
}

export interface CheckResult {
  skill: string;
  difficulty: string;
  target: number;
  stakes: string;
  roll: number;
  modifier: number;
  total: number;
  tier: CheckTier;
  label: string;
  seed: string;
}

export function isCheckDifficulty(value: unknown): value is CheckDifficulty {
  return typeof value === "string" && (CHECK_DIFFICULTIES as readonly string[]).includes(value);
}

export function difficultyTarget(value: CheckDifficulty | number): { label: string; target: number } {
  if (typeof value === "number" && Number.isInteger(value) && value >= 5 && value <= 25) {
    const named = CHECK_DIFFICULTIES.find((item) => DIFFICULTY_TARGET[item] === value);
    return { label: named ?? `DC ${value}`, target: value };
  }
  const key = typeof value === "string" && isCheckDifficulty(value) ? value : "moderate";
  return { label: key, target: DIFFICULTY_TARGET[key] };
}

export function outcomeTier(roll: number, total: number, target: number): CheckTier {
  if (roll === 1) return "critical_failure";
  if (roll === 20 && total >= target) return "critical";
  if (total >= target + 8) return "critical";
  if (total >= target) return "success";
  if (total >= target - 3) return "mixed";
  return "failure";
}

export function formatCheckChip(result: CheckResult): string {
  const skill = result.skill || "Check";
  const difficulty = result.difficulty.replace(/^\w/, (letter) => letter.toUpperCase());
  const tier = result.tier.replace(/_/g, " ");
  const titled = tier.replace(/\b\w/g, (letter) => letter.toUpperCase());
  const mod = result.modifier >= 0 ? `+ ${result.modifier}` : `- ${Math.abs(result.modifier)}`;
  return `${skill} vs ${difficulty} (${result.target}): ${result.roll} ${mod} = ${result.total}, ${titled}`;
}

/** Stable check seed: story, turn index, and check key. Undo-then-resend cannot reroll. */
export function checkSeed(storyId: string, turnIndex: number, checkKey: string): string {
  return `${storyId}|${turnIndex}|${checkKey}`;
}

export function checkKeyOf(skill: string, difficulty: string, stakes: string, index: number): string {
  return `${skill.trim().toLowerCase()}|${difficulty.trim().toLowerCase()}|${stakes.trim().toLowerCase()}|${index}`;
}

function itemModifier(campaign: CampaignState, snapshot: EngineSnapshot, actorId: string, skillName: string): number {
  const held = campaign.heldItems?.[actorId] ?? [];
  const needle = skillName.trim().toLowerCase();
  let bonus = 0;
  for (const item of held) {
    if (!item.equipped) continue;
    const record = snapshot.entities.find((entity) => entity.id === item.itemId);
    const props = `${item.properties ?? ""} ${typeof record?.fields.properties === "string" ? record.fields.properties : ""}`.toLowerCase();
    if (needle && props.includes(needle)) bonus += 1;
  }
  return Math.min(bonus, 2);
}

export function checkModifier(
  snapshot: EngineSnapshot,
  campaign: CampaignState,
  actorId: string,
  skillName: string,
): { skill: CharacterSkill | null; modifier: number } {
  const actor = snapshot.entities.find((item) => item.id === actorId);
  const skills = skillsOf(actor, campaign.skillCatalog);
  const skill = matchSkill(skills, skillName);
  const modifier = (skill?.modifier ?? 0)
    + bloodlineCheckBonus(actor, snapshot, skill?.name ?? skillName)
    + conditionModifier(campaign, actorId)
    + itemModifier(campaign, snapshot, actorId, skill?.name ?? skillName);
  return { skill, modifier };
}

export function resolveCheck(input: {
  snapshot: EngineSnapshot;
  campaign: CampaignState;
  actorId: string;
  request: CheckRequest;
  seed: string;
  index?: number;
}): CheckResult {
  const { label, target } = difficultyTarget(input.request.difficulty);
  const { skill, modifier } = checkModifier(input.snapshot, input.campaign, input.actorId, input.request.skill);
  const checkKey = checkKeyOf(skill?.name ?? input.request.skill, label, input.request.stakes, input.index ?? 0);
  const roll = seededRoll(input.seed, 20, "check", checkKey);
  const total = roll + modifier;
  const tier = outcomeTier(roll, total, target);
  const result: CheckResult = {
    skill: skill?.name ?? (input.request.skill.trim() || "Check"),
    difficulty: label,
    target,
    stakes: input.request.stakes.trim(),
    roll,
    modifier,
    total,
    tier,
    label: "",
    seed: input.seed,
  };
  result.label = formatCheckChip(result);
  return result;
}

export function healthBlocksAction(campaign: CampaignState, actorId: string): boolean {
  const health = healthOf(campaign, actorId);
  return health === "incapacitated" || health === "dead";
}
