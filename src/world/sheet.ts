import { TYPE_CHARACTER, TYPE_ITEM, TYPE_PLACE } from "./builtins";
import type { FieldDef, World } from "./types";

export const CHARACTER_SHEET_FIELDS: FieldDef[] = [
  { key: "skills", label: "Skills", kind: "text" },
];

export const PLACE_TRAVEL_FIELDS: FieldDef[] = [
  { key: "travelDays", label: "Travel days", kind: "number" },
];

export const ITEM_SHEET_FIELDS: FieldDef[] = [
  { key: "properties", label: "Notable properties", kind: "text" },
];

function insertMissing(fields: FieldDef[], extras: FieldDef[]): FieldDef[] {
  const missing = extras.filter((field) => !fields.some((item) => item.key === field.key));
  return missing.length ? [...fields, ...missing.map((field) => ({ ...field }))] : fields;
}

/** Add optional sheet, travel, and item fields. Older worlds still load. */
export function ensureSheetFields(world: World): World {
  let changed = false;
  const types = world.types.map((type) => {
    if (type.id === TYPE_CHARACTER || type.designation === "character") {
      const fields = insertMissing(type.fields, CHARACTER_SHEET_FIELDS);
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    if (type.id === TYPE_PLACE || type.designation === "place") {
      const fields = insertMissing(type.fields, PLACE_TRAVEL_FIELDS);
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    if (type.id === TYPE_ITEM) {
      const fields = insertMissing(type.fields, ITEM_SHEET_FIELDS);
      if (fields !== type.fields) {
        changed = true;
        return { ...type, fields };
      }
    }
    return type;
  });
  return changed ? { ...world, types } : world;
}
