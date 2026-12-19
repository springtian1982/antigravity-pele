/*
 * Pele Diagrams — Pure Semantic Node-to-Source Entity Map Extractor
 * SPDX-License-Identifier: MIT
 *
 * Pure TypeScript (ZERO `node:*` imports) so both `dist/mcp-worker.cjs` and
 * browser bundles (`dist/ui/studio.html`, `dist/ui/file-viewer.html`) can reuse it.
 *
 * P-001 SAFETY: `obsidianmd/pele` AST collections are frequently ES6 `Map`/`Set`
 * instances alongside arrays. NEVER iterate AST dictionaries as plain objects;
 * use the strict `instanceof Map` / `instanceof Set` helpers below.
 */
import { detectType, parse } from 'pele';
import type { DiagramEntityKind, DiagramEntityMap, DiagramEntityNode } from '../mcp/schemas.js';
import { normalizeLineEndings } from './renderer.js';

export interface ExtractDiagramEntityMapOptions {
  filePath?: string;
  blockIndex?: number;
  /** 1-based start line of diagram code inside host Markdown file (default: 1). */
  lineOffset?: number;
  /** Maximum snippet character length (default: 240). */
  maxSnippetChars?: number;
}

export type BuildEntityMapOptions = ExtractDiagramEntityMapOptions;

const DEFAULT_MAX_SNIPPET_CHARS = 240;

/**
 * Browser- and Node-safe CSS double-quoted attribute value escaper.
 * Escapes backslashes, double quotes, and control line breaks so selectors like
 * `g.pele-node[data-id="..."]` remain valid without relying on `CSS.escape`.
 */
export function escapeSvgSelectorValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\d ')
    .replace(/\n/g, '\\a ')
    .replace(/\f/g, '\\c ');
}

/** Alias aligned with P4 §2.2 naming. */
export const escapeCssAttrValue = escapeSvgSelectorValue;

