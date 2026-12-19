import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  detectType,
  parse,
  type AgentflowModel,
  type ArchitectureModel,
  type BlockModel,
  type C4Model,
  type ClassModel,
  type CynefinModel,
  type DiagramModel,
  type DiagramType,
  type ErModel,
  type EventModelingModel,
  type FlowchartModel,
  type GanttModel,
  type GitModel,
  type IshikawaModel,
  type JourneyModel,
  type KanbanModel,
  type MindmapModel,
  type PacketModel,
  type PieModel,
  type QuadrantModel,
  type RadarModel,
  type RailroadModel,
  type RequirementModel,
  type SankeyModel,
  type SequenceModel,
  type StateModel,
  type TimelineModel,
  type TreeViewModel,
  type TreemapModel,
  type UsecaseModel,
  type VennModel,
  type WardleyModel,
  type XyChartModel,
} from 'pele';
import { normalizeLineEndings } from './renderer.js';

type Block = BlockModel['blocks'][number];
type GanttTask = GanttModel['tasks'][number];
type IshikawaNode = NonNullable<IshikawaModel['root']>;
type MindmapNode = MindmapModel['nodes'][number];
type RailroadNode = RailroadModel['rules'][number]['definition'];
type TreeNode = TreeViewModel['root'];
type TreemapNode = TreemapModel['roots'][number];

export type AsciiRenderMode = 'unicode' | 'ascii';
export type TerminalGraphicProtocol = 'kitty' | 'iterm2';

export interface AsciiRenderOptions {
  mode?: AsciiRenderMode;
  maxWidth?: number;
}

export interface AsciiRenderResult {
  text: string;
  diagramType: DiagramType;
  mode: AsciiRenderMode;
  width: number;
  fallbackReason?: string;
}

export interface TerminalGraphicResult {
  payload: string;
  protocolUsed: TerminalGraphicProtocol | 'unicode';
  fallbackReason?: string;
}

interface Glyphs {
  tl: string;
  tr: string;
  bl: string;
  br: string;
  h: string;
  v: string;
  lt: string;
  rt: string;
  tt: string;
  bt: string;
  cross: string;
  arrowR: string;
  arrowL: string;
  arrowD: string;
  dashedR: string;
  dashedL: string;
  lineH: string;
  dashH: string;
  headR: string;
  headL: string;
  treeMid: string;
  treeEnd: string;
  treePipe: string;
  barFull: string;
  barEmpty: string;
  bullet: string;
  ellipsis: string;
  done: string;
  active: string;
  crit: string;
  milestone: string;
  dot: string;
}

const UNICODE_GLYPHS: Glyphs = {
  tl: '╭',
  tr: '╮',
  bl: '╰',
  br: '╯',
  h: '─',
  v: '│',
  lt: '├',
  rt: '┤',
  tt: '┬',
  bt: '┴',
  cross: '┼',
  arrowR: '──▶',
  arrowL: '◀──',
  arrowD: '▼',
  dashedR: '╌╌▶',
  dashedL: '◀╌╌',
  lineH: '─',
  dashH: '╌',
  headR: '▶',
  headL: '◀',
  treeMid: '├── ',
  treeEnd: '└── ',
  treePipe: '│   ',
  barFull: '█',
  barEmpty: '░',
  bullet: '•',
  ellipsis: '…',
  done: '✓',
  active: '●',
  crit: '!',
  milestone: '◆',
  dot: '·',
};

const ASCII_GLYPHS: Glyphs = {
  tl: '+',
  tr: '+',
  bl: '+',
  br: '+',
  h: '-',
  v: '|',
  lt: '+',
  rt: '+',
  tt: '+',
  bt: '+',
  cross: '+',
  arrowR: '-->',
  arrowL: '<--',
  arrowD: 'v',
  dashedR: '..>',
  dashedL: '<..',
  lineH: '-',
  dashH: '.',
  headR: '>',
  headL: '<',
  treeMid: '+-- ',
  treeEnd: '\\-- ',
  treePipe: '|   ',
  barFull: '#',
  barEmpty: '-',
  bullet: '*',
  ellipsis: '...',
  done: '[x]',
  active: '[*]',
  crit: '[!]',
  milestone: '<>',
  dot: '.',
};

const DEFAULT_MAX_WIDTH = 80;
const MIN_MAX_WIDTH = 32;
const MARK_RE = /^\p{M}$/u;

// ---------------------------------------------------------------------------
// P-001 safe ES6 Map / Set / Array helpers
// ---------------------------------------------------------------------------

function mapEntries<K, V>(value: Map<K, V> | ReadonlyMap<K, V> | undefined | null): Array<[K, V]> {
  return value instanceof Map ? Array.from(value.entries()) : [];
}

function mapValues<V>(value: Map<unknown, V> | ReadonlyMap<unknown, V> | undefined | null): V[] {
  return value instanceof Map ? Array.from(value.values()) : [];
}

function setValues<V>(value: unknown): V[] {
  return value instanceof Set ? Array.from(value.values()) : [];
}

function asArray<T>(value: T[] | readonly T[] | undefined | null): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

// ---------------------------------------------------------------------------
// Zero-dependency East Asian Width & terminal alignment helpers
// ---------------------------------------------------------------------------

function isZeroWidthCodePoint(cp: number): boolean {
  if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) return true;
  if (
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0xfeff ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  ) {
    return true;
  }
  return false;
}

function isWideCodePoint(cp: number): boolean {
  if (cp < 0x1100) return false;
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x231a ||
    cp === 0x231b ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x23e9 && cp <= 0x23f3) ||
    (cp >= 0x23f8 && cp <= 0x23fa) ||
    cp === 0x25fd ||
    cp === 0x25fe ||
    cp === 0x2614 ||
    cp === 0x2615 ||
    (cp >= 0x2648 && cp <= 0x2653) ||
    cp === 0x267f ||
    cp === 0x2693 ||
    cp === 0x26a1 ||
    cp === 0x26aa ||
    cp === 0x26ab ||
    cp === 0x26bd ||
    cp === 0x26be ||
    cp === 0x26c4 ||
    cp === 0x26c5 ||
    cp === 0x26ce ||
    cp === 0x26d4 ||
    cp === 0x26ea ||
    cp === 0x26f2 ||
    cp === 0x26f3 ||
    cp === 0x26f5 ||
    cp === 0x26fa ||
    cp === 0x26fd ||
    cp === 0x2705 ||
    cp === 0x270a ||
    cp === 0x270b ||
    cp === 0x2728 ||
    cp === 0x274c ||
    cp === 0x274e ||
    (cp >= 0x2753 && cp <= 0x2755) ||
    cp === 0x2757 ||
    (cp >= 0x2795 && cp <= 0x2797) ||
    cp === 0x27b0 ||
    cp === 0x27bf ||
    cp === 0x2b1b ||
    cp === 0x2b1c ||
    cp === 0x2b50 ||
    cp === 0x2b55 ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3040 && cp <= 0x3247) ||
    (cp >= 0x3250 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f100 && cp <= 0x1f1ff) ||
    (cp >= 0x1f200 && cp <= 0x1f2ff) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f680 && cp <= 0x1f6ff) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x1fa70 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd)
  );
}

function charWidth(ch: string): number {
  const cp = ch.codePointAt(0);
  if (cp === undefined || isZeroWidthCodePoint(cp) || MARK_RE.test(ch)) {
    return 0;
  }
  return isWideCodePoint(cp) ? 2 : 1;
}

export function displayWidth(text: string): number {
  let width = 0;
  let afterZwj = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === 0x200d) {
      afterZwj = true;
      continue;
    }
    const w = charWidth(ch);
    if (w === 0) continue;
    if (afterZwj) {
      afterZwj = false;
      continue;
    }
    width += w;
  }
  return width;
}

export function truncateToWidth(text: string, maxCols: number, ellipsis = '…'): string {
  const limit = Math.max(0, Math.floor(maxCols));
  if (limit === 0) return '';
  if (displayWidth(text) <= limit) return text;

  const ellipsisWidth = displayWidth(ellipsis);
  if (ellipsisWidth >= limit) {
    let tiny = '';
    let tinyW = 0;
    for (const ch of ellipsis) {
      const w = charWidth(ch);
      if (tinyW + w > limit) break;
      tiny += ch;
      tinyW += w;
    }
    return tiny;
  }

  const budget = limit - ellipsisWidth;
  let out = '';
  let used = 0;
  let afterZwj = false;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === 0x200d) {
      afterZwj = true;
      out += ch;
      continue;
    }
    const w = charWidth(ch);
    if (w === 0) {
      out += ch;
      continue;
    }
    if (afterZwj) {
      afterZwj = false;
      out += ch;
      continue;
    }
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return out + ellipsis;
}

export function padToWidth(
  text: string,
  targetCols: number,
  align: 'left' | 'center' | 'right' = 'left',
  ellipsis = '…'
): string {
  const target = Math.max(0, Math.floor(targetCols));
  const clipped = displayWidth(text) > target ? truncateToWidth(text, target, ellipsis) : text;
  const gap = Math.max(0, target - displayWidth(clipped));
  if (gap === 0) return clipped;
  if (align === 'right') return ' '.repeat(gap) + clipped;
  if (align === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + clipped + ' '.repeat(gap - left);
  }
  return clipped + ' '.repeat(gap);
}

// ---------------------------------------------------------------------------
// Text formatting & box drawing helpers
// ---------------------------------------------------------------------------

function getGlyphs(mode: AsciiRenderMode): Glyphs {
  return mode === 'ascii' ? ASCII_GLYPHS : UNICODE_GLYPHS;
}

function clampMaxWidth(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_MAX_WIDTH;
  return Math.max(MIN_MAX_WIDTH, Math.floor(raw));
}

function sanitizeLabel(raw: string | undefined, mode: AsciiRenderMode): string {
  if (!raw) return '';
  let text = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (mode === 'ascii') {
    text = text
      .replace(/…/g, '...')
      .replace(/[–—]/g, '-')
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/•/g, '*')
      .replace(/→/g, '->')
      .replace(/←/g, '<-')
      .replace(/×/g, 'x')
      .replace(/✓/g, 'v')
      .replace(/[^\x20-\x7e]/g, (ch) => (displayWidth(ch) >= 2 ? ch : '?'));
  }
  return text;
}

