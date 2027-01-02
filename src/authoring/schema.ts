import { MAX_WORLD_FILES, MAX_WORLD_TYPES } from "@/world/limits";
import { DESIGNATIONS, FIELD_KINDS } from "@/world/types";
import { FACTION_TYPE_ID, STORY_SPEC_VERSION } from "./types";

const idSchema = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  pattern: "^[A-Za-z0-9_][A-Za-z0-9._-]*$",
  description: "Stable vault id. Letters, digits, underscore, dot, and hyphen only.",
} as const;

const fieldValueSchema = {
  description: "Matches FieldValue: text, a number, a list of ids, or null.",
  anyOf: [
    { type: "string" },
    { type: "number" },
    { type: "array", items: { type: "string" } },
    { type: "null" },
  ],
} as const;

export const STORY_JSON_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://mythe2.local/story.schema.json",
  title: "MythE2 story package",
  description:
    "Versioned authoring document that maps 1:1 onto vault records. world is the engine World type. narratorInstructions is gm/instructions.md. story is world/story.json.",
  type: "object",
  additionalProperties: false,
  required: ["specVersion", "world", "narratorInstructions", "story"],
  properties: {
    specVersion: { const: STORY_SPEC_VERSION },
    narratorInstructions: {
      type: "string",
      minLength: 1,
      maxLength: 32000,
      description: "Written to gm/instructions.md and read on every turn.",
    },
    world: { $ref: "#/$defs/World" },
    story: { $ref: "#/$defs/StoryManifest" },
  },
  $defs: {
    FieldKind: { type: "string", enum: [...FIELD_KINDS] },
    Designation: {
      anyOf: [{ type: "string", enum: [...DESIGNATIONS] }, { type: "null" }],
    },
    FieldDef: {
      type: "object",
      additionalProperties: false,
      required: ["key", "label", "kind"],
      properties: {
        key: idSchema,
        label: { type: "string", minLength: 1 },
        kind: { $ref: "#/$defs/FieldKind" },
        required: { type: "boolean" },
        targetTypeId: { type: "string", minLength: 1 },
        role: { type: "string", enum: ["bio", "appearance", "explanation"] },
      },
    },
    FileType: {
      type: "object",
      additionalProperties: false,
      required: ["id", "slug", "name", "builtIn", "designation", "fields"],
      properties: {
        id: idSchema,
        slug: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1 },
        builtIn: { type: "boolean" },
        designation: { $ref: "#/$defs/Designation" },
        fields: { type: "array", minItems: 1, items: { $ref: "#/$defs/FieldDef" } },
      },
    },
    WorldFile: {
      type: "object",
      additionalProperties: false,
      required: ["id", "slug", "typeId", "name", "values"],
      properties: {
        id: idSchema,
        slug: { type: "string", minLength: 1 },
        typeId: idSchema,
        name: { type: "string", minLength: 1 },
        values: {
          type: "object",
          additionalProperties: fieldValueSchema,
          description: "Field values keyed by FieldDef.key. Long text is stored as Markdown in the vault.",
        },
      },
    },
    World: {
      type: "object",
      additionalProperties: false,
      required: ["id", "name", "summary", "types", "files"],
      description: "The engine World type. Places, cultures, bloodlines, religions, characters, and custom types live here as typed files with stable ids.",
      properties: {
        id: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1 },
        summary: { type: "string", description: "World lore summary. Also written to world/summary.md." },
        types: { type: "array", maxItems: MAX_WORLD_TYPES, items: { $ref: "#/$defs/FileType" } },
        files: { type: "array", maxItems: MAX_WORLD_FILES, items: { $ref: "#/$defs/WorldFile" } },
      },
    },
    StoryKnowledge: {
      type: "object",
      additionalProperties: false,
      required: ["id", "holderId", "subjectId", "statement", "believedTrue", "visibility"],
      description: "A KnowledgeRecord without campaignId. campaignId is assigned when a campaign starts. Belief may disagree with truth.",
      properties: {
        id: idSchema,
        holderId: idSchema,
        subjectId: { anyOf: [idSchema, { type: "null" }] },
        statement: { type: "string", minLength: 1 },
        believedTrue: { type: "boolean" },
        visibility: { type: "string", enum: ["holder", "public"] },
      },
    },
    StoryStart: {
      type: "object",
      additionalProperties: false,
      required: ["playerCharacterId", "locationId", "timeLabel", "participantIds", "knowledge"],
      properties: {
        playerCharacterId: idSchema,
        locationId: { anyOf: [idSchema, { type: "null" }] },
        timeLabel: { type: "string", minLength: 1 },
        participantIds: { type: "array", items: idSchema },
        knowledge: { type: "array", items: { $ref: "#/$defs/StoryKnowledge" } },
        threads: { type: "array", items: { $ref: "#/$defs/StoryThreadStart" } },
        promises: { type: "array", items: { $ref: "#/$defs/StoryPromiseStart" } },
      },
    },
    StoryThreadStart: {
      type: "object",
      additionalProperties: false,
      required: ["id", "title", "kind", "summary"],
      properties: {
        id: idSchema,
        title: { type: "string", minLength: 1 },
        kind: { type: "string", enum: ["quest", "mystery", "goal", "other"] },
        summary: { type: "string", minLength: 1 },
        characterIds: { type: "array", items: idSchema },
        placeId: { anyOf: [idSchema, { type: "null" }] },
      },
    },
    StoryPromiseStart: {
      type: "object",
      additionalProperties: false,
      required: ["id", "fromId", "toId", "what"],
      properties: {
        id: idSchema,
        fromId: idSchema,
        toId: idSchema,
        what: { type: "string", minLength: 1 },
        dueLabel: { type: "string" },
        dueDay: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] },
      },
    },
    StoryPrinciple: {
      type: "object",
      additionalProperties: false,
      required: ["id", "text"],
      properties: {
        id: idSchema,
        text: { type: "string", minLength: 1 },
      },
    },
    StorySituationalRule: {
      type: "object",
      additionalProperties: false,
      required: ["id", "when", "instruction"],
      properties: {
        id: idSchema,
        when: { type: "string", minLength: 1 },
        instruction: { type: "string", minLength: 1 },
      },
    },
    StoryRules: {
      type: "object",
      additionalProperties: false,
      required: ["principles", "situational"],
      description: "Always-on principles and situational instructions. Exact mechanics such as travel, payment, and dice stay in engine code.",
      properties: {
        principles: { type: "array", items: { $ref: "#/$defs/StoryPrinciple" } },
        situational: { type: "array", items: { $ref: "#/$defs/StorySituationalRule" } },
      },
    },
    ArtDirection: {
      type: "object",
      additionalProperties: false,
      required: ["preset", "custom", "avoid"],
      description: "Overall painted look for portraits and scene images. Default preset is painted-classic.",
      properties: {
        preset: {
          type: "string",
          enum: ["painted-classic", "ink-and-gold", "illuminated-manuscript", "quiet-realism", "custom"],
        },
        custom: { type: "string", description: "Extra art direction text. Required in spirit when preset is custom." },
        avoid: { type: "string", description: "Negative prompt: things the image should not include." },
      },
    },
    StoryManifest: {
      type: "object",
      additionalProperties: false,
      required: ["specVersion", "premise", "tone", "genre", "rules", "factionIds", "start"],
      properties: {
        specVersion: { const: STORY_SPEC_VERSION },
        premise: { type: "string" },
        tone: { type: "string" },
        genre: { type: "string" },
        pov: { type: "string", description: "Narration point of view, such as second person from the player character." },
        tense: { type: "string", description: "Narration tense, such as present or past." },
        contentStyle: { type: "string", description: "How graphic, intimate, or restrained the prose should be." },
        rules: { $ref: "#/$defs/StoryRules" },
        factionIds: {
          type: "array",
          items: idSchema,
          description: `IDs of world files that represent factions. Reserved type id ${FACTION_TYPE_ID}.`,
        },
        artDirection: { $ref: "#/$defs/ArtDirection" },
        skills: { type: "array", items: { type: "string" }, description: "Optional skill names. Older packages use Athletics, Stealth, Persuasion, Insight, Lore, and Craft." },
        checksEnabled: { type: "boolean", description: "When false, ability checks are skipped. Older packages leave checks on." },
        eventTemplates: {
          type: "array",
          description: "Optional event templates with conditions, cooldowns, and weights. Older packages omit this.",
          items: {
            type: "object",
            additionalProperties: true,
            required: ["id", "summary"],
            properties: {
              id: idSchema,
              kind: { type: "string" },
              summary: { type: "string" },
              factionIds: { type: "array", items: idSchema },
              placeId: { anyOf: [idSchema, { type: "null" }] },
              cooldownMinutes: { type: "number" },
              weight: { type: "number" },
              secret: { type: "boolean" },
              conditions: { type: "object" },
            },
          },
        },
        offscreenNpcGoals: {
          type: "array",
          description: "Optional off-screen NPC goals such as move:place-id or work:project-id.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["characterId", "goal"],
            properties: {
              characterId: idSchema,
              goal: { type: "string" },
            },
          },
        },
        start: { $ref: "#/$defs/StoryStart" },
      },
    },
  },
} as const;

export function storySchemaJson(): string {
  return `${JSON.stringify(STORY_JSON_SCHEMA, null, 2)}\n`;
}
