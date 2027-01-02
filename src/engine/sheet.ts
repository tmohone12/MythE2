import { statusOf } from "./story-changes";
import type { CampaignState, CharacterStatus, HeldItem } from "./types";

export const HEALTH_STATES = ["healthy", "hurt", "badly_hurt", "incapacitated", "dead"] as const;
export type HealthState = (typeof HEALTH_STATES)[number];

export function isHealthState(value: unknown): value is HealthState {
  return typeof value === "string" && (HEALTH_STATES as readonly string[]).includes(value);
}

export function healthOf(campaign: CampaignState, entityId: string): HealthState {
  const stored = campaign.health?.[entityId];
  if (isHealthState(stored)) return stored;
  const status = statusOf(campaign, entityId);
  if (status === "dead") return "dead";
  if (status === "injured") return "hurt";
  return "healthy";
}

export function statusFromHealth(health: HealthState, current: CharacterStatus): CharacterStatus {
  if (health === "dead") return "dead";
  if (current === "missing" || current === "imprisoned") return current;
  if (health === "hurt" || health === "badly_hurt" || health === "incapacitated") return "injured";
  return "alive";
}

export function healthFromStatus(status: CharacterStatus, current: HealthState): HealthState {
  if (status === "dead") return "dead";
  if (status === "injured") return current === "badly_hurt" || current === "incapacitated" ? current : "hurt";
  if (status === "alive" && (current === "dead" || current === "hurt" || current === "badly_hurt" || current === "incapacitated")) {
    return "healthy";
  }
  return current === "dead" ? "healthy" : current;
}

export function conditionModifier(campaign: CampaignState, entityId: string): number {
  const health = healthOf(campaign, entityId);
  let modifier = health === "hurt" ? -1 : health === "badly_hurt" ? -2 : health === "incapacitated" ? -4 : 0;
  const effects = campaign.effects?.[entityId] ?? [];
  if (effects.some((item) => /\b(poison|exhaust|stun|blind)/i.test(item))) modifier -= 1;
  return modifier;
}

export function formatHealth(health: HealthState): string {
  return health.replace(/_/g, " ");
}

export function inventoryOf(campaign: CampaignState, characterId: string): HeldItem[] {
  const held = campaign.heldItems?.[characterId] ?? [];
  if (held.length) return held;
  return (campaign.inventory[characterId] ?? []).map((itemId) => ({ itemId, name: itemId, quantity: 1, equipped: false }));
}

export function formatInventory(items: HeldItem[], limit = 4): string {
  if (!items.length) return "none";
  return items.slice(0, limit).map((item) => {
    const qty = item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : "";
    const worn = item.equipped ? " (equipped)" : "";
    return `${item.name}${qty}${worn}`;
  }).join(", ");
}
