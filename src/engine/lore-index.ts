import { loreSections } from "./lore";
import type { EngineSnapshot, Entity } from "./types";

export interface LoreSearchHit {
  sourceId: string;
  text: string;
}

export interface LoreReferenceEdge {
  field: string;
  targetId: string;
  kind: "reference" | "referenceList";
}

export interface LoreDocument {
  id: string;
  name: string;
  slug: string;
  typeId: string;
  text: string;
  fields: Readonly<Record<string, string>>;
  references: readonly LoreReferenceEdge[];
  links: readonly string[];
}

export type LoreEdgeKind = "reference" | "markdown";
export type TraversalDirection = "outgoing" | "incoming" | "both";

export interface TraversalOptions {
  /** Maximum edge distance from the starting record. Clamped to the hard limit. */
  maxDepth?: number;
  /** Maximum returned records. Clamped to the hard limit. */
  maxNodes?: number;
  direction?: TraversalDirection;
  includeReferences?: boolean;
  includeMarkdownLinks?: boolean;
}

export interface TraversalNode {
  id: string;
  name: string;
  depth: number;
  /** The record whose edges led to this node. */
  fromId: string;
  edge: LoreEdgeKind;
  direction: "outgoing" | "incoming";
  field?: string;
}

export interface LoreIndex {
  readonly size: number;
  ids(): string[];
  has(id: string): boolean;
  document(id: string): LoreDocument | undefined;
  search(query: string): LoreSearchHit[];
  keywords(query: string): LoreSearchHit[];
  searchKeywords(query: string): LoreSearchHit[];
  referencesFrom(id: string): string[];
  referencesTo(id: string): string[];
  linksFrom(id: string): string[];
  linksTo(id: string): string[];
  backlinksTo(id: string): string[];
  neighbors(id: string, options?: TraversalOptions): TraversalNode[];
  traverse(id: string, options?: TraversalOptions): TraversalNode[];
  traverseRelationships(id: string, options?: TraversalOptions): TraversalNode[];
  relationships(id: string, options?: TraversalOptions): TraversalNode[];
}

export const LORE_TRAVERSAL_LIMITS = Object.freeze({
  defaultMaxDepth: 2,
  maxDepth: 10,
  defaultMaxNodes: 50,
  maxNodes: 200,
});

interface StoredEdge {
  from: string;
  to: string;
  kind: LoreEdgeKind;
  field?: string;
}

interface InternalDocument extends LoreDocument {
  fields: Record<string, string>;
  references: LoreReferenceEdge[];
  links: string[];
}

const MARKDOWN_LINK = /(!?)\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^\s()]+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;

function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokensOf(value: string): string[] {
  const normalized = normalizeText(value);
  return normalized ? normalized.split(" ") : [];
}

function visibleText(snapshot: EngineSnapshot, entity: Entity): { text: string; fields: Record<string, string> } {
  const lore = typeof entity.lore === "string" ? entity.lore : "";
  const fields: Record<string, string> = {};
  const lines = [lore];
  for (const [field, value] of Object.entries(loreSections(snapshot, entity))) {
    fields[field] = value;
    if (value.trim() && !lore.includes(value)) lines.push(`${field}: ${value}`);
  }
  return { text: lines.join("\n").trim(), fields };
}