function wrapToWidth(text: string, maxCols: number, g: Glyphs): string[] {
  const limit = Math.max(4, Math.floor(maxCols));
  if (text.length === 0) return [''];
  if (displayWidth(text) <= limit) return [text];

  const lines: string[] = [];
  let current = '';
  let curW = 0;

  const pushCurrent = (): void => {
    const trimmed = current.trimEnd();
    if (trimmed.length > 0) lines.push(trimmed);
    current = '';
    curW = 0;
  };

  for (const ch of text) {
    const w = charWidth(ch);
    if (curW + w > limit && current.length > 0) {
      const lastSpace = current.lastIndexOf(' ');
      if (lastSpace > 0 && ch !== ' ') {
        const head = current.slice(0, lastSpace).trimEnd();
        const tail = current.slice(lastSpace + 1);
        lines.push(head);
        current = tail;
        curW = displayWidth(tail);
      } else {
        pushCurrent();
      }
    }
    if (current.length === 0 && ch === ' ') continue;
    current += ch;
    curW += w;
  }
  if (current.trimEnd().length > 0) {
    lines.push(current.trimEnd());
  }
  return lines.length > 0 ? lines : [truncateToWidth(text, limit, g.ellipsis)];
}

function renderBox(lines: string[], innerWidth: number, g: Glyphs, title?: string): string[] {
  const w = Math.max(1, Math.floor(innerWidth));
  const totalInner = w + 2; // 1 space padding left & right
  let top = g.tl + g.h.repeat(totalInner) + g.tr;
  if (title) {
    const maxTitleW = Math.max(1, totalInner - 3);
    const t = truncateToWidth(title, maxTitleW, g.ellipsis);
    const tW = displayWidth(t);
    const rightLen = Math.max(1, totalInner - tW - 3);
    top = `${g.tl}${g.h} ${t} ${g.h.repeat(rightLen)}${g.tr}`;
  }
  const body = (lines.length > 0 ? lines : ['']).map(
    (line) => `${g.v} ${padToWidth(line, w, 'left', g.ellipsis)} ${g.v}`
  );
  const bottom = g.bl + g.h.repeat(totalInner) + g.br;
  return [top, ...body, bottom];
}

function renderSectionCard(
  title: string,
  bodyLines: string[],
  maxWidth: number,
  g: Glyphs
): string[] {
  const innerMax = Math.max(12, maxWidth - 4);
  const expanded: string[] = [];
  for (const raw of bodyLines) {
    if (raw === '') {
      expanded.push('');
      continue;
    }
    const wrapped = wrapToWidth(raw, innerMax, g);
    expanded.push(...wrapped);
  }
  const contentW = expanded.reduce((acc, l) => Math.max(acc, displayWidth(l)), 0);
  const titleW = displayWidth(title) + 3;
  const innerWidth = Math.min(innerMax, Math.max(12, contentW, titleW));
  return renderBox(expanded, innerWidth, g, title);
}

function joinHorizontal(blocks: string[][], gap: string): string[] {
  if (blocks.length === 0) return [];
  const maxH = blocks.reduce((acc, b) => Math.max(acc, b.length), 0);
  const widths = blocks.map((b) => b.reduce((acc, l) => Math.max(acc, displayWidth(l)), 0));
  const out: string[] = [];
  for (let r = 0; r < maxH; r++) {
    const rowParts = blocks.map((b, i) => {
      const line = b[r] ?? '';
      return padToWidth(line, widths[i], 'left', '');
    });
    out.push(rowParts.join(gap));
  }
  return out;
}

function buildBar(ratio: number, width: number, g: Glyphs): string {
  const w = Math.max(1, Math.floor(width));
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const filled = Math.round(clamped * w);
  return g.barFull.repeat(filled) + g.barEmpty.repeat(w - filled);
}

