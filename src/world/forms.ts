import type { FieldDef, FieldValues, FileType } from "@/world/types";
import type { TypeFieldInput } from "@/world/ops";
import { DESIGNATIONS, FIELD_KINDS, type Designation } from "@/world/types";

export function valuesFromForm(type: FileType, formData: FormData): FieldValues {
  const values: FieldValues = {};
  for (const field of type.fields) {
    values[field.key] = readField(field, formData);
  }
  return values;
}

function readField(field: FieldDef, formData: FormData): FieldValues[string] {
  if (field.kind === "referenceList") {
    return formData.getAll(field.key).map(String).filter(Boolean);
  }
  const raw = formData.get(field.key);
  if (field.kind === "number") {
    const text = typeof raw === "string" ? raw.trim() : "";
    return text === "" ? null : Number(text);
  }
  if (field.kind === "reference") {
    const text = typeof raw === "string" ? raw.trim() : "";
    return text === "" ? null : text;
  }
  return typeof raw === "string" ? raw : "";
}

export function typeDraftFromForm(formData: FormData): {
  name: string;
  designation: Designation | null;
  fields: TypeFieldInput[];
} {
  const name = String(formData.get("name") ?? "");
  const designationRaw = String(formData.get("designation") ?? "");
  const designation = DESIGNATIONS.includes(designationRaw as Designation)
    ? (designationRaw as Designation)
    : null;
  const labels = formData.getAll("fieldLabel").map(String);
  const kinds = formData.getAll("fieldKind").map(String);
  const targets = formData.getAll("fieldTarget").map(String);
  const required = formData.getAll("fieldRequired").map(String);
  const keys = formData.getAll("fieldKey").map(String);
  const roles = formData.getAll("fieldRole").map(String);
  const fields: TypeFieldInput[] = labels.map((label, index) => {
    const kind = FIELD_KINDS.includes(kinds[index] as FieldDef["kind"])
      ? (kinds[index] as FieldDef["kind"])
      : "text";
    const role = roles[index];
    return {
      key: keys[index] || undefined,
      label,
      kind,
      required: required[index] === "yes",
      targetTypeId: targets[index] || undefined,
      role: role === "bio" || role === "appearance" || role === "explanation" ? role : undefined,
    };
  });
  return { name, designation, fields };
}
