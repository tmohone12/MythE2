export const FIELD_KINDS = [
  "text",
  "longtext",
  "number",
  "reference",
  "referenceList",
] as const;

export type FieldKind = (typeof FIELD_KINDS)[number];

export const DESIGNATIONS = ["character", "place", "definition"] as const;

export type Designation = (typeof DESIGNATIONS)[number];

export type FieldRole = "bio" | "appearance" | "explanation";

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  /** Target file type id for reference fields. */
  targetTypeId?: string;
  /** How player pages treat this field. */
  role?: FieldRole;
}

export interface FileType {
  id: string;
  slug: string;
  name: string;
  builtIn: boolean;
  designation: Designation | null;
  fields: FieldDef[];
}

export type FieldValue = string | number | string[] | null;

export type FieldValues = Record<string, FieldValue>;

export interface WorldFile {
  id: string;
  slug: string;
  typeId: string;
  name: string;
  values: FieldValues;
}

export interface World {
  id: string;
  name: string;
  summary: string;
  types: FileType[];
  files: WorldFile[];
}

export interface ResolvedRef {
  id: string;
  slug: string;
  name: string;
  typeId: string;
  typeName: string;
  explanation: string;
  href: string;
}

export interface InlineDefinition {
  fieldKey: string;
  fieldLabel: string;
  files: ResolvedRef[];
}

export interface LinkedFiles {
  fieldKey: string;
  fieldLabel: string;
  files: ResolvedRef[];
}

export interface CharacterPageModel {
  id: string;
  slug: string;
  name: string;
  bio: string;
  appearance: string;
  definitions: InlineDefinition[];
  links: LinkedFiles[];
}

export interface FilePageModel {
  id: string;
  slug: string;
  name: string;
  typeName: string;
  designation: Designation | null;
  explanation: string;
  body: { label: string; text: string }[];
  definitions: InlineDefinition[];
  links: LinkedFiles[];
  referencedBy: { slug: string; name: string; typeName: string; href: string }[];
}
