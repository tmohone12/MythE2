import { BLOODLINE_TYPE, CHARACTER_LINEAGE_FIELDS } from "./bloodline";
import { FACTION_TYPE } from "./factions";
import type { FileType } from "./types";

export const TYPE_CHARACTER = "type-character";
export const TYPE_RACE = "type-race";
export const TYPE_CULTURE = "type-culture";
export const TYPE_GOD = "type-god";
export const TYPE_PLACE = "type-place";
export const TYPE_ITEM = "type-item";
export { TYPE_BLOODLINE } from "./bloodline";
export { TYPE_FACTION } from "./factions";

export const BUILTIN_TYPES: FileType[] = [
  {
    id: TYPE_CHARACTER,
    slug: "character",
    name: "Character",
    builtIn: true,
    designation: "character",
    fields: [
      { key: "inventory", label: "Inventory", kind: "referenceList", targetTypeId: TYPE_ITEM },
      { key: "bio", label: "Bio", kind: "longtext", role: "bio", required: true },
      {
        key: "appearance",
        label: "Appearance",
        kind: "longtext",
        role: "appearance",
        required: true,
      },
      { key: "age", label: "Age", kind: "text" },
      { key: "build", label: "Build", kind: "text" },
      { key: "face", label: "Face", kind: "text" },
      { key: "hair", label: "Hair", kind: "text" },
      { key: "eyes", label: "Eyes", kind: "text" },
      { key: "skin", label: "Skin", kind: "text" },
      { key: "clothing", label: "Clothing", kind: "text" },
      { key: "marks", label: "Distinguishing marks", kind: "text" },
      {
        key: "race",
        label: "Race",
        kind: "reference",
        targetTypeId: TYPE_RACE,
        required: true,
      },
      {
        key: "culture",
        label: "Culture",
        kind: "reference",
        targetTypeId: TYPE_CULTURE,
        required: true,
      },
      ...CHARACTER_LINEAGE_FIELDS,
      {
        key: "gods",
        label: "Gods",
        kind: "referenceList",
        targetTypeId: TYPE_GOD,
      },
      {
        key: "home",
        label: "Home",
        kind: "reference",
        targetTypeId: TYPE_PLACE,
      },
      { key: "skills", label: "Skills", kind: "text" },
      { key: "persona", label: "Persona", kind: "longtext" },
      { key: "voice", label: "Voice and speech", kind: "longtext" },
      { key: "motives", label: "Motives and long-term goals", kind: "longtext" },
      { key: "fears", label: "Fears and flaws", kind: "longtext" },
      { key: "values", label: "Values and lines", kind: "longtext" },
      { key: "secrets", label: "Secrets", kind: "longtext" },
      { key: "mood", label: "Mood", kind: "text" },
      { key: "currentGoal", label: "Current goal", kind: "longtext" },
      { key: "disposition", label: "Disposition", kind: "longtext" },
      { key: "knowledgeBounds", label: "Knowledge boundaries", kind: "longtext" },
      { key: "offscreenGoal", label: "Off-screen goal", kind: "text" },
    ],
  },
  {
    id: TYPE_RACE,
    slug: "race",
    name: "Race",
    builtIn: true,
    designation: "definition",
    fields: [
      {
        key: "explanation",
        label: "Explanation",
        kind: "longtext",
        role: "explanation",
        required: true,
      },
      { key: "summary", label: "Summary", kind: "longtext" },
    ],
  },
  BLOODLINE_TYPE,
  {
    id: TYPE_CULTURE,
    slug: "culture",
    name: "Culture",
    builtIn: true,
    designation: "definition",
    fields: [
      {
        key: "explanation",
        label: "Explanation",
        kind: "longtext",
        role: "explanation",
        required: true,
      },
      { key: "summary", label: "Summary", kind: "longtext" },
    ],
  },
  {
    id: TYPE_GOD,
    slug: "god",
    name: "God",
    builtIn: true,
    designation: "definition",
    fields: [
      {
        key: "explanation",
        label: "Explanation",
        kind: "longtext",
        role: "explanation",
        required: true,
      },
      { key: "domain", label: "Domain", kind: "text" },
      { key: "summary", label: "Summary", kind: "longtext" },
    ],
  },
  {
    id: TYPE_PLACE,
    slug: "place",
    name: "Place",
    builtIn: true,
    designation: "place",
    fields: [
      {
        key: "explanation",
        label: "Description",
        kind: "longtext",
        role: "explanation",
        required: true,
      },
      {
        key: "parent",
        label: "Within",
        kind: "reference",
        targetTypeId: TYPE_PLACE,
      },
      { key: "kind", label: "Kind", kind: "text" },
      { key: "travelDays", label: "Travel days", kind: "number" },
      { key: "summary", label: "Summary", kind: "longtext" },
    ],
  },
  {
    id: TYPE_ITEM,
    slug: "item",
    name: "Item",
    builtIn: true,
    designation: null,
    fields: [
      {
        key: "explanation",
        label: "Description",
        kind: "longtext",
        role: "explanation",
        required: true,
      },
      { key: "summary", label: "Summary", kind: "longtext" },
      { key: "properties", label: "Notable properties", kind: "text" },
    ],
  },
  FACTION_TYPE,
];