function declaredReferences(
  snapshot: EngineSnapshot,
  entity: Entity,
  byId: Map<string, Entity>,
): LoreReferenceEdge[] {
  const type = snapshot.types.find((item) => item.id === entity.typeId);
  if (!type) return [];
  const edges: LoreReferenceEdge[] = [];
  const seen = new Set<string>();
  for (const field of type.fields) {
    if (field.kind !== "reference" && field.kind !== "referenceList") continue;
    const value = entity.fields[field.key];
    const candidates =
      field.kind === "reference"
        ? typeof value === "string" && value.trim()
          ? [value]
          : []
        : Array.isArray(value)
          ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "")
          : [];
    for (const targetId of candidates) {
      const target = byId.get(targetId);
      if (!target) continue;
      if (field.targetTypeId && target.typeId !== field.targetTypeId) continue;
      const key = `${field.key}\u0000${targetId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ field: field.key, targetId, kind: field.kind });
    }
  }
  return edges;
}

function markdownTargets(text: string, byId: Map<string, Entity>): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  MARKDOWN_LINK.lastIndex = 0;
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    if (match[1] === "!") continue;
    let raw = (match[2] ?? match[3] ?? "").trim();
    if (!raw) continue;
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // Keep the raw target when it is not valid percent-encoding.
    }
    const candidates = [raw];
    if (raw.startsWith("./")) candidates.push(raw.slice(2));
    if (raw.startsWith("#")) candidates.push(raw.slice(1));
    const hash = raw.indexOf("#");
    if (hash > 0) candidates.push(raw.slice(0, hash));
    const target = candidates.find((candidate) => byId.has(candidate));
    if (!target || seen.has(target)) continue;
    seen.add(target);
    targets.push(target);
  }
  return targets;
}

function bounded(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function copyDocument(doc: InternalDocument): LoreDocument {
  return {
    id: doc.id,
    name: doc.name,
    slug: doc.slug,
    typeId: doc.typeId,
    text: doc.text,
    fields: { ...doc.fields },
    references: doc.references.map((reference) => ({ ...reference })),
    links: [...doc.links],
  };
}

/**
 * Builds an ephemeral, read-only index over the supplied visible entities.
 * Nothing is persisted and entities outside the supplied scope are never
 * indexed, referenced, linked, or returned by traversal.
 */
export function buildLoreIndex(snapshot: EngineSnapshot, entities: readonly Entity[]): LoreIndex {
  const byId = new Map<string, Entity>();
  for (const entity of entities) {
    if (!entity || typeof entity.id !== "string" || !entity.id) continue;
    if (!byId.has(entity.id)) byId.set(entity.id, entity);
  }

  const docs: InternalDocument[] = [];
  for (const [id, entity] of byId) {
    const { text, fields } = visibleText(snapshot, entity);
    docs.push({
      id,
      name: entity.name,
      slug: entity.slug,
      typeId: entity.typeId,
      text,
      fields,
      references: declaredReferences(snapshot, entity, byId),
      links: [],
    });
  }

  for (const doc of docs) {
    doc.links = markdownTargets(doc.text, byId);
  }

  const docById = new Map<string, InternalDocument>(docs.map((doc) => [doc.id, doc]));
  const postings = new Map<string, number[]>();
  const hasText = docs.map((doc) => doc.text.trim().length > 0);
  docs.forEach((doc, index) => {
    const tokens = new Set(tokensOf(`${doc.name} ${doc.slug} ${doc.text}`));
    for (const token of tokens) {
      const existing = postings.get(token);
      if (existing) existing.push(index);
      else postings.set(token, [index]);
    }
  });

  const referencesFromMap = new Map<string, string[]>();
  const referencesToMap = new Map<string, string[]>();
  const linksFromMap = new Map<string, string[]>();
  const linksToMap = new Map<string, string[]>();
  for (const doc of docs) {
    const uniqueRefs: string[] = [];
    for (const reference of doc.references) {
      if (!uniqueRefs.includes(reference.targetId)) uniqueRefs.push(reference.targetId);
      const incoming = referencesToMap.get(reference.targetId) ?? [];
      if (!incoming.includes(doc.id)) incoming.push(doc.id);
      referencesToMap.set(reference.targetId, incoming);
    }
    referencesFromMap.set(doc.id, uniqueRefs);
    linksFromMap.set(doc.id, [...doc.links]);
    for (const targetId of doc.links) {
      const incoming = linksToMap.get(targetId) ?? [];
      if (!incoming.includes(doc.id)) incoming.push(doc.id);
      linksToMap.set(targetId, incoming);
    }
  }

  const edges: StoredEdge[] = [];
  const edgeKeys = new Set<string>();
  for (const doc of docs) {
    for (const reference of doc.references) {
      const key = `${doc.id}\u0000${reference.targetId}\u0000reference\u0000${reference.field}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ from: doc.id, to: reference.targetId, kind: "reference", field: reference.field });
    }
    for (const targetId of doc.links) {
      const key = `${doc.id}\u0000${targetId}\u0000markdown`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ from: doc.id, to: targetId, kind: "markdown" });
    }
  }

  const outgoing = new Map<string, StoredEdge[]>();
  const incoming = new Map<string, StoredEdge[]>();
  for (const edge of edges) {
    const out = outgoing.get(edge.from) ?? [];
    out.push(edge);
    outgoing.set(edge.from, out);
    const inc = incoming.get(edge.to) ?? [];
    inc.push(edge);
    incoming.set(edge.to, inc);
  }

  function search(query: string): LoreSearchHit[] {
    if (typeof query !== "string") return [];
    const queryTokens = tokensOf(query);
    let candidates: Set<number>;
    if (queryTokens.length === 0) {
      candidates = new Set<number>();
      hasText.forEach((present, index) => {
        if (present) candidates.add(index);
      });
    } else {
      candidates = new Set<number>();
      let initialized = false;
      for (const queryToken of queryTokens) {
        const matching = new Set<number>();
        for (const [token, indexes] of postings) {
          if (!token.includes(queryToken)) continue;
          for (const index of indexes) {
            if (hasText[index]) matching.add(index);
          }
        }
        if (!initialized) {
          candidates = matching;
          initialized = true;
        } else {
          for (const index of [...candidates]) {
            if (!matching.has(index)) candidates.delete(index);
          }
        }
        if (candidates.size === 0) break;
      }
    }
    return [...candidates]
      .sort((a, b) => a - b)
      .map((index) => ({ sourceId: docs[index].id, text: docs[index].text }));
  }

  function traverse(id: string, options: TraversalOptions = {}): TraversalNode[] {
    if (!docById.has(id)) return [];
    const maxDepth = bounded(options.maxDepth, LORE_TRAVERSAL_LIMITS.defaultMaxDepth, LORE_TRAVERSAL_LIMITS.maxDepth);
    const maxNodes = bounded(options.maxNodes, LORE_TRAVERSAL_LIMITS.defaultMaxNodes, LORE_TRAVERSAL_LIMITS.maxNodes);
    if (maxDepth <= 0 || maxNodes <= 0) return [];
    const direction: TraversalDirection =
      options.direction === "incoming" || options.direction === "both" ? options.direction : "outgoing";
    const includeReferences = options.includeReferences !== false;
    const includeMarkdownLinks = options.includeMarkdownLinks !== false;
    const allows = (edge: StoredEdge) =>
      edge.kind === "reference" ? includeReferences : includeMarkdownLinks;

    const visited = new Set<string>([id]);
    const queue: { id: string; depth: number }[] = [{ id, depth: 0 }];
    const result: TraversalNode[] = [];

    while (queue.length > 0 && result.length < maxNodes) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;
      const candidates: { edge: StoredEdge; neighborId: string; direction: "outgoing" | "incoming" }[] = [];
      if (direction === "outgoing" || direction === "both") {
        for (const edge of outgoing.get(current.id) ?? []) {
          if (allows(edge)) candidates.push({ edge, neighborId: edge.to, direction: "outgoing" });
        }
      }
      if (direction === "incoming" || direction === "both") {
        for (const edge of incoming.get(current.id) ?? []) {
          if (allows(edge)) candidates.push({ edge, neighborId: edge.from, direction: "incoming" });
        }
      }
      for (const candidate of candidates) {
        if (result.length >= maxNodes) break;
        const neighborId = candidate.neighborId;
        if (visited.has(neighborId)) continue;
        const target = docById.get(neighborId);
        if (!target) continue;
        visited.add(neighborId);
        result.push({
          id: neighborId,
          name: target.name,
          depth: current.depth + 1,
          fromId: current.id,
          edge: candidate.edge.kind,
          direction: candidate.direction,
          ...(candidate.edge.field ? { field: candidate.edge.field } : {}),
        });
        queue.push({ id: neighborId, depth: current.depth + 1 });
      }
    }
    return result;
  }

  function backlinksTo(id: string): string[] {
    const sources: string[] = [];
    for (const edge of incoming.get(id) ?? []) {
      if (edge.kind !== "reference" && edge.kind !== "markdown") continue;
      if (!sources.includes(edge.from)) sources.push(edge.from);
    }
    return sources;
  }

  function neighbors(id: string, options: TraversalOptions = {}): TraversalNode[] {
    return traverse(id, { ...options, maxDepth: 1 });
  }

  return {
    get size() {
      return docs.length;
    },
    ids: () => docs.map((doc) => doc.id),
    has: (id) => docById.has(id),
    document: (id) => {
      const doc = docById.get(id);
      return doc ? copyDocument(doc) : undefined;
    },
    search,
    keywords: search,
    searchKeywords: search,
    referencesFrom: (id) => [...(referencesFromMap.get(id) ?? [])],
    referencesTo: (id) => [...(referencesToMap.get(id) ?? [])],
    linksFrom: (id) => [...(linksFromMap.get(id) ?? [])],
    linksTo: (id) => [...(linksToMap.get(id) ?? [])],
    backlinksTo,
    neighbors,
    traverse,
    traverseRelationships: traverse,
    relationships: traverse,
  };
}

export const createLoreIndex = buildLoreIndex;
