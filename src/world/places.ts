import { TYPE_PLACE } from "./builtins";
import { getFile, getType } from "./lookup";
import type { FieldDef, World, WorldFile } from "./types";

export const PLACE_KINDS = [
  "region",
  "realm",
  "city",
  "district",
  "building",
  "room",
  "wilderness",
  "other",
] as const;

export type PlaceKind = (typeof PLACE_KINDS)[number];

export const PLACE_KIND_FIELD: FieldDef = { key: "kind", label: "Kind", kind: "text" };

export const MAX_NEARBY_PLACES = 8;
export const MAX_PLACE_PATH = 12;

export interface PlaceNode {
  id: string;
  name: string;
  parentId: string | null;
  kind: string;
}

export interface PlaceTreeNode {
  file: WorldFile;
  depth: number;
  children: PlaceTreeNode[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isPlaceKind(value: string): value is PlaceKind {
  return (PLACE_KINDS as readonly string[]).includes(value);
}

export function placeKindOf(file: { values?: { kind?: unknown }; fields?: { kind?: unknown } }): string {
  const raw = file.values?.kind ?? file.fields?.kind;
  const kind = text(raw).toLowerCase();
  return isPlaceKind(kind) ? kind : "";
}

export function parentIdOf(file: { values?: { parent?: unknown }; fields?: { parent?: unknown } }): string | null {
  const raw = file.values?.parent ?? file.fields?.parent;
  const id = text(raw);
  return id || null;
}

export function isPlaceFile(world: World, file: WorldFile): boolean {
  return getType(world, file.typeId)?.designation === "place";
}

export function placesOf(world: World): WorldFile[] {
  return world.files.filter((file) => isPlaceFile(world, file));
}

function insertMissing(fields: FieldDef[], extras: FieldDef[], afterKey?: string): FieldDef[] {
  const missing = extras.filter((field) => !fields.some((item) => item.key === field.key));
  if (missing.length === 0) return fields;
  const next = fields.slice();
  const index = afterKey ? next.findIndex((field) => field.key === afterKey) : -1;
  next.splice(index >= 0 ? index + 1 : next.length, 0, ...missing.map((field) => ({ ...field })));
  return next;
}

/** Add the optional place kind field. Older worlds without it still load. */
export function ensurePlaceFields(world: World): World {
  let changed = false;
  const types = world.types.map((type) => {
    if (type.id !== TYPE_PLACE && type.designation !== "place") return type;
    const fields = insertMissing(type.fields, [PLACE_KIND_FIELD], "parent");
    if (fields === type.fields) return type;
    changed = true;
    return { ...type, fields };
  });
  return changed ? { ...world, types } : world;
}

export function wouldCreatePlaceCycle(world: World, placeId: string, parentId: string | null): boolean {
  if (!parentId) return false;
  if (parentId === placeId) return true;
  const seen = new Set<string>([placeId]);
  let current: string | null = parentId;
  while (current) {
    if (seen.has(current)) return true;
    seen.add(current);
    const file = getFile(world, current);
    if (!file || !isPlaceFile(world, file)) return false;
    current = parentIdOf(file);
  }
  return false;
}

export function placeCycleIds(world: World): string[] {
  const cyclic: string[] = [];
  for (const place of placesOf(world)) {
    const parentId = parentIdOf(place);
    if (parentId && wouldCreatePlaceCycle(world, place.id, parentId)) cyclic.push(place.id);
  }
  return cyclic;
}

export function ancestorPlaces(
  lookup: (id: string) => PlaceNode | undefined,
  placeId: string,
  max = MAX_PLACE_PATH,
): PlaceNode[] {
  const chain: PlaceNode[] = [];
  const seen = new Set<string>();
  let current = lookup(placeId);
  while (current && chain.length < max) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? lookup(current.parentId) : undefined;
  }
  return chain;
}

export function formatPlacePath(chainFromSelfToRoot: PlaceNode[]): string {
  if (chainFromSelfToRoot.length === 0) return "";
  const [self, ...ancestors] = chainFromSelfToRoot;
  if (ancestors.length === 0) return self.name;
  return `${self.name}, in ${ancestors.map((item) => item.name).join(", ")}`;
}

export function placePathLabel(
  lookup: (id: string) => PlaceNode | undefined,
  placeId: string,
): string {
  return formatPlacePath(ancestorPlaces(lookup, placeId));
}

export function nodeFromFile(file: WorldFile): PlaceNode {
  return {
    id: file.id,
    name: file.name,
    parentId: parentIdOf(file),
    kind: placeKindOf(file),
  };
}

export function worldPlaceLookup(world: World): (id: string) => PlaceNode | undefined {
  return (id: string) => {
    const file = getFile(world, id);
    if (!file || !isPlaceFile(world, file)) return undefined;
    return nodeFromFile(file);
  };
}

export function childrenOf(world: World, placeId: string): WorldFile[] {
  return placesOf(world)
    .filter((file) => parentIdOf(file) === placeId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function nearbyPlaceNamesFromNodes(
  nodes: PlaceNode[],
  placeId: string,
  cap = MAX_NEARBY_PLACES,
): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const current = byId.get(placeId);
  if (!current) return [];
  const names: string[] = [];
  const seen = new Set<string>([placeId]);
  const push = (node: PlaceNode | undefined) => {
    if (!node || seen.has(node.id)) return;
    seen.add(node.id);
    names.push(node.name);
  };
  const children = (id: string) =>
    nodes.filter((node) => node.parentId === id).sort((a, b) => a.name.localeCompare(b.name));

  if (current.parentId) push(byId.get(current.parentId));
  for (const child of children(placeId)) push(child);
  if (current.parentId) {
    for (const sibling of children(current.parentId)) push(sibling);
  } else {
    for (const root of nodes.filter((node) => !node.parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      push(root);
    }
  }
  return names.slice(0, cap);
}

export function nearbyPlaceNames(world: World, placeId: string, cap = MAX_NEARBY_PLACES): string[] {
  return nearbyPlaceNamesFromNodes(placesOf(world).map(nodeFromFile), placeId, cap);
}

export function descendantIds(world: World, placeId: string): Set<string> {
  const found = new Set<string>();
  const stack = [placeId];
  while (stack.length) {
    const current = stack.pop()!;
    for (const child of childrenOf(world, current)) {
      if (found.has(child.id) || child.id === placeId) continue;
      found.add(child.id);
      stack.push(child.id);
    }
  }
  return found;
}

export function placeTree(world: World): PlaceTreeNode[] {
  const places = placesOf(world);
  const byParent = new Map<string | null, WorldFile[]>();
  const ids = new Set(places.map((file) => file.id));
  for (const file of places) {
    const parentId = parentIdOf(file);
    const key = parentId && ids.has(parentId) && parentId !== file.id ? parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(file);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  const walk = (file: WorldFile, depth: number, trail: Set<string>): PlaceTreeNode => {
    const nextTrail = new Set(trail);
    nextTrail.add(file.id);
    const children = (byParent.get(file.id) ?? [])
      .filter((child) => !nextTrail.has(child.id))
      .map((child) => walk(child, depth + 1, nextTrail));
    return { file, depth, children };
  };

  const roots = byParent.get(null) ?? [];
  const attached = new Set<string>();
  const mark = (node: PlaceTreeNode) => {
    attached.add(node.file.id);
    node.children.forEach(mark);
  };
  const tree = roots.map((file) => walk(file, 0, new Set()));
  tree.forEach(mark);
  for (const file of places) {
    if (!attached.has(file.id)) tree.push(walk(file, 0, new Set()));
  }
  return tree;
}

export function flattenPlaceTree(nodes: PlaceTreeNode[]): PlaceTreeNode[] {
  const flat: PlaceTreeNode[] = [];
  const visit = (node: PlaceTreeNode) => {
    flat.push(node);
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return flat;
}

export function parentPickerOptions(
  world: World,
  exceptFileId?: string,
): { id: string; name: string }[] {
  const blocked = exceptFileId ? descendantIds(world, exceptFileId) : new Set<string>();
  if (exceptFileId) blocked.add(exceptFileId);
  return flattenPlaceTree(placeTree(world))
    .filter((node) => !blocked.has(node.file.id))
    .map((node) => ({
      id: node.file.id,
      name: `${"  ".repeat(node.depth)}${node.file.name}`,
    }));
}