function finalizeResult(
  lines: string[],
  diagramType: DiagramType,
  mode: AsciiRenderMode,
  maxWidth: number,
  fallbackReason?: string
): AsciiRenderResult {
  const g = getGlyphs(mode);
  const clipped = lines.map((raw) => {
    const noTrail = raw.replace(/\s+$/u, '');
    return displayWidth(noTrail) > maxWidth ? truncateToWidth(noTrail, maxWidth, g.ellipsis) : noTrail;
  });
  // Drop leading/trailing fully empty lines
  while (clipped.length > 0 && clipped[0].length === 0) clipped.shift();
  while (clipped.length > 0 && clipped[clipped.length - 1].length === 0) clipped.pop();
  const safeLines = clipped.length > 0 ? clipped : [`[${diagramType}]`];
  const width = safeLines.reduce((acc, l) => Math.max(acc, displayWidth(l)), 0);
  const result: AsciiRenderResult = {
    text: safeLines.join('\n'),
    diagramType,
    mode,
    width,
  };
  if (fallbackReason) {
    result.fallbackReason = fallbackReason;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Family 1: Directed Graphs (flowchart, swimlane, agentflow, state, arch, block)
// ---------------------------------------------------------------------------

interface GraphNode {
  id: string;
  label: string;
  group?: string;
}

interface GraphEdge {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
}

interface GraphGroup {
  id: string;
  label: string;
  members: string[];
}

interface NormalizedGraph {
  title?: string;
  direction: 'LR' | 'RL' | 'TD' | 'TB' | 'BT';
  nodes: GraphNode[];
  nodeById: Map<string, GraphNode>;
  edges: GraphEdge[];
  groups: GraphGroup[];
}

function normalizeDirection(raw: string | undefined): NormalizedGraph['direction'] {
  const up = (raw ?? 'TD').toUpperCase();
  if (up === 'LR' || up === 'RL' || up === 'BT' || up === 'TB') return up;
  return 'TD';
}

function ensureNode(
  nodeById: Map<string, GraphNode>,
  nodes: GraphNode[],
  id: string,
  label: string
): GraphNode {
  const existing = nodeById.get(id);
  if (existing) return existing;
  const created: GraphNode = { id, label: label || id };
  nodeById.set(id, created);
  nodes.push(created);
  return created;
}

function extractFlowLikeGraph(
  model: FlowchartModel | AgentflowModel,
  mode: AsciiRenderMode
): NormalizedGraph {
  const nodes: GraphNode[] = [];
  const nodeById = new Map<string, GraphNode>();
  const groups: GraphGroup[] = [];
  const edges: GraphEdge[] = [];

  for (const [id, rawNode] of mapEntries<string, { text?: string; id?: string }>(model.nodes)) {
    const label = sanitizeLabel(rawNode.text ?? id, mode) || id;
    ensureNode(nodeById, nodes, id, label);
  }
  if ('connectors' in model) {
    for (const [id, rawConn] of mapEntries<string, { text?: string }>(model.connectors)) {
      const label = sanitizeLabel(rawConn.text ?? id, mode) || id;
      ensureNode(nodeById, nodes, id, label);
    }
  }
  for (const sg of asArray<{ id: string; title?: string; nodes?: string[] }>(model.subgraphs)) {
    const members = asArray<string>(sg.nodes);
    const label = sanitizeLabel(sg.title || sg.id, mode) || sg.id;
    groups.push({ id: sg.id, label, members });
    for (const memberId of members) {
      const n = nodeById.get(memberId);
      if (n && !n.group) n.group = sg.id;
    }
  }
  for (const edge of asArray<{
    start: string;
    end: string;
    text?: string;
    stroke?: string;
  }>(model.edges)) {
    ensureNode(nodeById, nodes, edge.start, sanitizeLabel(edge.start, mode));
    ensureNode(nodeById, nodes, edge.end, sanitizeLabel(edge.end, mode));
    edges.push({
      from: edge.start,
      to: edge.end,
      label: sanitizeLabel(edge.text, mode),
      dashed: edge.stroke === 'dotted',
    });
  }

  return {
    title: model.title ? sanitizeLabel(model.title, mode) : undefined,
    direction: normalizeDirection(model.direction),
    nodes,
    nodeById,
    edges,
    groups,
  };
}

function extractStateGraph(model: StateModel, mode: AsciiRenderMode): NormalizedGraph {
  const nodes: GraphNode[] = [];
  const nodeById = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const groups: GraphGroup[] = [];

  for (const [id, st] of mapEntries<string, StateModel['states'] extends Map<string, infer V> ? V : never>(
    model.states
  )) {
    const isStartOrEnd = st.type === 'start' || st.type === 'end' || id.endsWith('_start') || id.endsWith('_end');
    let label = id;
    if (isStartOrEnd) {
      label = mode === 'ascii' ? '(*)' : '●';
    } else if (typeof st.description === 'string' && st.description.trim()) {
      label = sanitizeLabel(st.description, mode);
    } else if (Array.isArray(st.descriptions) && st.descriptions.length > 0) {
      label = sanitizeLabel(st.descriptions.join(' '), mode);
    }
    ensureNode(nodeById, nodes, id, label);
    const subDocs = asArray(st.doc);
    const members: string[] = [];
    for (const stmt of subDocs) {
      if (typeof stmt !== 'object' || stmt === null) continue;
      if (stmt.stmt === 'state' && stmt.id) {
        ensureNode(nodeById, nodes, stmt.id, sanitizeLabel(stmt.id, mode));
        members.push(stmt.id);
      } else if (stmt.stmt === 'relation' && stmt.state1 && stmt.state2) {
        ensureNode(nodeById, nodes, stmt.state1.id, sanitizeLabel(stmt.state1.id, mode));
        ensureNode(nodeById, nodes, stmt.state2.id, sanitizeLabel(stmt.state2.id, mode));
        members.push(stmt.state1.id, stmt.state2.id);
        edges.push({
          from: stmt.state1.id,
          to: stmt.state2.id,
          label: sanitizeLabel(stmt.description, mode),
          dashed: false,
        });
      }
    }
    if (members.length > 0) {
      const uniqueMembers = Array.from(new Set(members));
      groups.push({ id, label: sanitizeLabel(id, mode), members: uniqueMembers });
      for (const mId of uniqueMembers) {
        const mn = nodeById.get(mId);
        if (mn && !mn.group) mn.group = id;
      }
    }
  }
  for (const rel of asArray(model.relations)) {
    const startEndFallback = (id: string): string =>
      id.endsWith('_start') || id.endsWith('_end') ? (mode === 'ascii' ? '(*)' : '●') : sanitizeLabel(id, mode);
    ensureNode(nodeById, nodes, rel.id1, startEndFallback(rel.id1));
    ensureNode(nodeById, nodes, rel.id2, startEndFallback(rel.id2));
    edges.push({
      from: rel.id1,
      to: rel.id2,
      label: sanitizeLabel(rel.relationTitle, mode),
      dashed: false,
    });
  }

  return {
    title: model.title ? sanitizeLabel(model.title, mode) : undefined,
    direction: normalizeDirection(model.direction),
    nodes,
    nodeById,
    edges,
    groups,
  };
}

function extractArchitectureGraph(model: ArchitectureModel, mode: AsciiRenderMode): NormalizedGraph {
  const nodes: GraphNode[] = [];
  const nodeById = new Map<string, GraphNode>();
  const groups: GraphGroup[] = [];
  const groupMembers = new Map<string, string[]>();

  for (const [id, grp] of mapEntries<string, ArchitectureModel['groups'] extends Map<string, infer V> ? V : never>(
    model.groups
  )) {
    const members: string[] = [];
    groupMembers.set(id, members);
    groups.push({ id, label: sanitizeLabel(grp.title || id, mode) || id, members });
  }
  for (const [id, n] of mapEntries<string, ArchitectureModel['nodes'] extends Map<string, infer V> ? V : never>(
    model.nodes
  )) {
    const rawLabel = n.type === 'service' ? n.title || id : id;
    const node = ensureNode(nodeById, nodes, id, sanitizeLabel(rawLabel, mode) || id);
    if (n.in) {
      node.group = n.in;
      const members = groupMembers.get(n.in);
      if (members) members.push(id);
    }
  }
  const edges: GraphEdge[] = [];
  for (const e of asArray(model.edges)) {
    ensureNode(nodeById, nodes, e.lhsId, sanitizeLabel(e.lhsId, mode));
    ensureNode(nodeById, nodes, e.rhsId, sanitizeLabel(e.rhsId, mode));
    edges.push({
      from: e.lhsId,
      to: e.rhsId,
      label: sanitizeLabel(e.title, mode),
      dashed: false,
    });
  }

  return {
    title: model.title ? sanitizeLabel(model.title, mode) : undefined,
    direction: 'LR',
    nodes,
    nodeById,
    edges,
    groups,
  };
}

function extractBlockGraph(model: BlockModel, mode: AsciiRenderMode): NormalizedGraph {
  const nodes: GraphNode[] = [];
  const nodeById = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];
  const groups: GraphGroup[] = [];

  const visit = (blk: Block): void => {
    if (blk.type === 'space' || blk.type === 'edge') return;
    if (Array.isArray(blk.children) && blk.children.length > 0 && blk.id !== 'root') {
      const members: string[] = [];
      for (const child of blk.children) {
        if (child.type !== 'space' && child.type !== 'edge') {
          members.push(child.id);
        }
        visit(child);
      }
      if (members.length > 0) {
        groups.push({ id: blk.id, label: sanitizeLabel(blk.label || blk.id, mode), members });
      }
      return;
    }
    if (blk.id && blk.id !== 'root') {
      ensureNode(nodeById, nodes, blk.id, sanitizeLabel(blk.label || blk.id, mode));
    }
  };

  for (const blk of asArray<Block>(model.blocks)) visit(blk);
  for (const [id, blk] of mapEntries<string, Block>(model.byId)) {
    if (id !== 'root' && blk.type !== 'space' && blk.type !== 'edge' && (!blk.children || blk.children.length === 0)) {
      ensureNode(nodeById, nodes, id, sanitizeLabel(blk.label || id, mode));
    }
  }
  for (const e of asArray<Block>(model.edges)) {
    if (e.start && e.end) {
      ensureNode(nodeById, nodes, e.start, sanitizeLabel(e.start, mode));
      ensureNode(nodeById, nodes, e.end, sanitizeLabel(e.end, mode));
      edges.push({
        from: e.start,
        to: e.end,
        label: sanitizeLabel(e.label, mode),
        dashed: e.pattern === 'dotted',
      });
    }
  }

  return {
    title: model.title ? sanitizeLabel(model.title, mode) : undefined,
    direction: 'LR',
    nodes,
    nodeById,
    edges,
    groups,
  };
}

function computeTopologicalRanks(graph: NormalizedGraph): {
  ranks: GraphNode[][];
  rankOf: Map<string, number>;
  backEdges: Set<GraphEdge>;
} {
  const adj = new Map<string, GraphEdge[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    if (e.from === e.to) continue;
    adj.get(e.from)?.push(e);
  }

  // DFS cycle detection to avoid infinite rank loops
  const color = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<GraphEdge>();
  const dfs = (id: string): void => {
    color.set(id, 1);
    for (const e of adj.get(id) ?? []) {
      const c = color.get(e.to) ?? 0;
      if (c === 1) {
        backEdges.add(e);
      } else if (c === 0) {
        dfs(e.to);
      }
    }
    color.set(id, 2);
  };
  for (const n of graph.nodes) {
    if ((color.get(n.id) ?? 0) === 0) dfs(n.id);
  }

  const rankOf = new Map<string, number>();
  for (const n of graph.nodes) rankOf.set(n.id, 0);

  const dagEdges = graph.edges.filter((e) => e.from !== e.to && !backEdges.has(e));
  for (let iter = 0; iter < graph.nodes.length; iter++) {
    let changed = false;
    for (const e of dagEdges) {
      const next = (rankOf.get(e.from) ?? 0) + 1;
      if (next > (rankOf.get(e.to) ?? 0)) {
        rankOf.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const rankMap = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) {
    const r = rankOf.get(n.id) ?? 0;
    const bucket = rankMap.get(r);
    if (bucket) bucket.push(n);
    else rankMap.set(r, [n]);
  }
  const sortedKeys = Array.from(rankMap.keys()).sort((a, b) => a - b);
  const ranks = sortedKeys.map((k) => rankMap.get(k) ?? []);
  return { ranks, rankOf, backEdges };
}

function renderDirectedGraph(
  graph: NormalizedGraph,
  diagramType: DiagramType,
  mode: AsciiRenderMode,
  maxWidth: number
): AsciiRenderResult {
  const g = getGlyphs(mode);
  const lines: string[] = [];
  let fallbackReason: string | undefined;

  if (graph.title) {
    lines.push(...renderBox([graph.title], Math.min(maxWidth - 4, displayWidth(graph.title)), g));
  }

  if (graph.nodes.length === 0) {
    lines.push(...renderSectionCard(diagramType, ['(empty diagram)'], maxWidth, g));
    return finalizeResult(lines, diagramType, mode, maxWidth);
  }

  // Swimlane / explicit groups: render framed lane cards plus cross-lane edge summary
  if (graph.groups.length > 0 && diagramType === 'swimlane') {
    const nodeToGroup = new Map<string, string>();
    for (const grp of graph.groups) {
      for (const mId of grp.members) nodeToGroup.set(mId, grp.id);
    }

    for (const grp of graph.groups) {
      const grpNodes = grp.members
        .map((id) => graph.nodeById.get(id))
        .filter((n): n is GraphNode => Boolean(n));
      const internalEdges = graph.edges.filter(
        (e) => nodeToGroup.get(e.from) === grp.id && nodeToGroup.get(e.to) === grp.id
      );
      const body: string[] = [];
      if (grpNodes.length === 0) {
        body.push('(empty lane)');
      } else {
        const subGraph: NormalizedGraph = {
          direction: 'LR',
          nodes: grpNodes,
          nodeById: new Map(grpNodes.map((n) => [n.id, n])),
          edges: internalEdges,
          groups: [],
        };
        const subLines = renderRankChain(subGraph, Math.max(16, maxWidth - 6), g, false);
        body.push(...subLines.lines);
      }
      lines.push(...renderSectionCard(grp.label, body, maxWidth, g));
    }

    const crossEdges = graph.edges.filter(
      (e) => nodeToGroup.get(e.from) !== nodeToGroup.get(e.to)
    );
    const ungrouped = graph.nodes.filter((n) => !nodeToGroup.has(n.id));
    if (ungrouped.length > 0) {
      lines.push(
        ...renderSectionCard(
          'Nodes',
          ungrouped.map((n) => `${g.bullet} ${n.label}`),
          maxWidth,
          g
        )
      );
    }
    if (crossEdges.length > 0) {
      lines.push(
        ...renderSectionCard(
          'Flows',
          crossEdges.map((e) => formatEdgeSummary(e, graph.nodeById, g)),
          maxWidth,
          g
        )
      );
    }
    return finalizeResult(lines, diagramType, mode, maxWidth);
  }

  // Non-swimlane graphs with groups: show compact group legend before layered DAG
  if (graph.groups.length > 0) {
    for (const grp of graph.groups) {
      const names = grp.members
        .map((id) => graph.nodeById.get(id)?.label ?? id)
        .join(', ');
      lines.push(truncateToWidth(`[${grp.label}]: ${names}`, maxWidth, g.ellipsis));
    }
    lines.push('');
  }

  const preferHorizontal =
    graph.direction === 'LR' ||
    graph.direction === 'RL' ||
    (diagramType === 'block' && graph.nodes.length <= 4);
  const rendered = renderRankChain(graph, maxWidth, g, preferHorizontal);
  lines.push(...rendered.lines);
  if (rendered.overflowFallback) {
    fallbackReason = 'horizontal layout exceeded maxWidth; switched to vertical layered layout';
  }
  return finalizeResult(lines, diagramType, mode, maxWidth, fallbackReason);
}

function formatEdgeSummary(
  edge: GraphEdge,
  nodeById: Map<string, GraphNode>,
  g: Glyphs
): string {
  const fromLabel = nodeById.get(edge.from)?.label ?? edge.from;
  const toLabel = nodeById.get(edge.to)?.label ?? edge.to;
  const arrow = edge.dashed ? g.dashedR : g.arrowR;
  return edge.label
    ? `${fromLabel} ${arrow} (${edge.label}) ${toLabel}`
    : `${fromLabel} ${arrow} ${toLabel}`;
}

function renderRankChain(
  graph: NormalizedGraph,
  maxWidth: number,
  g: Glyphs,
  preferHorizontal: boolean
): { lines: string[]; overflowFallback: boolean } {
  const { ranks, rankOf, backEdges } = computeTopologicalRanks(graph);
  const orderedRanks = graph.direction === 'RL' || graph.direction === 'BT' ? [...ranks].reverse() : ranks;

  // Attempt single horizontal row when each rank has 1 node and total width fits
  if (preferHorizontal && orderedRanks.every((r) => r.length === 1)) {
    const boxes = orderedRanks.map((r) => {
      const label = r[0].label;
      const inner = Math.min(Math.max(1, displayWidth(label)), Math.max(4, Math.floor((maxWidth - 10) / orderedRanks.length)));
      return renderBox(wrapToWidth(label, inner, g), inner, g);
    });
    const connector = ` ${g.arrowR} `;
    const totalWidth =
      boxes.reduce((acc, b) => acc + displayWidth(b[0] ?? ''), 0) +
      Math.max(0, boxes.length - 1) * displayWidth(connector);

    if (totalWidth <= maxWidth) {
      const parts: string[][] = [];
      for (let i = 0; i < boxes.length; i++) {
        parts.push(boxes[i]);
        if (i < boxes.length - 1) {
          const fromId = orderedRanks[i][0].id;
          const toId = orderedRanks[i + 1][0].id;
          const direct = graph.edges.find((e) => e.from === fromId && e.to === toId);
          const midLine = direct?.dashed ? ` ${g.dashedR} ` : connector;
          const h = boxes[i].length;
          const arrowCol = Array.from({ length: h }, (_, idx) =>
            idx === Math.floor(h / 2) ? midLine : ' '.repeat(displayWidth(midLine))
          );
          parts.push(arrowCol);
        }
      }
      const out = joinHorizontal(parts, '');
      const extraEdges = graph.edges.filter((e) => {
        const rf = rankOf.get(e.from) ?? 0;
        const rt = rankOf.get(e.to) ?? 0;
        return e.label.length > 0 || backEdges.has(e) || e.from === e.to || Math.abs(rt - rf) !== 1;
      });
      if (extraEdges.length > 0) {
        out.push('');
        for (const e of extraEdges) {
          out.push(truncateToWidth(`${g.bullet} ${formatEdgeSummary(e, graph.nodeById, g)}`, maxWidth, g.ellipsis));
        }
      }
      return { lines: out, overflowFallback: false };
    }
  }

  // Vertical layered rank layout (wraps boxes within each rank so width never overflows maxWidth)
  const out: string[] = [];
  const gap = '  ';
  const gapW = displayWidth(gap);

  for (let rIdx = 0; rIdx < orderedRanks.length; rIdx++) {
    const rank = orderedRanks[rIdx];
    const maxBoxInner = Math.max(4, maxWidth - 4);
    const rankBoxes = rank.map((n) => {
      const inner = Math.min(maxBoxInner, Math.max(1, displayWidth(n.label)));
      return renderBox(wrapToWidth(n.label, inner, g), inner, g);
    });

    // Pack boxes into rows <= maxWidth
    let row: string[][] = [];
    let rowW = 0;
    for (const box of rankBoxes) {
      const bw = displayWidth(box[0] ?? '');
      const addW = row.length === 0 ? bw : gapW + bw;
      if (row.length > 0 && rowW + addW > maxWidth) {
        out.push(...joinHorizontal(row, gap));
        row = [box];
        rowW = bw;
      } else {
        row.push(box);
        rowW += addW;
      }
    }
    if (row.length > 0) {
      out.push(...joinHorizontal(row, gap));
    }

    if (rIdx < orderedRanks.length - 1) {
      const nextRankIds = new Set(orderedRanks[rIdx + 1].map((n) => n.id));
      const rankIds = new Set(rank.map((n) => n.id));
      const edgesBetween = graph.edges.filter(
        (e) =>
          (rankIds.has(e.from) && nextRankIds.has(e.to)) ||
          (rankIds.has(e.to) && nextRankIds.has(e.from))
      );
      const firstBoxW = displayWidth(rankBoxes[0]?.[0] ?? '   ');
      const stemPad = ' '.repeat(Math.min(Math.max(1, Math.floor(firstBoxW / 2)), maxWidth - 2));
      const labeled = edgesBetween.find((e) => e.label.length > 0);
      out.push(`${stemPad}${g.v}${labeled ? ` ${truncateToWidth(labeled.label, maxWidth - stemPad.length - 3, g.ellipsis)}` : ''}`);
      out.push(`${stemPad}${g.arrowD}`);
    }
  }

  // Always list edges explicitly when there are labels, branching, cycles, or skipped ranks
  const needsEdgeList =
    graph.edges.length > 0 &&
    (orderedRanks.some((r) => r.length > 1) ||
      graph.edges.some((e) => e.label.length > 0 || backEdges.has(e) || e.from === e.to || Math.abs((rankOf.get(e.to) ?? 0) - (rankOf.get(e.from) ?? 0)) > 1));
  if (needsEdgeList) {
    out.push('');
    for (const e of graph.edges) {
      out.push(truncateToWidth(`${g.bullet} ${formatEdgeSummary(e, graph.nodeById, g)}`, maxWidth, g.ellipsis));
    }
  }

  return {
    lines: out,
    overflowFallback: preferHorizontal,
  };
}

// ---------------------------------------------------------------------------
// Family 2: Sequence Diagram
// ---------------------------------------------------------------------------

function isDottedSeqType(type: number | undefined): boolean {
  if (type === undefined) return false;
  return (
    type === 1 ||
    type === 4 ||
    type === 6 ||
    type === 25 ||
    type === 34 ||
    (type >= 51 && type <= 58)
  );
}

function renderSequence(
  model: SequenceModel,
  mode: AsciiRenderMode,
  maxWidth: number
): AsciiRenderResult {
  const g = getGlyphs(mode);
  const actors = mapEntries<string, { name: string; description?: string }>(model.actors).map(
    ([key, actor]) => ({
      id: key,
      label: sanitizeLabel(actor.description || actor.name || key, mode) || key,
    })
  );
  const actorIdx = new Map<string, number>();
  actors.forEach((a, i) => actorIdx.set(a.id, i));

  const messages = asArray(model.messages).filter(
    (m) => typeof m.from === 'string' && typeof m.to === 'string' && m.from.length > 0 && m.to.length > 0
  );

  const lines: string[] = [];
  if (model.title) {
    const t = sanitizeLabel(model.title, mode);
    lines.push(...renderBox([t], Math.min(maxWidth - 4, displayWidth(t)), g));
  }

  if (actors.length === 0) {
    lines.push(...renderSectionCard('sequence', ['(no participants)'], maxWidth, g));
    return finalizeResult(lines, 'sequence', mode, maxWidth);
  }

  const slotWidth = Math.floor((maxWidth - Math.max(0, actors.length - 1)) / actors.length);
  if (slotWidth < 6) {
    // Graceful transcript fallback when too many actors for maxWidth
    const body = messages.map((m, i) => {
      const from = actors[actorIdx.get(m.from!) ?? -1]?.label ?? m.from!;
      const to = actors[actorIdx.get(m.to!) ?? -1]?.label ?? m.to!;
      const txt = typeof m.message === 'string' ? sanitizeLabel(m.message, mode) : '';
      const arrow = isDottedSeqType(m.type) ? g.dashedR : g.arrowR;
      return `[${i + 1}] ${from} ${arrow} ${to}${txt ? `: ${txt}` : ''}`;
    });
    lines.push(...renderSectionCard('sequence', body.length > 0 ? body : ['(no messages)'], maxWidth, g));
    return finalizeResult(
      lines,
      'sequence',
      mode,
      maxWidth,
      'too many sequence actors for column layout; rendered compact transcript'
    );
  }

  const boxInner = Math.max(2, Math.min(18, slotWidth - 4));
  const boxWidth = boxInner + 4;
  const colGap = actors.length > 1 ? Math.max(1, Math.min(6, Math.floor((maxWidth - actors.length * boxWidth) / (actors.length - 1)))) : 0;
  const step = boxWidth + colGap;
  const centers = actors.map((_, i) => i * step + Math.floor(boxWidth / 2));
  const totalCanvasW = Math.min(maxWidth, centers[centers.length - 1] + Math.ceil(boxWidth / 2) + 6);

  const sq = mode === 'ascii'
    ? { tl: '+', tr: '+', bl: '+', br: '+' }
    : { tl: '┌', tr: '┐', bl: '└', br: '┘' };
  const seqGlyphs: Glyphs = { ...g, tl: sq.tl, tr: sq.tr, bl: sq.bl, br: sq.br };
  const headerBoxes = actors.map((a) => renderBox([a.label], boxInner, seqGlyphs));
  lines.push(...joinHorizontal(headerBoxes, ' '.repeat(colGap)));

  const buildLifelineRow = (): string[] => {
    const row = Array.from({ length: totalCanvasW }, () => ' ');
    for (const c of centers) {
      if (c < row.length) row[c] = g.v;
    }
    return row;
  };

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const fi = actorIdx.get(m.from!) ?? 0;
    const ti = actorIdx.get(m.to!) ?? 0;
    const text = typeof m.message === 'string' ? sanitizeLabel(m.message, mode) : '';
    const labelText = `[${i + 1}]${text ? ` ${text}` : ''}`;
    const dotted = isDottedSeqType(m.type);
    const stroke = dotted ? g.dashH : g.lineH;

    // Label row placed at left edge of arrow span
    const leftC = Math.min(centers[fi], centers[ti]);
    const rightC = Math.max(centers[fi], centers[ti]);
    const labelRow = buildLifelineRow();
    const labelStart = fi === ti ? Math.min(centers[fi] + 1, totalCanvasW - 1) : leftC + 1;
    const labelMax = Math.max(1, maxWidth - labelStart);
    const clippedLabel = truncateToWidth(labelText, labelMax, g.ellipsis);
    lines.push(placeTextOnLifeline(labelRow, labelStart, clippedLabel, maxWidth));

    // Arrow row
    const arrowRow = buildLifelineRow();
    if (fi === ti) {
      const c = centers[fi];
      const selfStr = dotted ? `${g.dashH}${g.headL}${g.dashH}` : `${g.lineH}${g.headL}${g.lineH}`;
      const renderedSelf = placeTextOnLifeline(arrowRow, c, `${g.lt}${selfStr}`, maxWidth);
      lines.push(renderedSelf);
    } else if (fi < ti) {
      for (let x = leftC + 1; x < rightC; x++) {
        arrowRow[x] = stroke;
      }
      if (rightC - 1 > leftC) arrowRow[rightC - 1] = g.headR;
      if ((m.type === 33 || m.type === 34) && leftC + 1 < rightC) {
        arrowRow[leftC + 1] = g.headL;
      }
      lines.push(arrowRow.join('').trimEnd());
    } else {
      for (let x = leftC + 1; x < rightC; x++) {
        arrowRow[x] = stroke;
      }
      if (leftC + 1 < rightC) arrowRow[leftC + 1] = g.headL;
      if ((m.type === 33 || m.type === 34) && rightC - 1 > leftC) {
        arrowRow[rightC - 1] = g.headR;
      }
      lines.push(arrowRow.join('').trimEnd());
    }
  }

  lines.push(buildLifelineRow().join('').trimEnd());
  lines.push(...joinHorizontal(headerBoxes, ' '.repeat(colGap)));
  return finalizeResult(lines, 'sequence', mode, maxWidth);
}

function placeTextOnLifeline(
  baseCells: string[],
  startCol: number,
  text: string,
  maxWidth: number
): string {
  // Rebuild row tracking exact display columns so CJK double-width chars never shift downstream lifelines!
  const cellAt = new Map<number, string>();
  baseCells.forEach((ch, col) => {
    if (ch !== ' ') cellAt.set(col, ch);
  });

  const textW = displayWidth(text);
  const endCol = startCol + textW;
  // Clear cells covered by the text span (including trailing wide char col)
  for (let c = startCol; c < endCol; c++) {
    cellAt.delete(c);
  }
  const textEnd = Math.min(maxWidth, Math.max(baseCells.length, endCol));
  const out: string[] = [];
  let col = 0;
  let wroteText = false;
  while (col < textEnd) {
    if (col === startCol && !wroteText) {
      out.push(text);
      col += textW;
      wroteText = true;
      continue;
    }
    out.push(cellAt.get(col) ?? ' ');
    col += 1;
  }
  return out.join('').trimEnd();
}

// ---------------------------------------------------------------------------
// Family 3: Hierarchical Trees (mindmap, treeView, ishikawa)
// ---------------------------------------------------------------------------

interface GenericTreeNode {
  label: string;
  children: GenericTreeNode[];
}

function renderTreeNodes(
  roots: GenericTreeNode[],
  diagramType: DiagramType,
  mode: AsciiRenderMode,
  maxWidth: number,
  title?: string
): AsciiRenderResult {
  const g = getGlyphs(mode);
  const lines: string[] = [];
  if (title) {
    lines.push(truncateToWidth(title, maxWidth, g.ellipsis));
    lines.push(g.h.repeat(Math.min(maxWidth, Math.max(4, displayWidth(title)))));
  }

  const visit = (node: GenericTreeNode, prefix: string, isLast: boolean, isRoot: boolean): void => {
    if (isRoot) {
      lines.push(truncateToWidth(node.label, maxWidth, g.ellipsis));
    } else {
      const connector = isLast ? g.treeEnd : g.treeMid;
      lines.push(truncateToWidth(`${prefix}${connector}${node.label}`, maxWidth, g.ellipsis));
    }
    const childPrefix = isRoot ? '' : prefix + (isLast ? '    ' : g.treePipe);
    node.children.forEach((child, idx) => {
      visit(child, childPrefix, idx === node.children.length - 1, false);
    });
  };

  if (roots.length === 0) {
    lines.push(...renderSectionCard(diagramType, ['(empty tree)'], maxWidth, g));
  } else {
    roots.forEach((root, idx) => visit(root, '', idx === roots.length - 1, true));
  }
  return finalizeResult(lines, diagramType, mode, maxWidth);
}

function convertMindmapNode(node: MindmapNode, mode: AsciiRenderMode): GenericTreeNode {
  return {
    label: sanitizeLabel(node.descr || node.nodeId, mode) || node.nodeId,
    children: asArray<MindmapNode>(node.children).map((c) => convertMindmapNode(c, mode)),
  };
}

function renderMindmap(model: MindmapModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const all = asArray<MindmapNode>(model.nodes);
  // P-001 / empirical catch: `nodes` is flat AND nested via `children`; traverse only root(s)!
  const rootNodes = all.filter((n) => n.isRoot);
  const roots = (rootNodes.length > 0 ? rootNodes : all.slice(0, 1)).map((n) => convertMindmapNode(n, mode));
  return renderTreeNodes(roots, 'mindmap', mode, maxWidth, model.title ? sanitizeLabel(model.title, mode) : undefined);
}

function convertTreeViewNode(node: TreeNode, mode: AsciiRenderMode): GenericTreeNode {
  const base = sanitizeLabel(node.name, mode) || node.name;
  const label = node.nodeType === 'directory' && !base.endsWith('/') ? `${base}/` : base;
  return {
    label,
    children: asArray<TreeNode>(node.children).map((c) => convertTreeViewNode(c, mode)),
  };
}

function renderTreeView(model: TreeViewModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const root = model.root;
  // Skip virtual root `{ level: -1, name: '/' }`
  const entries = root && root.level === -1 && root.name === '/' ? asArray<TreeNode>(root.children) : root ? [root] : [];
  const roots = entries.map((n) => convertTreeViewNode(n, mode));
  return renderTreeNodes(roots, 'treeView', mode, maxWidth, model.title ? sanitizeLabel(model.title, mode) : undefined);
}

function convertIshikawaNode(node: IshikawaNode, mode: AsciiRenderMode): GenericTreeNode {
  return {
    label: sanitizeLabel(node.text, mode) || node.text,
    children: asArray<IshikawaNode>(node.children).map((c) => convertIshikawaNode(c, mode)),
  };
}

function renderIshikawa(model: IshikawaModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const roots = model.root ? [convertIshikawaNode(model.root, mode)] : [];
  return renderTreeNodes(
    roots,
    'ishikawa',
    mode,
    maxWidth,
    model.title ? sanitizeLabel(model.title, mode) : 'Ishikawa'
  );
}

// ---------------------------------------------------------------------------
// Family 4: Quantitative & Board (pie, xychart, gantt, kanban)
// ---------------------------------------------------------------------------

function renderPie(model: PieModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const entries = mapEntries<string, number>(model.sections).map(([label, value]) => ({
    label: sanitizeLabel(label, mode) || label,
    value: typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0,
  }));
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Pie';
  if (entries.length === 0) {
    return finalizeResult(renderSectionCard(title, ['(no slices)'], maxWidth, g), 'pie', mode, maxWidth);
  }
  const total = entries.reduce((sum, e) => sum + e.value, 0) || 1;
  const innerW = Math.max(20, maxWidth - 4);
  const labelCap = Math.max(8, Math.floor(innerW * 0.38));
  const labelW = Math.min(labelCap, entries.reduce((m, e) => Math.max(m, displayWidth(e.label)), 0));
  const valStrs = entries.map((e) => {
    const pct = ((e.value / total) * 100).toFixed(1) + '%';
    return model.showData ? `${pct} (${e.value})` : pct;
  });
  const valW = valStrs.reduce((m, s) => Math.max(m, displayWidth(s)), 0);
  const barW = Math.max(6, innerW - labelW - valW - 4);

  const rows = entries.map((e, i) => {
    const lbl = padToWidth(e.label, labelW, 'left', g.ellipsis);
    const bar = buildBar(e.value / total, barW, g);
    const val = padToWidth(valStrs[i], valW, 'right', g.ellipsis);
    return `${lbl} ${g.v} ${bar} ${val}`;
  });
  return finalizeResult(renderSectionCard(title, rows, maxWidth, g), 'pie', mode, maxWidth);
}

function renderXyChart(model: XyChartModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'XY Chart';
  const plots = asArray(model.plots);
  if (plots.length === 0) {
    return finalizeResult(renderSectionCard(title, ['(no series)'], maxWidth, g), 'xychart', mode, maxWidth);
  }
  const innerW = Math.max(20, maxWidth - 4);
  const body: string[] = [];

  plots.forEach((plot, idx) => {
    const heading = plot.title
      ? `${plot.type.toUpperCase()}: ${sanitizeLabel(plot.title, mode)}`
      : `${plot.type.toUpperCase()} #${idx + 1}`;
    body.push(heading);
    const pts = asArray<[string, number | undefined]>(plot.data).map(([cat, v]) => ({
      cat: sanitizeLabel(String(cat), mode),
      val: typeof v === 'number' && Number.isFinite(v) ? v : 0,
    }));
    const maxVal = pts.reduce((m, p) => Math.max(m, Math.abs(p.val)), 0) || 1;
    const labelW = Math.min(Math.max(6, Math.floor(innerW * 0.3)), pts.reduce((m, p) => Math.max(m, displayWidth(p.cat)), 0));
    const valW = pts.reduce((m, p) => Math.max(m, displayWidth(String(p.val))), 0);
    const barW = Math.max(6, innerW - labelW - valW - 5);
    for (const pt of pts) {
      const lbl = padToWidth(pt.cat, labelW, 'left', g.ellipsis);
      const ratio = Math.max(0, pt.val) / maxVal;
      const bar = buildBar(ratio, barW, g);
      const marker = plot.type === 'line' ? g.active : g.v;
      const val = padToWidth(String(pt.val), valW, 'right', g.ellipsis);
      body.push(`${lbl} ${marker} ${bar} ${val}`);
    }
    if (idx < plots.length - 1) body.push('');
  });

  return finalizeResult(renderSectionCard(title, body, maxWidth, g), 'xychart', mode, maxWidth);
}

function resolveGanttTasks(model: GanttModel): GanttTask[] {
  try {
    if (typeof model.getTasks === 'function') {
      const computed = model.getTasks();
      if (Array.isArray(computed) && computed.length > 0) return computed;
    }
  } catch {
    // Fall back to raw tasks array if date calculation fails
  }
  return asArray<GanttTask>(model.tasks);
}

function renderGantt(model: GanttModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Gantt';
  const tasks = resolveGanttTasks(model);
  if (tasks.length === 0) {
    return finalizeResult(renderSectionCard(title, ['(no tasks)'], maxWidth, g), 'gantt', mode, maxWidth);
  }

  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const t of tasks) {
    if (t.startTime instanceof Date && Number.isFinite(t.startTime.getTime())) {
      minMs = Math.min(minMs, t.startTime.getTime());
    }
    if (t.endTime instanceof Date && Number.isFinite(t.endTime.getTime())) {
      maxMs = Math.max(maxMs, t.endTime.getTime());
    }
  }
  const hasTimeline = Number.isFinite(minMs) && Number.isFinite(maxMs) && maxMs > minMs;
  const spanMs = hasTimeline ? maxMs - minMs : 1;

  const innerW = Math.max(20, maxWidth - 4);
  const nameCap = Math.max(10, Math.floor(innerW * 0.36));
  const nameW = Math.min(nameCap, tasks.reduce((m, t) => Math.max(m, displayWidth(sanitizeLabel(t.task, mode))), 0));
  const barW = Math.max(10, innerW - nameW - 8);

  const sectionOrder: string[] = [];
  const grouped = new Map<string, GanttTask[]>();
  for (const s of asArray<string>(model.sections)) {
    const key = sanitizeLabel(s, mode);
    if (!grouped.has(key)) {
      grouped.set(key, []);
      sectionOrder.push(key);
    }
  }
  for (const t of tasks) {
    const key = sanitizeLabel(t.section, mode) || 'Tasks';
    if (!grouped.has(key)) {
      grouped.set(key, []);
      sectionOrder.push(key);
    }
    grouped.get(key)!.push(t);
  }

  const body: string[] = [];
  for (const sec of sectionOrder) {
    const secTasks = grouped.get(sec) ?? [];
    if (secTasks.length === 0) continue;
    body.push(`[${sec}]`);
    for (const t of secTasks) {
      const label = padToWidth(sanitizeLabel(t.task, mode), nameW, 'left', g.ellipsis);
      const status = t.milestone ? g.milestone : t.done ? g.done : t.active ? g.active : t.crit ? g.crit : g.dot;
      if (hasTimeline && t.startTime instanceof Date && t.endTime instanceof Date) {
        const sIdx = Math.max(0, Math.min(barW - 1, Math.floor(((t.startTime.getTime() - minMs) / spanMs) * barW)));
        const eIdx = Math.max(sIdx + 1, Math.min(barW, Math.ceil(((t.endTime.getTime() - minMs) / spanMs) * barW)));
        const bar =
          g.barEmpty.repeat(sIdx) +
          g.barFull.repeat(eIdx - sIdx) +
          g.barEmpty.repeat(barW - eIdx);
        body.push(`${padToWidth(status, 3, 'left', '')} ${label} ${bar}`);
      } else {
        const rawRange = [t.raw?.start, t.raw?.end].filter(Boolean).join('..');
        body.push(`${padToWidth(status, 3, 'left', '')} ${label} ${rawRange}`);
      }
    }
  }

  return finalizeResult(renderSectionCard(title, body, maxWidth, g), 'gantt', mode, maxWidth);
}

function renderKanban(model: KanbanModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const sections = asArray(model.sections);
  const lines: string[] = [];
  if (model.title) {
    const t = sanitizeLabel(model.title, mode);
    lines.push(...renderBox([t], Math.min(maxWidth - 4, displayWidth(t)), g));
  }
  if (sections.length === 0) {
    lines.push(...renderSectionCard('kanban', ['(no columns)'], maxWidth, g));
    return finalizeResult(lines, 'kanban', mode, maxWidth);
  }

  const formatCard = (item: { label: string; assigned?: string; priority?: string }): string => {
    const parts = [`${g.bullet} ${sanitizeLabel(item.label, mode)}`];
    if (item.assigned) parts.push(`@${sanitizeLabel(item.assigned, mode)}`);
    if (item.priority) parts.push(`[${sanitizeLabel(item.priority, mode)}]`);
    return parts.join(' ');
  };

  const gap = ' ';
  const colOuterW = Math.floor((maxWidth - (sections.length - 1)) / sections.length);
  if (colOuterW >= 16) {
    const colInner = colOuterW - 4;
    const cols = sections.map((sec) => {
      const title = sanitizeLabel(sec.label || sec.id, mode);
      const cards: string[] = [];
      for (const item of asArray(sec.items)) {
        cards.push(...wrapToWidth(formatCard(item), colInner, g));
      }
      if (cards.length === 0) cards.push('(empty)');
      return renderBox(cards, colInner, g, title);
    });
    const maxH = cols.reduce((m, c) => Math.max(m, c.length), 0);
    const paddedCols = cols.map((c) => {
      if (c.length === maxH) return c;
      const fill = `${g.v}${' '.repeat(colInner + 2)}${g.v}`;
      return [...c.slice(0, -1), ...Array.from({ length: maxH - c.length }, () => fill), c[c.length - 1]];
    });
    lines.push(...joinHorizontal(paddedCols, gap));
    return finalizeResult(lines, 'kanban', mode, maxWidth);
  }

  // Stack vertically when columns would be too narrow for maxWidth
  for (const sec of sections) {
    const title = sanitizeLabel(sec.label || sec.id, mode);
    const cards = asArray(sec.items).map(formatCard);
    lines.push(...renderSectionCard(title, cards.length > 0 ? cards : ['(empty)'], maxWidth, g));
  }
  return finalizeResult(lines, 'kanban', mode, maxWidth, 'kanban columns stacked vertically to fit maxWidth');
}

// ---------------------------------------------------------------------------
// Family 5: Spatial & Remaining Diagram Types (Structured Summary Cards)
// ---------------------------------------------------------------------------

function renderWardley(model: WardleyModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Wardley Map';
  const body: string[] = [];
  const bandOf = (x: number | undefined): string => {
    const v = typeof x === 'number' && Number.isFinite(x) ? x : 0;
    if (v < 25) return 'Genesis';
    if (v < 50) return 'Custom';
    if (v < 75) return 'Product';
    return 'Commodity';
  };
  for (const n of asArray(model.nodes)) {
    const x = typeof n.x === 'number' ? Math.round(n.x) : 0;
    const y = typeof n.y === 'number' ? Math.round(n.y) : 0;
    const kind = n.className ? `[${n.className}] ` : '';
    body.push(`${g.bullet} ${kind}${sanitizeLabel(n.label || n.id, mode)} (${bandOf(x)}: x=${x}, y=${y})`);
  }
  const links = asArray(model.links);
  if (links.length > 0) {
    if (body.length > 0) body.push('');
    for (const l of links) {
      const arrow = l.dashed ? g.dashedR : g.arrowR;
      body.push(`${sanitizeLabel(l.source, mode)} ${arrow} ${sanitizeLabel(l.target, mode)}`);
    }
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty map)'], maxWidth, g), 'wardley', mode, maxWidth);
}

function renderVenn(model: VennModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Venn';
  const joiner = mode === 'ascii' ? ' & ' : ' ∩ ';
  const body: string[] = [];
  for (const s of asArray(model.subsets)) {
    const key = asArray<string>(s.sets).map((x) => sanitizeLabel(x, mode)).join(joiner);
    const lbl = s.label ? `: ${sanitizeLabel(s.label, mode)}` : '';
    body.push(`${g.bullet} {${key}} (size=${s.size})${lbl}`);
  }
  for (const tn of asArray(model.textNodes)) {
    const key = asArray<string>(tn.sets).map((x) => sanitizeLabel(x, mode)).join(joiner);
    body.push(`  ${g.dot} [${key}] ${sanitizeLabel(tn.label || tn.id, mode)}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty venn)'], maxWidth, g), 'venn', mode, maxWidth);
}

function renderC4(model: C4Model, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : `C4 ${model.c4Type ?? 'Diagram'}`;
  const body: string[] = [];
  // Empirical catch: skip virtual `{ alias: 'global' }` boundary
  const realBoundaries = asArray(model.boundaries).filter((b) => b.alias !== 'global');
  const shapes = asArray(model.shapes);
  const byBoundary = new Map<string, typeof shapes>();
  for (const s of shapes) {
    const key = s.parent?.alias && s.parent.alias !== 'global' ? s.parent.alias : '';
    const arr = byBoundary.get(key) ?? [];
    arr.push(s);
    byBoundary.set(key, arr);
  }
  for (const s of byBoundary.get('') ?? []) {
    const techn = s.techn ? ` (${sanitizeLabel(s.techn, mode)})` : '';
    body.push(`${g.bullet} [${s.kind}] ${sanitizeLabel(s.label || s.alias, mode)}${techn}`);
  }
  for (const b of realBoundaries) {
    body.push(`[Boundary: ${sanitizeLabel(b.label || b.alias, mode)}]`);
    for (const s of byBoundary.get(b.alias) ?? []) {
      const techn = s.techn ? ` (${sanitizeLabel(s.techn, mode)})` : '';
      body.push(`  ${g.bullet} [${s.kind}] ${sanitizeLabel(s.label || s.alias, mode)}${techn}`);
    }
  }
  const rels = asArray(model.rels);
  if (rels.length > 0) {
    if (body.length > 0) body.push('');
    for (const r of rels) {
      const lbl = sanitizeLabel(r.label, mode);
      body.push(`${r.from} ${g.arrowR}${lbl ? ` (${lbl})` : ''} ${r.to}`);
    }
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty C4)'], maxWidth, g), 'c4', mode, maxWidth);
}

function renderCynefin(model: CynefinModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Cynefin';
  const body: string[] = [];
  for (const [domainName, domain] of mapEntries<string, { items?: { label: string }[] }>(model.domains)) {
    body.push(`[${sanitizeLabel(domainName, mode)}]`);
    for (const item of asArray<{ label: string }>(domain.items)) {
      body.push(`  ${g.bullet} ${sanitizeLabel(item.label, mode)}`);
    }
  }
  const transitions = asArray(model.transitions);
  if (transitions.length > 0) {
    if (body.length > 0) body.push('');
    for (const tr of transitions) {
      const lbl = tr.label ? ` (${sanitizeLabel(tr.label, mode)})` : '';
      body.push(`${tr.from} ${g.arrowR}${lbl} ${tr.to}`);
    }
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty cynefin)'], maxWidth, g), 'cynefin', mode, maxWidth);
}

function renderEr(model: ErModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'ER Diagram';
  const body: string[] = [];
  // Empirical catch: entity.id is internal (e.g. 'entity-CUSTOMER-0'), Map key is SVG/display name
  const internalToKey = new Map<string, string>();
  for (const [key, ent] of mapEntries<string, ErModel['entities'] extends Map<string, infer V> ? V : never>(
    model.entities
  )) {
    internalToKey.set(ent.id, key);
    const label = sanitizeLabel(ent.alias || ent.label || key, mode) || key;
    body.push(`[${label}]`);
    for (const attr of asArray(ent.attributes)) {
      const keys = asArray<string>(attr.keys).join(',');
      body.push(`  ${g.bullet} ${attr.type} ${attr.name}${keys ? ` (${keys})` : ''}`);
    }
  }
  const rels = asArray(model.relationships);
  if (rels.length > 0) {
    if (body.length > 0) body.push('');
    for (const r of rels) {
      const a = internalToKey.get(r.entityA) ?? r.entityA;
      const b = internalToKey.get(r.entityB) ?? r.entityB;
      const role = r.roleA ? ` : ${sanitizeLabel(r.roleA, mode)}` : '';
      body.push(`${a} ${g.arrowR} ${b}${role}`);
    }
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty ER)'], maxWidth, g), 'er', mode, maxWidth);
}

function renderClass(model: ClassModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Class Diagram';
  const body: string[] = [];
  for (const [id, cls] of mapEntries<string, ClassModel['classes'] extends Map<string, infer V> ? V : never>(
    model.classes
  )) {
    body.push(`[${sanitizeLabel(cls.label || id, mode)}]`);
    for (const m of asArray<{ text?: string; id?: string }>(cls.members)) {
      body.push(`  ${g.bullet} ${sanitizeLabel(m.text || m.id, mode)}`);
    }
    for (const m of asArray<{ text?: string; id?: string }>(cls.methods)) {
      body.push(`  ${g.bullet} ${sanitizeLabel(m.text || m.id, mode)}`);
    }
  }
  const rels = asArray(model.relations);
  if (rels.length > 0) {
    if (body.length > 0) body.push('');
    for (const r of rels) {
      const lbl = r.title ? ` (${sanitizeLabel(r.title, mode)})` : '';
      body.push(`${r.id1} ${g.arrowR}${lbl} ${r.id2}`);
    }
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty class)'], maxWidth, g), 'class', mode, maxWidth);
}

function renderGit(model: GitModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Git Graph';
  const commits = mapValues<GitModel['commits'] extends Map<string, infer V> ? V : never>(model.commits).sort(
    (a, b) => a.seq - b.seq
  );
  const branches = mapEntries<string, string | null>(model.branches).map(([b]) => b);
  const body: string[] = [];
  if (branches.length > 0) {
    body.push(`Branches: ${branches.join(', ')}`);
    body.push('');
  }
  for (const c of commits) {
    const tags = asArray<string>(c.tags);
    const tagStr = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
    const msg = c.message ? ` ${sanitizeLabel(c.message, mode)}` : '';
    body.push(`${g.active} (${c.branch}) ${c.id}${msg}${tagStr}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(no commits)'], maxWidth, g), 'gitGraph', mode, maxWidth);
}

function renderTimeline(model: TimelineModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Timeline';
  const body: string[] = [];
  let lastSection = '';
  for (const p of asArray(model.periods)) {
    const sec = sanitizeLabel(p.section, mode);
    if (sec && sec !== lastSection) {
      body.push(`[${sec}]`);
      lastSection = sec;
    }
    const evs = asArray<string>(p.events).map((e) => sanitizeLabel(e, mode)).join(' | ');
    body.push(`  ${g.bullet} ${sanitizeLabel(p.text, mode)}${evs ? `: ${evs}` : ''}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty timeline)'], maxWidth, g), 'timeline', mode, maxWidth);
}

function renderJourney(model: JourneyModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'User Journey';
  const body: string[] = [];
  let lastSec = '';
  for (const t of asArray(model.tasks)) {
    const sec = sanitizeLabel(t.section, mode);
    if (sec && sec !== lastSec) {
      body.push(`[${sec}]`);
      lastSec = sec;
    }
    const bar = buildBar(Math.max(0, Math.min(5, t.score)) / 5, 5, g);
    const people = asArray<string>(t.people).join(', ');
    body.push(`  ${g.bullet} ${sanitizeLabel(t.task, mode)} ${bar} ${t.score}/5${people ? ` (${people})` : ''}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty journey)'], maxWidth, g), 'journey', mode, maxWidth);
}

function renderQuadrant(model: QuadrantModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Quadrant Chart';
  const body: string[] = [];
  if (model.xAxisLeft || model.xAxisRight) {
    body.push(`X: ${sanitizeLabel(model.xAxisLeft?.text, mode)} ${g.arrowR} ${sanitizeLabel(model.xAxisRight?.text, mode)}`);
  }
  if (model.yAxisBottom || model.yAxisTop) {
    body.push(`Y: ${sanitizeLabel(model.yAxisBottom?.text, mode)} ${g.arrowR} ${sanitizeLabel(model.yAxisTop?.text, mode)}`);
  }
  asArray(model.quadrants).forEach((q, idx) => {
    if (q?.text) body.push(`Q${idx + 1}: ${sanitizeLabel(q.text, mode)}`);
  });
  for (const p of asArray(model.points)) {
    body.push(`${g.bullet} ${sanitizeLabel(p.text?.text, mode)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty quadrant)'], maxWidth, g), 'quadrantChart', mode, maxWidth);
}

function renderRequirement(model: RequirementModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Requirements';
  const body: string[] = [];
  for (const [id, r] of mapEntries<string, RequirementModel['requirements'] extends Map<string, infer V> ? V : never>(
    model.requirements
  )) {
    body.push(`${g.bullet} [${r.type}] ${sanitizeLabel(r.name || id, mode)}${r.text ? `: ${sanitizeLabel(r.text, mode)}` : ''}`);
  }
  for (const [id, el] of mapEntries<string, RequirementModel['elements'] extends Map<string, infer V> ? V : never>(
    model.elements
  )) {
    body.push(`${g.dot} [element] ${sanitizeLabel(el.name || id, mode)} (${sanitizeLabel(el.type, mode)})`);
  }
  for (const rel of asArray(model.relations)) {
    body.push(`${rel.src} ${g.arrowR} (${sanitizeLabel(rel.type, mode)}) ${rel.dst}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty requirements)'], maxWidth, g), 'requirement', mode, maxWidth);
}

function renderSankey(model: SankeyModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Sankey';
  const links = asArray(model.links);
  const maxVal = links.reduce((m, l) => Math.max(m, l.value), 0) || 1;
  const body = links.map((l) => {
    const bar = buildBar(l.value / maxVal, 10, g);
    return `${sanitizeLabel(l.source?.id, mode)} ${g.arrowR} ${sanitizeLabel(l.target?.id, mode)} ${bar} ${l.value}`;
  });
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(no flows)'], maxWidth, g), 'sankey', mode, maxWidth);
}

function renderPacket(model: PacketModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : `Packet (${model.bitsPerRow} bits/row)`;
  const body: string[] = [];
  asArray(model.rows).forEach((row, idx) => {
    const fields = asArray(row)
      .map((blk) => `[${blk.start}-${blk.end}: ${sanitizeLabel(blk.label, mode)}]`)
      .join(' ');
    body.push(`R${idx}: ${fields}`);
  });
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty packet)'], maxWidth, g), 'packet', mode, maxWidth);
}

function renderRadar(model: RadarModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Radar';
  const axes = asArray(model.axes);
  const curves = asArray(model.curves);
  const maxVal =
    model.options?.max ??
    (curves.reduce((m, c) => Math.max(m, ...asArray<number>(c.entries)), 0) || 1);
  const body: string[] = [];
  if (axes.length > 0) {
    body.push(`Axes: ${axes.map((a) => sanitizeLabel(a.label || a.name, mode)).join(', ')}`);
  }
  for (const c of curves) {
    body.push(`[${sanitizeLabel(c.label || c.name, mode)}]`);
    asArray<number>(c.entries).forEach((v, idx) => {
      const axisName = axes[idx] ? sanitizeLabel(axes[idx].label || axes[idx].name, mode) : `#${idx + 1}`;
      body.push(`  ${axisName}: ${buildBar(v / maxVal, 10, g)} ${v}`);
    });
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty radar)'], maxWidth, g), 'radar', mode, maxWidth);
}

function convertTreemapNode(node: TreemapNode, mode: AsciiRenderMode): GenericTreeNode {
  const val = typeof node.value === 'number' ? `: ${node.value}` : '';
  return {
    label: `${sanitizeLabel(node.name, mode)}${val}`,
    children: asArray<TreemapNode>(node.children).map((c) => convertTreemapNode(c, mode)),
  };
}

function renderTreemap(model: TreemapModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const roots = asArray<TreemapNode>(model.roots).map((n) => convertTreemapNode(n, mode));
  return renderTreeNodes(roots, 'treemap', mode, maxWidth, model.title ? sanitizeLabel(model.title, mode) : undefined);
}

function formatRailroadNode(node: RailroadNode, mode: AsciiRenderMode): string {
  switch (node.type) {
    case 'terminal':
      return `"${sanitizeLabel(node.value, mode)}"`;
    case 'nonterminal':
      return sanitizeLabel(node.name, mode);
    case 'special':
      return `? ${sanitizeLabel(node.text, mode)} ?`;
    case 'sequence':
      return asArray<RailroadNode>(node.elements).map((e) => formatRailroadNode(e, mode)).join(' ');
    case 'choice':
      return '(' + asArray<RailroadNode>(node.alternatives).map((e) => formatRailroadNode(e, mode)).join(' | ') + ')';
    case 'optional':
      return `[${formatRailroadNode(node.element, mode)}]`;
    case 'repetition':
      return `{${formatRailroadNode(node.element, mode)}}`;
    default:
      return '';
  }
}

function renderRailroad(model: RailroadModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : `Railroad (${model.notation})`;
  const body = asArray(model.rules).map(
    (r) => `${sanitizeLabel(r.name, mode)} = ${formatRailroadNode(r.definition, mode)};`
  );
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(no rules)'], maxWidth, g), 'railroad', mode, maxWidth);
}

function renderEventModeling(model: EventModelingModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Event Modeling';
  const body: string[] = [];
  for (const box of asArray(model.boxes)) {
    body.push(`${g.bullet} [${box.kind}] ${sanitizeLabel(box.name || box.id, mode)} (${sanitizeLabel(box.lane?.label, mode)})`);
  }
  for (const rel of asArray(model.relations)) {
    body.push(`${sanitizeLabel(rel.source?.name || rel.source?.id, mode)} ${g.arrowR} ${sanitizeLabel(rel.target?.name || rel.target?.id, mode)}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty event model)'], maxWidth, g), 'eventmodeling', mode, maxWidth);
}

function renderUsecase(model: UsecaseModel, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  const title = model.title ? sanitizeLabel(model.title, mode) : 'Use Case';
  const body: string[] = [];
  for (const [id, actor] of mapEntries<string, { label?: string }>(model.actors)) {
    body.push(`${g.bullet} [actor] ${sanitizeLabel(actor.label || id, mode)}`);
  }
  for (const [id, uc] of mapEntries<string, { label?: string }>(model.useCases)) {
    body.push(`${g.bullet} [usecase] ${sanitizeLabel(uc.label || id, mode)}`);
  }
  for (const [id, b] of mapEntries<string, { label?: string; members?: string[] }>(model.systemBoundaries)) {
    const members = setValues<string>(b.members).length > 0 ? setValues<string>(b.members) : asArray<string>(b.members);
    body.push(`[boundary: ${sanitizeLabel(b.label || id, mode)}] ${members.join(', ')}`);
  }
  for (const rel of asArray(model.relationships)) {
    const lbl = rel.label ? ` (${sanitizeLabel(rel.label, mode)})` : '';
    body.push(`${rel.source} ${g.arrowR}${lbl} ${rel.target}`);
  }
  return finalizeResult(renderSectionCard(title, body.length > 0 ? body : ['(empty usecase)'], maxWidth, g), 'usecase', mode, maxWidth);
}

function renderInfo(diagramType: DiagramType, mode: AsciiRenderMode, maxWidth: number): AsciiRenderResult {
  const g = getGlyphs(mode);
  return finalizeResult(
    renderSectionCard('Pele Info', ['Zero-dependency Mermaid & Pele renderer'], maxWidth, g),
    diagramType,
    mode,
    maxWidth
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function renderAsciiDiagram(
  source: string,
  options: AsciiRenderOptions = {}
): AsciiRenderResult {
  const mode: AsciiRenderMode = options.mode === 'ascii' ? 'ascii' : 'unicode';
  const maxWidth = clampMaxWidth(options.maxWidth);
  const normalized = normalizeLineEndings(source);
  const detected = detectType(normalized);
  const model: DiagramModel = parse(normalized);
  const effectiveType: DiagramType = detected ?? model.type;

  switch (effectiveType) {
    case 'flowchart':
    case 'swimlane':
      return renderDirectedGraph(
        extractFlowLikeGraph(model as FlowchartModel, mode),
        effectiveType,
        mode,
        maxWidth
      );
    case 'agentflow':
      return renderDirectedGraph(
        extractFlowLikeGraph(model as AgentflowModel, mode),
        effectiveType,
        mode,
        maxWidth
      );
    case 'state':
      return renderDirectedGraph(
        extractStateGraph(model as StateModel, mode),
        effectiveType,
        mode,
        maxWidth
      );
    case 'architecture':
      return renderDirectedGraph(
        extractArchitectureGraph(model as ArchitectureModel, mode),
        effectiveType,
        mode,
        maxWidth
      );
    case 'block':
      return renderDirectedGraph(
        extractBlockGraph(model as BlockModel, mode),
        effectiveType,
        mode,
        maxWidth
      );
    case 'sequence':
      return renderSequence(model as SequenceModel, mode, maxWidth);
    case 'mindmap':
      return renderMindmap(model as MindmapModel, mode, maxWidth);
    case 'treeView':
      return renderTreeView(model as TreeViewModel, mode, maxWidth);
    case 'ishikawa':
      return renderIshikawa(model as IshikawaModel, mode, maxWidth);
    case 'pie':
      return renderPie(model as PieModel, mode, maxWidth);
    case 'xychart':
      return renderXyChart(model as XyChartModel, mode, maxWidth);
    case 'gantt':
      return renderGantt(model as GanttModel, mode, maxWidth);
    case 'kanban':
      return renderKanban(model as KanbanModel, mode, maxWidth);
    case 'wardley':
      return renderWardley(model as WardleyModel, mode, maxWidth);
    case 'venn':
      return renderVenn(model as VennModel, mode, maxWidth);
    case 'c4':
      return renderC4(model as C4Model, mode, maxWidth);
    case 'cynefin':
      return renderCynefin(model as CynefinModel, mode, maxWidth);
    case 'er':
      return renderEr(model as ErModel, mode, maxWidth);
    case 'class':
      return renderClass(model as ClassModel, mode, maxWidth);
    case 'gitGraph':
      return renderGit(model as GitModel, mode, maxWidth);
    case 'timeline':
      return renderTimeline(model as TimelineModel, mode, maxWidth);
    case 'journey':
      return renderJourney(model as JourneyModel, mode, maxWidth);
    case 'quadrantChart':
      return renderQuadrant(model as QuadrantModel, mode, maxWidth);
    case 'requirement':
      return renderRequirement(model as RequirementModel, mode, maxWidth);
    case 'sankey':
      return renderSankey(model as SankeyModel, mode, maxWidth);
    case 'packet':
      return renderPacket(model as PacketModel, mode, maxWidth);
    case 'radar':
      return renderRadar(model as RadarModel, mode, maxWidth);
    case 'treemap':
      return renderTreemap(model as TreemapModel, mode, maxWidth);
    case 'railroad':
      return renderRailroad(model as RailroadModel, mode, maxWidth);
    case 'eventmodeling':
      return renderEventModeling(model as EventModelingModel, mode, maxWidth);
    case 'usecase':
      return renderUsecase(model as UsecaseModel, mode, maxWidth);
    case 'info':
      return renderInfo(effectiveType, mode, maxWidth);
    default: {
      const g = getGlyphs(mode);
      return finalizeResult(
        renderSectionCard(effectiveType, ['Structured summary unavailable for this diagram type'], maxWidth, g),
        effectiveType,
        mode,
        maxWidth,
        `no specialized ASCII layout for "${effectiveType}"; rendered fallback card`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Optional runtime-probed terminal graphics (Kitty / iTerm2)
// ---------------------------------------------------------------------------

function isPngBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function encodeKittyGraphic(png: Buffer): string {
  const b64 = png.toString('base64');
  const chunkSize = 4096;
  const parts: string[] = [];
  for (let offset = 0; offset < b64.length; offset += chunkSize) {
    const chunk = b64.slice(offset, offset + chunkSize);
    const hasMore = offset + chunkSize < b64.length ? 1 : 0;
    const header = offset === 0 ? `f=100,a=T,m=${hasMore}` : `m=${hasMore}`;
    parts.push(`\x1b_G${header};${chunk}\x1b\\`);
  }
  return parts.join('');
}

function encodeIterm2Graphic(png: Buffer): string {
  return `\x1b]1337;File=inline=1;size=${png.length}:${png.toString('base64')}\x07`;
}

function tryRasterizeWithRsvg(svg: string): Buffer | null {
  try {
    const probe = spawnSync('rsvg-convert', ['--version'], {
      stdio: 'ignore',
      timeout: 2000,
    });
    if (probe.error || probe.status !== 0) return null;

    const rendered = spawnSync('rsvg-convert', ['-f', 'png'], {
      input: svg,
      maxBuffer: 20 * 1024 * 1024,
      timeout: 10000,
    });
    if (rendered.error || rendered.status !== 0) return null;
    const buf = Buffer.isBuffer(rendered.stdout)
      ? rendered.stdout
      : Buffer.from(rendered.stdout ?? '');
    return isPngBuffer(buf) ? buf : null;
  } catch {
    return null;
  }
}

interface ResvgCtor {
  new (svg: string): { render(): { asPng(): Uint8Array | Buffer } };
}

function tryRasterizeWithResvgJs(svg: string): Buffer | null {
  try {
    // Dynamic runtime lookup so esbuild never bundles or resolves the optional package.
    const runtimePkg = '@resvg/' + 'resvg-js';
    const baseFile = path.join(process.cwd(), 'package.json');
    const req = createRequire(baseFile);
    const mod = req(runtimePkg) as { Resvg?: ResvgCtor } | undefined;
    if (typeof mod?.Resvg !== 'function') return null;
    const bytes = new mod.Resvg(svg).render().asPng();
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    return isPngBuffer(buf) ? buf : null;
  } catch {
    return null;
  }
}

export function renderTerminalGraphic(
  svg: string,
  protocol: TerminalGraphicProtocol,
  fallbackText: string
): TerminalGraphicResult {
  if (typeof process === 'undefined' || !process.versions?.node) {
    return {
      payload: fallbackText,
      protocolUsed: 'unicode',
      fallbackReason: 'terminal rasterization requires Node.js runtime; fell back to unicode',
    };
  }

  const png = tryRasterizeWithRsvg(svg) ?? tryRasterizeWithResvgJs(svg);
  if (!png) {
    return {
      payload: fallbackText,
      protocolUsed: 'unicode',
      fallbackReason:
        'Install rsvg-convert or @resvg/resvg-js for kitty/iterm2 output; fell back to unicode.',
    };
  }

  return {
    payload: protocol === 'kitty' ? encodeKittyGraphic(png) : encodeIterm2Graphic(png),
    protocolUsed: protocol,
  };
}