function iterateMapEntries(value: unknown): Array<[string, unknown]> {
  if (value instanceof Map) {
    const out: Array<[string, unknown]> = [];
    for (const [k, v] of value.entries()) {
      if (typeof k === 'string') {
        out.push([k, v]);
      }
    }
    return out;
  }
  return [];
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function normalizeLabel(raw: string | undefined, fallback: string): string {
  const source = (raw ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();
  return source || fallback;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function truncateSnippet(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1)}…`;
}

function sliceSnippet(lines: string[], startIdx: number, endIdxInclusive: number, maxChars: number): string {
  const safeStart = Math.max(0, Math.min(lines.length - 1, startIdx));
  const safeEnd = Math.max(safeStart, Math.min(lines.length - 1, Math.min(safeStart + 2, endIdxInclusive)));
  const joined = lines
    .slice(safeStart, safeEnd + 1)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  return truncateSnippet(joined, maxChars);
}

interface LineSpan {
  sourceStartLine: number;
  sourceEndLine: number;
  snippet: string;
}

function locateEntityLines(
  lines: string[],
  id: string,
  label: string,
  lineOffset: number,
  maxSnippetChars: number
): LineSpan {
  if (lines.length === 0) {
    return { sourceStartLine: lineOffset, sourceEndLine: lineOffset, snippet: '' };
  }

  const trimmedId = id.trim();
  const idPattern = trimmedId
    ? new RegExp(`(?:^|[^A-Za-z0-9_-])${escapeRegExp(trimmedId)}(?:$|[^A-Za-z0-9_-])`)
    : null;
  const trimmedLabel = label.trim();

  let foundIdx = -1;

  // Prefer body lines (index > 0) so IDs resembling diagram keywords do not pin to the header.
  if (idPattern) {
    for (let i = 1; i < lines.length; i += 1) {
      if (idPattern.test(lines[i])) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1 && idPattern.test(lines[0])) {
      foundIdx = 0;
    }
  }

  if (foundIdx === -1 && trimmedLabel) {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i].includes(trimmedLabel)) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx === -1 && lines[0].includes(trimmedLabel)) {
      foundIdx = 0;
    }
  }

  if (foundIdx === -1) {
    foundIdx = 0;
  }

  return {
    sourceStartLine: lineOffset + foundIdx,
    sourceEndLine: lineOffset + foundIdx,
    snippet: sliceSnippet(lines, foundIdx, foundIdx + 2, maxSnippetChars),
  };
}

function buildSelector(prefix: string, id: string): string {
  return `${prefix}[data-id="${escapeSvgSelectorValue(id)}"]`;
}

class EntityMapBuilder {
  private readonly entitiesById = new Map<string, DiagramEntityNode>();
  private readonly neighborSets = new Map<string, Set<string>>();

  constructor(
    private readonly lines: string[],
    private readonly lineOffset: number,
    private readonly maxSnippetChars: number
  ) {}

  add(params: {
    id: string;
    label: string;
    kind: DiagramEntityKind;
    role?: string;
    svgSelector: string;
    explicitSpan?: { startLine: number; endLine: number };
  }): void {
    const id = params.id;
    if (!id || this.entitiesById.has(id)) return;

    const label = normalizeLabel(params.label, id);
    let span: LineSpan;

    if (params.explicitSpan && params.explicitSpan.startLine >= 1) {
      const startRel = params.explicitSpan.startLine;
      const endRel = Math.max(startRel, params.explicitSpan.endLine);
      span = {
        sourceStartLine: this.lineOffset + startRel - 1,
        sourceEndLine: this.lineOffset + endRel - 1,
        snippet: sliceSnippet(this.lines, startRel - 1, endRel - 1, this.maxSnippetChars),
      };
    } else {
      span = locateEntityLines(this.lines, id, label, this.lineOffset, this.maxSnippetChars);
    }

    const node: DiagramEntityNode = {
      id,
      label,
      kind: params.kind,
      svgSelector: params.svgSelector,
      sourceStartLine: span.sourceStartLine,
      sourceEndLine: span.sourceEndLine,
      neighbors: [],
      snippet: span.snippet,
    };
    if (params.role) {
      node.role = params.role;
    }

    this.entitiesById.set(id, node);
    this.neighborSets.set(id, new Set<string>());
  }

  link(a: string | undefined, b: string | undefined): void {
    if (!a || !b || a === b) return;
    const setA = this.neighborSets.get(a);
    if (setA) setA.add(b);
    const setB = this.neighborSets.get(b);
    if (setB) setB.add(a);
  }

  linkDirectedParent(parentId: string | undefined, childId: string | undefined): void {
    this.link(parentId, childId);
  }

  build(): DiagramEntityNode[] {
    const out: DiagramEntityNode[] = [];
    for (const [id, node] of this.entitiesById.entries()) {
      const set = this.neighborSets.get(id);
      if (set && set.size > 0) {
        node.neighbors = Array.from(set).filter((n) => n !== id && this.entitiesById.has(n));
      }
      out.push(node);
    }
    return out;
  }
}

function collectStateRelations(doc: unknown, out: Array<{ from: string; to: string }>): void {
  for (const item of asArray(doc)) {
    const rec = asRecord(item);
    if (!rec) continue;
    if (rec.stmt === 'relation') {
      const s1 = asRecord(rec.state1);
      const s2 = asRecord(rec.state2);
      const from = asString(s1?.id);
      const to = asString(s2?.id);
      if (from && to) {
        out.push({ from, to });
      }
    }
    if (rec.doc) {
      collectStateRelations(rec.doc, out);
    }
  }
}

function buildAgentflowMappingIndex(mappings: unknown): {
  nodeSpans: Map<string, { startLine: number; endLine: number }>;
  subgraphSpans: Map<string, { startLine: number; endLine: number }>;
} {
  const nodeSpans = new Map<string, { startLine: number; endLine: number }>();
  const subgraphSpans = new Map<string, { startLine: number; endLine: number }>();

  for (const raw of asArray(mappings)) {
    const item = asRecord(raw);
    if (!item) continue;
    const id = asString(item.id);
    const stmtType = asString(item.type);
    const pos = asRecord(item.position);
    if (!id || !stmtType || !pos) continue;

    // Empirical pele@1.13.0 note: startIndex/endIndex are 0; rely solely on 1-based line numbers.
    const startLine = asFiniteNumber(pos.startLine);
    const endLine = asFiniteNumber(pos.endLine) ?? startLine;
    if (startLine === undefined || startLine < 1 || endLine === undefined) continue;

    if (stmtType === 'subgraph') {
      if (!subgraphSpans.has(id)) {
        subgraphSpans.set(id, { startLine, endLine });
      }
    } else if (stmtType === 'vertex' || stmtType === 'connector') {
      if (!nodeSpans.has(id)) {
        nodeSpans.set(id, { startLine, endLine });
      }
    }
  }

  return { nodeSpans, subgraphSpans };
}

function extractFlowchartOrSwimlane(
  model: Record<string, unknown>,
  builder: EntityMapBuilder,
  isSwimlane: boolean
): void {
  for (const rawSg of asArray(model.subgraphs)) {
    const sg = asRecord(rawSg);
    if (!sg) continue;
    const id = asString(sg.id);
    if (!id) continue;
    builder.add({
      id,
      label: asString(sg.title) ?? id,
      kind: isSwimlane ? 'lane' : 'subgraph',
      role: isSwimlane ? 'lane' : undefined,
      svgSelector: buildSelector(isSwimlane ? 'g.pele-cluster.pele-lane' : 'g.pele-cluster', id),
    });
  }

  for (const [key, rawNode] of iterateMapEntries(model.nodes)) {
    const node = asRecord(rawNode);
    const label = asString(node?.text) ?? key;
    builder.add({
      id: key,
      label,
      kind: 'node',
      svgSelector: buildSelector('g.pele-node', key),
    });
  }

  for (const rawEdge of asArray(model.edges)) {
    const edge = asRecord(rawEdge);
    if (!edge) continue;
    builder.link(asString(edge.start), asString(edge.end));
  }

  for (const rawSg of asArray(model.subgraphs)) {
    const sg = asRecord(rawSg);
    if (!sg) continue;
    const sgId = asString(sg.id);
    if (!sgId) continue;
    for (const memberId of asArray(sg.nodes)) {
      if (typeof memberId === 'string') {
        builder.linkDirectedParent(sgId, memberId);
      }
    }
  }
}

function extractAgentflow(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  const { nodeSpans, subgraphSpans } = buildAgentflowMappingIndex(model.mappings);

  for (const rawSg of asArray(model.subgraphs)) {
    const sg = asRecord(rawSg);
    if (!sg) continue;
    const id = asString(sg.id);
    if (!id) continue;
    builder.add({
      id,
      label: asString(sg.title) ?? id,
      kind: 'subgraph',
      svgSelector: buildSelector('g.pele-cluster.pele-flow', id),
      explicitSpan: subgraphSpans.get(id),
    });
  }

  for (const [key, rawNode] of iterateMapEntries(model.nodes)) {
    const node = asRecord(rawNode);
    const isConnector = Boolean(node?.isConnector);
    builder.add({
      id: key,
      label: asString(node?.text) ?? key,
      kind: 'node',
      role: isConnector ? 'connector' : undefined,
      svgSelector: buildSelector('g.pele-node', key),
      explicitSpan: nodeSpans.get(key),
    });
  }

  for (const [key, rawConn] of iterateMapEntries(model.connectors)) {
    const conn = asRecord(rawConn);
    builder.add({
      id: key,
      label: asString(conn?.text) ?? key,
      kind: 'node',
      role: 'connector',
      svgSelector: buildSelector('g.pele-node', key),
      explicitSpan: nodeSpans.get(key),
    });
  }

  for (const rawEdge of asArray(model.edges)) {
    const edge = asRecord(rawEdge);
    if (!edge) continue;
    builder.link(asString(edge.start), asString(edge.end));
  }

  for (const rawSg of asArray(model.subgraphs)) {
    const sg = asRecord(rawSg);
    if (!sg) continue;
    const sgId = asString(sg.id);
    for (const memberId of asArray(sg.nodes)) {
      if (typeof memberId === 'string') {
        builder.linkDirectedParent(sgId, memberId);
      }
    }
  }
}

function extractSequence(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawActor] of iterateMapEntries(model.actors)) {
    const actor = asRecord(rawActor);
    const actorType = asString(actor?.type);
    builder.add({
      id: key,
      label: asString(actor?.description) ?? key,
      kind: 'participant',
      role: actorType === 'actor' ? 'actor' : 'participant',
      // Matches both header `g.pele-node.pele-actor[data-id]` and `.pele-actor-footer[data-id]`.
      svgSelector: buildSelector('g.pele-actor', key),
    });
  }

  for (const rawMsg of asArray(model.messages)) {
    const msg = asRecord(rawMsg);
    if (!msg) continue;
    // AUTONUMBER entries carry message:{visible:true} with undefined from/to.
    const from = asString(msg.from);
    const to = asString(msg.to);
    if (from && to) {
      builder.link(from, to);
    }
  }
}

function extractState(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawState] of iterateMapEntries(model.states)) {
    const st = asRecord(rawState);
    const isComposite = Array.isArray(st?.doc) && st.doc.length > 0;
    const descriptions = asArray(st?.descriptions);
    const firstDesc = descriptions.find((d): d is string => typeof d === 'string' && d.trim().length > 0);
    const label = asString(st?.description) || firstDesc || key;

    if (isComposite) {
      builder.add({
        id: key,
        label,
        kind: 'subgraph',
        svgSelector: buildSelector('g.pele-cluster.pele-state-composite', key),
      });
    } else {
      builder.add({
        id: key,
        label,
        kind: 'state',
        svgSelector: buildSelector('g.pele-node', key),
      });
    }
  }

  for (const rawRel of asArray(model.relations)) {
    const rel = asRecord(rawRel);
    if (!rel) continue;
    builder.link(asString(rel.id1), asString(rel.id2));
  }

  const nestedRels: Array<{ from: string; to: string }> = [];
  collectStateRelations(model.rootDoc, nestedRels);
  for (const [, rawState] of iterateMapEntries(model.states)) {
    const st = asRecord(rawState);
    if (st?.doc) {
      collectStateRelations(st.doc, nestedRels);
    }
  }
  for (const rel of nestedRels) {
    builder.link(rel.from, rel.to);
  }
}

function extractClass(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawNs] of iterateMapEntries(model.namespaces)) {
    const ns = asRecord(rawNs);
    builder.add({
      id: key,
      label: asString(ns?.label) ?? key,
      kind: 'subgraph',
      role: 'namespace',
      svgSelector: buildSelector('g.pele-cluster.pele-namespace', key),
    });
  }

  for (const [key, rawCls] of iterateMapEntries(model.classes)) {
    const cls = asRecord(rawCls);
    builder.add({
      id: key,
      label: asString(cls?.label) ?? key,
      kind: 'class',
      svgSelector: buildSelector('g.pele-node.pele-class', key),
    });
  }

  for (const rawRel of asArray(model.relations)) {
    const rel = asRecord(rawRel);
    if (!rel) continue;
    builder.link(asString(rel.id1), asString(rel.id2));
  }

  for (const [nsKey, rawNs] of iterateMapEntries(model.namespaces)) {
    const ns = asRecord(rawNs);
    if (!ns) continue;
    if (ns.classes instanceof Map) {
      for (const [clsKey] of iterateMapEntries(ns.classes)) {
        builder.linkDirectedParent(nsKey, clsKey);
      }
    } else {
      for (const clsId of asArray(ns.classes)) {
        if (typeof clsId === 'string') {
          builder.linkDirectedParent(nsKey, clsId);
        }
      }
    }
  }
}

function extractEr(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  // Empirical pele@1.13.0 catch: Map key (`CUSTOMER`) matches SVG `data-id`,
  // while `entity.id` and `relationships[].entityA/B` use `entity-CUSTOMER-0`.
  const internalIdToKey = new Map<string, string>();

  for (const [key, rawEntity] of iterateMapEntries(model.entities)) {
    const entity = asRecord(rawEntity);
    const internalId = asString(entity?.id);
    if (internalId) {
      internalIdToKey.set(internalId, key);
    }
    internalIdToKey.set(key, key);
    const label = asString(entity?.alias) || asString(entity?.label) || key;

    builder.add({
      id: key,
      label,
      kind: 'erEntity',
      svgSelector: buildSelector('g.pele-node.pele-entity', key),
    });
  }

  for (const rawSg of asArray(model.subgraphs)) {
    const sg = asRecord(rawSg);
    if (!sg) continue;
    const sgId = asString(sg.id);
    if (!sgId) continue;
    builder.add({
      id: sgId,
      label: asString(sg.title) ?? sgId,
      kind: 'subgraph',
      svgSelector: buildSelector('g.pele-cluster', sgId),
    });
    for (const memberRef of asArray(sg.nodes)) {
      if (typeof memberRef === 'string') {
        builder.linkDirectedParent(sgId, internalIdToKey.get(memberRef) ?? memberRef);
      }
    }
  }

  for (const rawRel of asArray(model.relationships)) {
    const rel = asRecord(rawRel);
    if (!rel) continue;
    const rawA = asString(rel.entityA);
    const rawB = asString(rel.entityB);
    const normA = rawA ? (internalIdToKey.get(rawA) ?? rawA) : undefined;
    const normB = rawB ? (internalIdToKey.get(rawB) ?? rawB) : undefined;
    builder.link(normA, normB);
  }
}

function walkMindmapNode(
  rawNode: unknown,
  parentNodeId: string | undefined,
  builder: EntityMapBuilder,
  visited: Set<string>
): void {
  const node = asRecord(rawNode);
  if (!node) return;
  // Empirical pele@1.13.0 catch: `node.nodeId` matches SVG `data-id`, NOT numeric `node.id`.
  const nodeId = asString(node.nodeId);
  if (!nodeId || visited.has(nodeId)) return;
  visited.add(nodeId);

  builder.add({
    id: nodeId,
    label: asString(node.descr) ?? nodeId,
    kind: 'node',
    role: node.isRoot === true ? 'root' : undefined,
    svgSelector: buildSelector('g.pele-node', nodeId),
  });
  builder.linkDirectedParent(parentNodeId, nodeId);

  for (const child of asArray(node.children)) {
    walkMindmapNode(child, nodeId, builder, visited);
  }
}

function extractMindmap(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  const flatNodes = asArray(model.nodes);
  if (flatNodes.length === 0) return;

  // `model.nodes` contains both flat entries AND nested `children`; traverse roots only to prevent duplicates.
  const roots = flatNodes.filter((n) => asRecord(n)?.isRoot === true);
  const seeds = roots.length > 0 ? roots : [flatNodes[0]];
  const visited = new Set<string>();
  for (const seed of seeds) {
    walkMindmapNode(seed, undefined, builder, visited);
  }
}

function walkTreeViewNode(
  rawNode: unknown,
  parentName: string | undefined,
  builder: EntityMapBuilder
): void {
  const node = asRecord(rawNode);
  if (!node) return;
  const name = asString(node.name);
  const level = asFiniteNumber(node.level) ?? 0;
  const nodeType = asString(node.nodeType) === 'directory' ? 'dir' : 'file';

  if (level < 0) {
    // Skip virtual root `{ id: 0, level: -1, name: '/' }`.
    for (const child of asArray(node.children)) {
      walkTreeViewNode(child, undefined, builder);
    }
    return;
  }

  if (name) {
    const selectorPrefix = nodeType === 'dir' ? 'g.pele-node.pele-tree-dir' : 'g.pele-node.pele-tree-file';
    builder.add({
      id: name,
      label: nodeType === 'dir' ? `${name}/` : name,
      kind: 'node',
      role: nodeType,
      svgSelector: buildSelector(selectorPrefix, name),
    });
    builder.linkDirectedParent(parentName, name);
  }

  for (const child of asArray(node.children)) {
    walkTreeViewNode(child, name, builder);
  }
}

function extractTreeView(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  walkTreeViewNode(model.root, undefined, builder);
}

function extractGantt(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const rawTask of asArray(model.tasks)) {
    const task = asRecord(rawTask);
    if (!task) continue;
    const id = asString(task.id);
    if (!id) continue;
    const label = (asString(task.task) ?? '').trim() || id;
    builder.add({
      id,
      label,
      kind: 'node',
      role: 'task',
      svgSelector: buildSelector('g.pele-task', id),
    });
  }

  for (const rawTask of asArray(model.tasks)) {
    const task = asRecord(rawTask);
    if (!task) continue;
    builder.link(asString(task.prevTaskId), asString(task.id));
  }
}

function extractPie(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawValue] of iterateMapEntries(model.sections)) {
    const value = asFiniteNumber(rawValue);
    const label = value !== undefined ? `${key} (${value})` : key;
    builder.add({
      id: key,
      label,
      kind: 'node',
      role: 'legend',
      // SVG markup XML-escapes `data-id`, which DOM `getAttribute('data-id')` decodes back to `key`.
      svgSelector: buildSelector('g.pele-legend-item', key),
    });
  }
}

function extractCynefin(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [domainKey, rawDomain] of iterateMapEntries(model.domains)) {
    builder.add({
      id: domainKey,
      label: domainKey,
      kind: 'subgraph',
      role: 'domain',
      svgSelector: buildSelector('g.pele-cynefin-domain', domainKey),
    });

    const domain = asRecord(rawDomain);
    for (const rawItem of asArray(domain?.items)) {
      const item = asRecord(rawItem);
      const label = asString(item?.label);
      if (!label) continue;
      builder.add({
        id: label,
        label,
        kind: 'node',
        svgSelector: buildSelector('g.pele-node', label),
      });
      builder.linkDirectedParent(domainKey, label);
    }
  }

  for (const rawTrans of asArray(model.transitions)) {
    const trans = asRecord(rawTrans);
    if (!trans) continue;
    builder.link(asString(trans.from), asString(trans.to));
  }
}

function extractC4(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const rawBoundary of asArray(model.boundaries)) {
    const boundary = asRecord(rawBoundary);
    if (!boundary) continue;
    const alias = asString(boundary.alias);
    const bType = asString(boundary.type);
    // Empirical pele@1.13.0 catch: skip virtual `boundaries[0]` `{ alias: 'global', type: 'global' }`.
    if (!alias || alias === 'global' || bType === 'global') continue;

    builder.add({
      id: alias,
      label: asString(boundary.label) ?? alias,
      kind: 'subgraph',
      role: 'boundary',
      svgSelector: buildSelector('g.pele-cluster.pele-c4-boundary', alias),
    });
  }

  for (const rawShape of asArray(model.shapes)) {
    const shape = asRecord(rawShape);
    if (!shape) continue;
    const alias = asString(shape.alias);
    if (!alias) continue;
    const kind = asString(shape.kind);
    builder.add({
      id: alias,
      label: asString(shape.label) ?? alias,
      kind: 'node',
      role: kind === 'person' ? 'person' : 'system',
      svgSelector: buildSelector('g.pele-node', alias),
    });

    const parent = asRecord(shape.parent);
    const parentAlias = asString(parent?.alias);
    if (parentAlias && parentAlias !== 'global') {
      builder.linkDirectedParent(parentAlias, alias);
    }
  }

  for (const rawRel of asArray(model.rels)) {
    const rel = asRecord(rawRel);
    if (!rel) continue;
    builder.link(asString(rel.from), asString(rel.to));
  }
}

function extractVenn(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const rawSubset of asArray(model.subsets)) {
    const subset = asRecord(rawSubset);
    if (!subset) continue;
    const sets = asArray(subset.sets).filter((s): s is string => typeof s === 'string' && s.length > 0);
    if (sets.length === 0) continue;
    const regionId = sets.join('|');
    builder.add({
      id: regionId,
      label: asString(subset.label) ?? regionId,
      kind: 'subgraph',
      role: 'region',
      svgSelector: buildSelector('g.pele-venn-region', regionId),
    });
  }

  for (const rawSubset of asArray(model.subsets)) {
    const subset = asRecord(rawSubset);
    if (!subset) continue;
    const sets = asArray(subset.sets).filter((s): s is string => typeof s === 'string' && s.length > 0);
    if (sets.length < 2) continue;
    const regionId = sets.join('|');
    for (const part of sets) {
      builder.link(regionId, part);
    }
  }
}

function extractIshikawa(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  const root = asRecord(model.root);
  if (!root) return;
  const headText = asString(root.text);
  if (headText) {
    builder.add({
      id: headText,
      label: headText,
      kind: 'node',
      role: 'head',
      svgSelector: buildSelector('g.pele-ishikawa-head', headText),
    });
  }

  // Empirical pele@1.13.0 note: deeper sub-causes do not emit `data-id`.
  for (const rawChild of asArray(root.children)) {
    const child = asRecord(rawChild);
    const catText = asString(child?.text);
    if (!catText) continue;
    builder.add({
      id: catText,
      label: catText,
      kind: 'node',
      role: 'category',
      svgSelector: buildSelector('g.pele-ishikawa-category', catText),
    });
    builder.linkDirectedParent(headText, catText);
  }
}

function extractArchitecture(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawGroup] of iterateMapEntries(model.groups)) {
    const group = asRecord(rawGroup);
    builder.add({
      id: key,
      label: asString(group?.title) ?? key,
      kind: 'subgraph',
      svgSelector: buildSelector('g.pele-cluster', key),
    });
  }

  for (const [key, rawNode] of iterateMapEntries(model.nodes)) {
    const node = asRecord(rawNode);
    builder.add({
      id: key,
      label: asString(node?.title) ?? key,
      kind: 'node',
      svgSelector: buildSelector('g.pele-node', key),
    });
    builder.linkDirectedParent(asString(node?.in), key);
  }

  for (const rawEdge of asArray(model.edges)) {
    const edge = asRecord(rawEdge);
    if (!edge) continue;
    builder.link(asString(edge.lhsId), asString(edge.rhsId));
  }
}

function extractBlock(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const [key, rawBlock] of iterateMapEntries(model.byId)) {
    const block = asRecord(rawBlock);
    const bType = asString(block?.type);
    if (bType === 'edge' || bType === 'space') continue;
    builder.add({
      id: key,
      label: asString(block?.label) ?? key,
      kind: 'node',
      svgSelector: buildSelector('g.pele-node', key),
    });
  }

  for (const rawEdge of asArray(model.edges)) {
    const edge = asRecord(rawEdge);
    if (!edge) continue;
    builder.link(asString(edge.start), asString(edge.end));
  }
}

function extractKanban(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const rawSection of asArray(model.sections)) {
    const section = asRecord(rawSection);
    if (!section) continue;
    const colId = asString(section.id);
    if (!colId) continue;
    builder.add({
      id: colId,
      label: asString(section.label) ?? colId,
      kind: 'subgraph',
      role: 'column',
      svgSelector: buildSelector('g.pele-cluster.pele-column', colId),
    });

    for (const rawItem of asArray(section.items)) {
      const item = asRecord(rawItem);
      const cardId = asString(item?.id);
      if (!cardId) continue;
      builder.add({
        id: cardId,
        label: asString(item?.label) ?? cardId,
        kind: 'node',
        role: 'card',
        svgSelector: buildSelector('g.pele-node.pele-card', cardId),
      });
      builder.linkDirectedParent(colId, cardId);
    }
  }
}

function extractWardley(model: Record<string, unknown>, builder: EntityMapBuilder): void {
  for (const rawNode of asArray(model.nodes)) {
    const node = asRecord(rawNode);
    if (!node) continue;
    const id = asString(node.id);
    if (!id) continue;
    const cls = asString(node.className);
    builder.add({
      id,
      label: asString(node.label) ?? id,
      kind: 'node',
      role: cls === 'anchor' ? 'anchor' : 'component',
      svgSelector: buildSelector('g.pele-node', id),
    });
  }

  for (const rawLink of asArray(model.links)) {
    const link = asRecord(rawLink);
    if (!link) continue;
    builder.link(asString(link.source), asString(link.target));
  }
}

function createEmptyEntityMap(
  diagramType: string,
  options: ExtractDiagramEntityMapOptions
): DiagramEntityMap {
  const result: DiagramEntityMap = {
    schemaVersion: 1,
    diagramType,
    entities: [],
  };
  if (options.filePath !== undefined) {
    result.filePath = options.filePath;
  }
  if (options.blockIndex !== undefined) {
    result.blockIndex = options.blockIndex;
  }
  return result;
}

/**
 * Extracts a deterministic semantic entity map from Mermaid / Pele diagram source.
 * Unsupported or `data-id`-less diagram types (e.g., `xychart`) gracefully return
 * `entities: []`.
 */
export function extractDiagramEntityMap(
  source: string,
  options: ExtractDiagramEntityMapOptions = {}
): DiagramEntityMap {
  const normalized = normalizeLineEndings(source);
  const detected = detectType(normalized);
  if (!detected) {
    return createEmptyEntityMap('unknown', options);
  }

  let parsedModel: unknown;
  try {
    parsedModel = parse(normalized);
  } catch {
    return createEmptyEntityMap(detected, options);
  }

  const model = asRecord(parsedModel);
  if (!model) {
    return createEmptyEntityMap(detected, options);
  }

  const modelType = asString(model.type) ?? detected;
  const mermaidType = asString(model.mermaidType);
  // Empirical pele@1.13.0 catch: `swimlane-beta` returns `model.type === 'flowchart'`.
  const effectiveType = mermaidType === 'swimlane' || detected === 'swimlane' ? 'swimlane' : (detected ?? modelType);

  const lineOffset =
    typeof options.lineOffset === 'number' && Number.isFinite(options.lineOffset) && options.lineOffset >= 1
      ? Math.floor(options.lineOffset)
      : 1;
  const maxSnippetChars =
    typeof options.maxSnippetChars === 'number' &&
    Number.isFinite(options.maxSnippetChars) &&
    options.maxSnippetChars >= 32
      ? Math.floor(options.maxSnippetChars)
      : DEFAULT_MAX_SNIPPET_CHARS;

  const lines = normalized.split('\n');
  const builder = new EntityMapBuilder(lines, lineOffset, maxSnippetChars);

  switch (effectiveType) {
    case 'flowchart':
      extractFlowchartOrSwimlane(model, builder, false);
      break;
    case 'swimlane':
      extractFlowchartOrSwimlane(model, builder, true);
      break;
    case 'agentflow':
      extractAgentflow(model, builder);
      break;
    case 'sequence':
      extractSequence(model, builder);
      break;
    case 'state':
      extractState(model, builder);
      break;
    case 'class':
      extractClass(model, builder);
      break;
    case 'er':
      extractEr(model, builder);
      break;
    case 'mindmap':
      extractMindmap(model, builder);
      break;
    case 'treeView':
      extractTreeView(model, builder);
      break;
    case 'gantt':
      extractGantt(model, builder);
      break;
    case 'pie':
      extractPie(model, builder);
      break;
    case 'cynefin':
      extractCynefin(model, builder);
      break;
    case 'c4':
      extractC4(model, builder);
      break;
    case 'venn':
      extractVenn(model, builder);
      break;
    case 'ishikawa':
      extractIshikawa(model, builder);
      break;
    case 'architecture':
      extractArchitecture(model, builder);
      break;
    case 'block':
      extractBlock(model, builder);
      break;
    case 'kanban':
      extractKanban(model, builder);
      break;
    case 'wardley':
      extractWardley(model, builder);
      break;
    default:
      // `xychart` and any other types without native SVG `data-id` gracefully yield `entities: []`.
      return createEmptyEntityMap(effectiveType, options);
  }

  const result = createEmptyEntityMap(effectiveType, options);
  result.entities = builder.build();
  return result;
}

/** Alias aligned with P4 §2.2 naming. */
export const buildEntityMap = extractDiagramEntityMap;
