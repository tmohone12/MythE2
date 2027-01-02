import type { CampaignState, Entity, EngineSnapshot } from "./types";

export const DEFAULT_SKILLS = ["Athletics", "Stealth", "Persuasion", "Insight", "Lore", "Craft"] as const;

export const SKILL_LEVELS = [
  { id: "novice", label: "Novice", modifier: 0 },
  { id: "trained", label: "Trained", modifier: 2 },
  { id: "expert", label: "Expert", modifier: 5 },
  { id: "master", label: "Master", modifier: 8 },
] as const;

export type SkillLevel = (typeof SKILL_LEVELS)[number]["id"];

export interface CharacterSkill {
  name: string;
  level: SkillLevel;
  modifier: number;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isSkillLevel(value: string): value is SkillLevel {
  return SKILL_LEVELS.some((level) => level.id === value);
}

export function skillModifier(level: SkillLevel): number {
  return SKILL_LEVELS.find((item) => item.id === level)?.modifier ?? 0;
}

/** Parse "Athletics 2, Stealth trained" or "Athletics: trained". Missing skills stay at 0. */
export function parseSkills(raw: unknown, catalog: readonly string[] = DEFAULT_SKILLS): CharacterSkill[] {
  const source = text(raw);
  const names = catalog.length ? catalog : DEFAULT_SKILLS;
  const found = new Map<string, CharacterSkill>();
  if (source) {
    for (const part of source.split(/[;,]/)) {
      const piece = part.trim();
      if (!piece) continue;
      const match = /^(.+?)(?:\s*[:=]?\s+)(-?\d+|novice|trained|expert|master)$/i.exec(piece)
        ?? /^(.+)$/.exec(piece);
      if (!match) continue;
      const name = match[1].trim();
      const token = (match[2] ?? "trained").toLowerCase();
      const level: SkillLevel = isSkillLevel(token)
        ? token
        : Number(token) >= 8 ? "master"
          : Number(token) >= 5 ? "expert"
            : Number(token) >= 2 ? "trained"
              : "novice";
      const modifier = /^-?\d+$/.test(token) ? Number(token) : skillModifier(level);
      found.set(name.toLowerCase(), { name, level, modifier });
    }
  }
  return names.map((name) => found.get(name.toLowerCase()) ?? { name, level: "novice" as const, modifier: 0 });
}

export function skillsOf(entity: Entity | undefined, catalog?: readonly string[]): CharacterSkill[] {
  return parseSkills(entity?.fields.skills, catalog);
}

export function matchSkill(skills: CharacterSkill[], query: string): CharacterSkill | null {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return null;
  return skills.find((skill) => skill.name.toLowerCase() === wanted)
    ?? skills.find((skill) => skill.name.toLowerCase().includes(wanted) || wanted.includes(skill.name.toLowerCase()))
    ?? null;
}

export function skillCatalog(snapshot: EngineSnapshot, campaign?: CampaignState): string[] {
  const listed = campaign?.skillCatalog?.filter((item) => item.trim()) ?? [];
  if (listed.length) return listed.slice(0, 8);
  const fromWorld = snapshot.entities
    .filter((entity) => snapshot.types.find((type) => type.id === entity.typeId)?.designation === "character")
    .flatMap((entity) => parseSkills(entity.fields.skills).filter((skill) => skill.modifier !== 0 || text(entity.fields.skills)).map((skill) => skill.name));
  return Array.from(new Set([...DEFAULT_SKILLS, ...fromWorld])).slice(0, 8);
}

export function formatSkills(skills: CharacterSkill[], limit = 4): string {
  const ranked = skills.slice().sort((left, right) => right.modifier - left.modifier || left.name.localeCompare(right.name));
  const notable = ranked.filter((skill) => skill.modifier > 0).slice(0, limit);
  const shown = notable.length ? notable : ranked.slice(0, Math.min(3, limit));
  return shown.map((skill) => `${skill.name} ${skill.modifier >= 0 ? "+" : ""}${skill.modifier}`).join(", ");
}

export function bloodlineCheckBonus(entity: Entity | undefined, snapshot: EngineSnapshot, skillName: string): number {
  if (!entity) return 0;
  const ids = Array.isArray(entity.fields.bloodlines) ? entity.fields.bloodlines : [];
  const needle = skillName.trim().toLowerCase();
  let bonus = 0;
  for (const id of ids) {
    const bloodline = snapshot.entities.find((item) => item.id === id);
    const affinities = text(bloodline?.fields.affinities).toLowerCase();
    if (!affinities) continue;
    if (needle && affinities.includes(needle)) bonus += 1;
    else if (/\b(dragon|fire|heat)\b/.test(affinities) && /\b(lore|athletics|craft)\b/.test(needle)) bonus += 1;
  }
  return Math.min(bonus, 2);
}
