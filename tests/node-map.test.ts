import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { render } from 'pele';
import {
  escapeSvgSelectorValue,
  extractDiagramEntityMap,
} from '../src/core/node-map.js';
import {
  mountNodeInspector,
  toFileUriLike,
  type HostCapabilitiesSummary,
  type InspectorAppClient,
} from '../src/apps/node-inspector.js';

interface Listener {
  (event: FakeEvent): void;
}

interface FakeEvent {
  type: string;
  target: FakeElement | FakeDocument | null;
  relatedTarget?: FakeElement | null;
  pointerId?: number;
  clientX?: number;
  clientY?: number;
  button?: number;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  key?: string;
  defaultPrevented?: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

function makeEvent(type: string, init: Partial<FakeEvent> = {}): FakeEvent {
  const ev: FakeEvent = {
    type,
    target: init.target ?? null,
    relatedTarget: init.relatedTarget ?? null,
    pointerId: init.pointerId ?? 1,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
    shiftKey: init.shiftKey ?? false,
    metaKey: init.metaKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    key: init.key,
    defaultPrevented: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {},
  };
  return ev;
}

class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly attrs = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly style: Record<string, string> = {};
  parentElement: FakeElement | null = null;
  hidden = false;
  textContent = '';
  value = '';
  type = '';
  tabIndex = 0;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(tagName: string, ownerDocument: FakeDocument) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }

  set className(val: string) {
    this.attrs.set('class', val);
  }

  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get parentNode(): FakeElement | null {
    return this.parentElement;
  }

  get classList() {
    return {
      contains: (cls: string) => this.className.split(/\s+/).filter(Boolean).includes(cls),
    };
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: FakeElement): FakeElement {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentElement = null;
    }
    return child;
  }

  remove(): void {
    this.parentElement?.removeChild(this);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    for (const c of this.children) c.parentElement = null;
    this.children.length = 0;
    for (const n of nodes) this.appendChild(n);
  }

  contains(other: unknown): boolean {
    if (other === this) return true;
    for (const child of this.children) {
      if (child.contains(other)) return true;
    }
    return false;
  }

  matchesSelector(selector: string): boolean {
    // Supports tag, `.class`, `[attr]`, `[attr="value"]` combinations used by inspector & node-map.
    let rest = selector.trim();
    const attrRegex = /\[([^=\]]+)(?:="((?:\\.|[^"])*)")?\]/g;
    const attrChecks: Array<{ name: string; value?: string }> = [];
    rest = rest.replace(attrRegex, (_m, name: string, val?: string) => {
      const unescaped =
        val === undefined
          ? undefined
          : val
              .replace(/\\a /g, '\n')
              .replace(/\\d /g, '\r')
              .replace(/\\c /g, '\f')
              .replace(/\\"/g, '"')
              .replace(/\\\\/g, '\\');
      attrChecks.push({ name: name.trim(), value: unescaped });
      return '';
    });

    const classMatches = rest.match(/\.([A-Za-z0-9_-]+)/g) ?? [];
    rest = rest.replace(/\.[A-Za-z0-9_-]+/g, '');
    const tag = rest.trim().toLowerCase();

    if (tag && tag !== '*' && this.tagName !== tag) return false;
    for (const cls of classMatches) {
      if (!this.classList.contains(cls.slice(1))) return false;
    }
    for (const chk of attrChecks) {
      if (!this.attrs.has(chk.name)) return false;
      if (chk.value !== undefined && this.attrs.get(chk.name) !== chk.value) return false;
    }
    return true;
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matchesSelector(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const results: FakeElement[] = [];
    const walk = (el: FakeElement) => {
      for (const child of el.children) {
        if (child.matchesSelector(selector)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
  }

  listenerCount(type: string): number {
    return (this.listeners.get(type) ?? []).length;
  }

  dispatchEvent(ev: FakeEvent): void {
    if (!ev.target) ev.target = this;
    let cur: FakeElement | null = this;
    while (cur) {
      const list = cur.listeners.get(ev.type);
      if (list) {
        for (const fn of [...list]) fn(ev);
      }
      cur = cur.parentElement;
    }
  }

  click(): void {
    this.dispatchEvent(makeEvent('click', { target: this }));
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  select(): void {}
}

class FakeDocument {
  readonly body: FakeElement;
  activeElement: FakeElement | null = null;
  private readonly listeners = new Map<string, Listener[]>();

  constructor() {
    this.body = new FakeElement('body', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
  }

  listenerCount(type: string): number {
    return (this.listeners.get(type) ?? []).length;
  }

  dispatchEvent(ev: FakeEvent): void {
    const list = this.listeners.get(ev.type);
    if (!list) return;
    for (const fn of [...list]) fn(ev);
  }
}

function createFakeSvgNode(
  doc: FakeDocument,
  classes: string,
  dataId: string
): FakeElement {
  const g = doc.createElement('g');
  g.setAttribute('class', classes);
  g.setAttribute('data-id', dataId);
  const rect = doc.createElement('rect');
  g.appendChild(rect);
  return g;
}

function setMockClipboard(writeText: (text: string) => Promise<void>): () => void {
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText } },
  });
  return () => {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'navigator', prevDescriptor);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  };
}

test('escapeSvgSelectorValue escapes quotes, backslashes, and newlines', () => {
  assert.equal(escapeSvgSelectorValue('Alpha & Beta'), 'Alpha & Beta');
  assert.equal(escapeSvgSelectorValue('A|B'), 'A|B');
  assert.equal(escapeSvgSelectorValue('a"b\\c\nd'), 'a\\"b\\\\c\\a d');
});

test('extractDiagramEntityMap covers flowchart, swimlane-beta, and agentflow-beta with lineOffset + CRLF', () => {
  const fc = extractDiagramEntityMap(
    'flowchart LR\r\n  subgraph SG ["Core"]\r\n    A["Alpha"] --> B["Beta"]\r\n  end',
    { filePath: 'docs/arch.md', blockIndex: 2, lineOffset: 10 }
  );
  assert.equal(fc.schemaVersion, 1);
  assert.equal(fc.diagramType, 'flowchart');
  assert.equal(fc.filePath, 'docs/arch.md');
  assert.equal(fc.blockIndex, 2);
  const sg = fc.entities.find((e) => e.id === 'SG');
  const nodeA = fc.entities.find((e) => e.id === 'A');
  const nodeB = fc.entities.find((e) => e.id === 'B');
  assert.equal(sg?.kind, 'subgraph');
  assert.equal(nodeA?.sourceStartLine, 12);
  assert.ok(nodeA?.neighbors.includes('B'));
  assert.ok(nodeB?.neighbors.includes('A'));

  const swim = extractDiagramEntityMap(
    `swimlane-beta LR
  subgraph User
    A["Start"] --> B["End"]
  end
  subgraph Agent
    A --> C["Render"]
    C --> B
  end`
  );
  assert.equal(swim.diagramType, 'swimlane');
  const laneUser = swim.entities.find((e) => e.id === 'User');
  assert.equal(laneUser?.kind, 'lane');
  assert.equal(laneUser?.svgSelector, 'g.pele-cluster.pele-lane[data-id="User"]');
  assert.ok(swim.entities.find((e) => e.id === 'C')?.neighbors.includes('B'));

  const af = extractDiagramEntityMap(
    `agentflow-beta
  flow sg1["Flow"]
    A["Input"] --> B["Tool"]
  end`,
    { filePath: 'docs/agent.md', lineOffset: 21 }
  );
  assert.equal(af.diagramType, 'agentflow');
  const afSg = af.entities.find((e) => e.id === 'sg1');
  const afA = af.entities.find((e) => e.id === 'A');
  const afB = af.entities.find((e) => e.id === 'B');
  assert.equal(afSg?.svgSelector, 'g.pele-cluster.pele-flow[data-id="sg1"]');
  assert.equal(afSg?.sourceStartLine, 22);
  assert.equal(afSg?.sourceEndLine, 24);
  assert.equal(afA?.sourceStartLine, 23);
  assert.equal(afB?.sourceStartLine, 23);
  assert.ok(afA?.neighbors.includes('B'));
});

test('extractDiagramEntityMap covers sequence (with autonumber), state (composite), and class', () => {
  const seq = extractDiagramEntityMap(`sequenceDiagram
  autonumber
  actor U as User
  participant S as Service
  U->>S: request
  S-->>U: response`);
  assert.equal(seq.diagramType, 'sequence');
  const u = seq.entities.find((e) => e.id === 'U');
  const s = seq.entities.find((e) => e.id === 'S');
  assert.equal(u?.kind, 'participant');
  assert.equal(u?.role, 'actor');
  assert.equal(u?.svgSelector, 'g.pele-actor[data-id="U"]');
  assert.ok(u?.neighbors.includes('S'));
  assert.ok(s?.neighbors.includes('U'));

  const st = extractDiagramEntityMap(`stateDiagram-v2
  [*] --> Idle
  state Active {
    Idle --> Running
  }
  Running --> [*]`);
  assert.equal(st.diagramType, 'state');
  const active = st.entities.find((e) => e.id === 'Active');
  const idle = st.entities.find((e) => e.id === 'Idle');
  const running = st.entities.find((e) => e.id === 'Running');
  assert.equal(active?.kind, 'subgraph');
  assert.equal(active?.svgSelector, 'g.pele-cluster.pele-state-composite[data-id="Active"]');
  assert.ok(idle?.neighbors.includes('Running'));
  assert.ok(running?.neighbors.includes('Idle'));

  const cls = extractDiagramEntityMap(`classDiagram
  namespace Core {
    class Animal
    class Dog
  }
  Animal <|-- Dog`);
  assert.equal(cls.diagramType, 'class');
  assert.equal(cls.entities.find((e) => e.id === 'Core')?.svgSelector, 'g.pele-cluster.pele-namespace[data-id="Core"]');
  assert.ok(cls.entities.find((e) => e.id === 'Animal')?.neighbors.includes('Dog'));
});

test('extractDiagramEntityMap normalizes ER Map keys, mindmap nodeIds, pie XML labels, and C4 global boundary', () => {
  const erSrc = `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE-ITEM : contains`;
  const er = extractDiagramEntityMap(erSrc);
  const erSvg = render(erSrc).svg;
  assert.equal(er.diagramType, 'er');
  const cust = er.entities.find((e) => e.id === 'CUSTOMER');
  const ord = er.entities.find((e) => e.id === 'ORDER');
  assert.ok(cust && ord);
  assert.equal(cust.kind, 'erEntity');
  assert.equal(cust.svgSelector, 'g.pele-node.pele-entity[data-id="CUSTOMER"]');
  assert.ok(erSvg.includes('data-id="CUSTOMER"'));
  assert.deepEqual(cust.neighbors, ['ORDER']);
  assert.ok(ord.neighbors.includes('CUSTOMER') && ord.neighbors.includes('LINE-ITEM'));

  const mm = extractDiagramEntityMap(`mindmap
  root((Root))
    BranchA
      Leaf1
    BranchB`);
  assert.equal(mm.diagramType, 'mindmap');
  assert.equal(mm.entities.length, 4);
  const mmRoot = mm.entities.find((e) => e.id === 'root');
  assert.equal(mmRoot?.role, 'root');
  assert.equal(mmRoot?.svgSelector, 'g.pele-node[data-id="root"]');
  assert.ok(mm.entities.find((e) => e.id === 'BranchA')?.neighbors.includes('Leaf1'));

  const pie = extractDiagramEntityMap(`pie showData
  title Split
  "Alpha & Beta" : 40
  "Gamma" : 60`);
  assert.equal(pie.diagramType, 'pie');
  assert.equal(pie.entities.length, 2);
  const ab = pie.entities.find((e) => e.id === 'Alpha & Beta');
  assert.equal(ab?.svgSelector, 'g.pele-legend-item[data-id="Alpha & Beta"]');
  assert.equal(ab?.role, 'legend');

  const c4 = extractDiagramEntityMap(`C4Context
  Person(u, "User")
  System_Boundary(b1, "App") {
    System(s, "Web")
  }
  Rel(u, s, "Uses")`);
  assert.equal(c4.diagramType, 'c4');
  assert.equal(c4.entities.some((e) => e.id === 'global'), false);
  assert.equal(c4.entities.find((e) => e.id === 'b1')?.role, 'boundary');
  assert.ok(c4.entities.find((e) => e.id === 'u')?.neighbors.includes('s'));
});

test('extractDiagramEntityMap covers cynefin, treeView, gantt, venn, ishikawa, architecture, block, kanban, wardley, and xychart', () => {
  const cy = extractDiagramEntityMap(`cynefin-beta
  complex
    "Probe"
  clear
    "Sense"`);
  assert.equal(cy.entities.find((e) => e.id === 'complex')?.svgSelector, 'g.pele-cynefin-domain[data-id="complex"]');
  assert.ok(cy.entities.find((e) => e.id === 'Probe')?.neighbors.includes('complex'));

  const tv = extractDiagramEntityMap(`treeView-beta
  src/
    renderer.ts`);
  assert.equal(tv.entities.some((e) => e.id === '/' || e.label === '/'), false);
  assert.equal(tv.entities.find((e) => e.id === 'src')?.role, 'dir');
  assert.equal(tv.entities.find((e) => e.id === 'renderer.ts')?.role, 'file');

  const gantt = extractDiagramEntityMap(`gantt
  title Plan
  section Phase 1
  Task A :done, a1, 2026-01-01, 2d
  Task B :active, a2, after a1, 3d`);
  assert.equal(gantt.entities.find((e) => e.id === 'a1')?.svgSelector, 'g.pele-task[data-id="a1"]');
  assert.equal(gantt.entities.find((e) => e.id === 'a1')?.label, 'Task A');
  assert.ok(gantt.entities.find((e) => e.id === 'a2')?.neighbors.includes('a1'));

  const venn = extractDiagramEntityMap(`venn-beta
  set A["Alpha"]
  set B["Beta"]
  union A,B["Both"]`);
  assert.equal(venn.entities.find((e) => e.id === 'A|B')?.svgSelector, 'g.pele-venn-region[data-id="A|B"]');
  assert.ok(venn.entities.find((e) => e.id === 'A|B')?.neighbors.includes('A'));

  const ish = extractDiagramEntityMap(`ishikawa
  Latency
    Network
      DNS
    CPU`);
  assert.equal(ish.entities.find((e) => e.id === 'Latency')?.svgSelector, 'g.pele-ishikawa-head[data-id="Latency"]');
  assert.equal(ish.entities.find((e) => e.id === 'Network')?.svgSelector, 'g.pele-ishikawa-category[data-id="Network"]');
  assert.equal(ish.entities.some((e) => e.id === 'DNS'), false);

  const arch = extractDiagramEntityMap(`architecture-beta
  group api(cloud)[API]
  service server(server)[Server] in api
  service db(database)[DB] in api
  server:R -- L:db`);
  assert.ok(arch.entities.find((e) => e.id === 'server')?.neighbors.includes('db'));
  assert.equal(arch.entities.find((e) => e.id === 'api')?.kind, 'subgraph');

  const blk = extractDiagramEntityMap(`block-beta
  columns 2
  A["One"] B["Two"]
  A --> B`);
  assert.ok(blk.entities.find((e) => e.id === 'A')?.neighbors.includes('B'));

  const kb = extractDiagramEntityMap(`kanban
  todo[To Do]
    t1[Fix bug]`);
  assert.equal(kb.entities.find((e) => e.id === 'todo')?.role, 'column');
  assert.equal(kb.entities.find((e) => e.id === 't1')?.role, 'card');

  const wd = extractDiagramEntityMap(`wardley-beta
  anchor User [0.95, 0.5]
  component App [0.6, 0.4]
  User -> App`);
  assert.equal(wd.entities.find((e) => e.id === 'User')?.role, 'anchor');
  assert.ok(wd.entities.find((e) => e.id === 'User')?.neighbors.includes('App'));

  const xy = extractDiagramEntityMap(`xychart-beta
  title "Perf"
  x-axis [jan, feb]
  bar [10, 20]`, { filePath: 'docs/metrics.md', blockIndex: 1 });
  assert.equal(xy.diagramType, 'xychart');
  assert.equal(xy.filePath, 'docs/metrics.md');
  assert.equal(xy.blockIndex, 1);
  assert.deepEqual(xy.entities, []);

  const invalid = extractDiagramEntityMap('not a valid diagram %%%');
  assert.deepEqual(invalid.entities, []);
});

test('mountNodeInspector handles duplicate sequence actors, edge exclusion, 5px drag dead-zone, multi-select, and Escape', () => {
  const doc = new FakeDocument();
  const stage = doc.createElement('div');
  const svg = doc.createElement('svg');
  svg.setAttribute('class', 'pele');
  const actorTop = createFakeSvgNode(doc, 'pele-node pele-actor', 'U');
  const actorFooter = createFakeSvgNode(doc, 'pele-node pele-actor pele-actor-footer', 'U');
  const serviceNode = createFakeSvgNode(doc, 'pele-node pele-actor', 'S');
  const edgeGroup = createFakeSvgNode(doc, 'pele-edge pele-message', 'i0');
  const edgeLabel = createFakeSvgNode(doc, 'pele-edge-label', 'i0');
  svg.appendChild(actorTop);
  svg.appendChild(actorFooter);
  svg.appendChild(serviceNode);
  svg.appendChild(edgeGroup);
  svg.appendChild(edgeLabel);
  stage.appendChild(svg);

  const overlay = doc.createElement('div');
  stage.appendChild(overlay);
  doc.body.appendChild(stage);

  const entityMap = extractDiagramEntityMap(`sequenceDiagram
  actor U as User
  participant S as Service
  U->>S: ping`);

  const statusLog: string[] = [];
  const caps: HostCapabilitiesSummary = {
    canServerTools: true,
    canMessage: true,
    canUpdateModelContext: true,
    canOpenLink: false,
    canToggleAuxPane: true,
    canWriteOpaqueResource: false,
  };

  const client: InspectorAppClient = {
    updateModelContext: async () => ({}),
    sendMessage: async () => ({}),
  };

  const handle = mountNodeInspector({
    app: client,
    overlayMount: overlay as unknown as HTMLElement,
    stageEl: stage as unknown as HTMLElement,
    getSvg: () => svg as unknown as SVGSVGElement,
    getEntityMap: () => entityMap,
    getCapabilities: () => caps,
    onStatus: (m) => statusLog.push(m),
  });

  // Hover highlights BOTH header and footer actors simultaneously.
  stage.dispatchEvent(makeEvent('pointerover', { target: actorTop.children[0] }));
  assert.equal(actorTop.getAttribute('data-pele-hover'), 'true');
  assert.equal(actorFooter.getAttribute('data-pele-hover'), 'true');

  // Edge click is ignored.
  stage.dispatchEvent(makeEvent('pointerdown', { target: edgeGroup, clientX: 10, clientY: 10 }));
  stage.dispatchEvent(makeEvent('pointerup', { target: edgeGroup, clientX: 10, clientY: 10 }));
  assert.equal(handle.getSelected().length, 0);
  assert.equal(overlay.hidden, true);

  // Drag > 5px does not select.
  stage.dispatchEvent(makeEvent('pointerdown', { target: actorTop, clientX: 10, clientY: 10 }));
  stage.dispatchEvent(makeEvent('pointermove', { target: actorTop, clientX: 20, clientY: 10 }));
  stage.dispatchEvent(makeEvent('pointerup', { target: actorTop, clientX: 20, clientY: 10 }));
  assert.equal(handle.getSelected().length, 0);

  // Clean click selects BOTH header & footer.
  stage.dispatchEvent(makeEvent('pointerdown', { target: actorTop, clientX: 10, clientY: 10 }));
  stage.dispatchEvent(makeEvent('pointerup', { target: actorTop, clientX: 12, clientY: 12 }));
  assert.deepEqual(
    handle.getSelected().map((e) => e.id),
    ['U']
  );
  assert.equal(actorTop.getAttribute('data-pele-selected'), 'true');
  assert.equal(actorFooter.getAttribute('data-pele-selected'), 'true');
  assert.equal(overlay.hidden, false);

  // Shift+Click adds second participant.
  stage.dispatchEvent(makeEvent('pointerdown', { target: serviceNode, clientX: 50, clientY: 10 }));
  stage.dispatchEvent(makeEvent('pointerup', { target: serviceNode, clientX: 50, clientY: 10, shiftKey: true }));
  assert.deepEqual(
    handle.getSelected().map((e) => e.id),
    ['U', 'S']
  );

  // Escape clears selection.
  doc.dispatchEvent(makeEvent('keydown', { key: 'Escape' }));
  assert.equal(handle.getSelected().length, 0);
  assert.equal(overlay.hidden, true);
  assert.equal(actorTop.getAttribute('data-pele-selected'), null);
  assert.equal(actorFooter.getAttribute('data-pele-selected'), null);

  handle.destroy();
  assert.equal(stage.listenerCount('pointerup'), 0);
  assert.equal(doc.listenerCount('keydown'), 0);
});

test('mountNodeInspector gates global view buttons, sends labeled context pill & new-chat meta, and falls back on -32601', async () => {
  const copied: string[] = [];
  const restoreClipboard = setMockClipboard(async (text) => {
    copied.push(text);
  });

  try {
    const doc = new FakeDocument();
    const stage = doc.createElement('div');
    const svg = doc.createElement('svg');
    const nodeA = createFakeSvgNode(doc, 'pele-node', 'A');
    svg.appendChild(nodeA);
    stage.appendChild(svg);
    const overlay = doc.createElement('div');
    stage.appendChild(overlay);
    doc.body.appendChild(stage);

    const entityMap = extractDiagramEntityMap('flowchart LR\n  A["Gateway"] --> B["Auth"]', {
      filePath: '/repo/docs/api design.md',
      lineOffset: 5,
    });

    const contextCalls: Array<Record<string, unknown>> = [];
    const messageCalls: Array<Record<string, unknown>> = [];
    const requestCalls: Array<{ method: string; params?: Record<string, unknown> }> = [];
    const statuses: string[] = [];

    const globalCaps: HostCapabilitiesSummary = {
      canServerTools: true,
      canMessage: false,
      canUpdateModelContext: false,
      canOpenLink: false,
      canToggleAuxPane: true,
      canWriteOpaqueResource: false,
    };

    const client: InspectorAppClient = {
      updateModelContext: async (params) => {
        contextCalls.push(params);
        return {};
      },
      sendMessage: async (params) => {
        messageCalls.push(params);
        return {};
      },
      request: async (req) => {
        requestCalls.push(req);
        const err = Object.assign(new Error('Method not found'), { code: -32601 });
        throw err;
      },
    };

    const handle = mountNodeInspector({
      app: client,
      overlayMount: overlay as unknown as HTMLElement,
      stageEl: stage as unknown as HTMLElement,
      getSvg: () => svg as unknown as SVGSVGElement,
      getEntityMap: () => entityMap,
      getCapabilities: () => globalCaps,
      onStatus: (m) => statuses.push(m),
    });

    // Select node A in global view (no message / updateModelContext caps).
    stage.dispatchEvent(makeEvent('pointerdown', { target: nodeA }));
    stage.dispatchEvent(makeEvent('pointerup', { target: nodeA }));
    const globalActions = overlay.querySelectorAll('button').map((b) => b.getAttribute('data-action'));
    assert.equal(globalActions.includes('attach-context'), false);
    assert.equal(globalActions.includes('ask'), false);
    assert.equal(globalActions.includes('ask-new'), false);
    assert.equal(globalActions.includes('copy-ref'), true);
    assert.equal(globalActions.includes('clear'), true);

    // Upgrade to full conversation capabilities.
    handle.updateCapabilities({
      canServerTools: true,
      canMessage: true,
      canUpdateModelContext: true,
      canOpenLink: true,
      canToggleAuxPane: true,
      canWriteOpaqueResource: false,
    });

    const attachBtn = overlay.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'attach-context');
    const askNewBtn = overlay.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'ask-new');
    const openSrcBtn = overlay.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'open-source');
    assert.ok(attachBtn && askNewBtn && openSrcBtn);

    attachBtn.click();
    askNewBtn.click();
    openSrcBtn.click();
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(contextCalls.length, 1);
    const contentArr = contextCalls[0].content as Array<{ type: string; text: string; _meta: Record<string, { label: string }> }>;
    assert.equal(contentArr[0]._meta['com.google.antigravity/ui'].label, 'Diagram: Gateway (api design.md:L6)');
    assert.ok(contentArr[0].text.includes('Neighbors: B'));

    assert.equal(messageCalls.length, 1);
    const meta = messageCalls[0]._meta as Record<string, { target: string }>;
    assert.equal(meta['com.google.antigravity/message'].target, 'new');

    assert.equal(requestCalls.length, 1);
    assert.equal(requestCalls[0].method, 'com.google.antigravity/toggle-aux-pane');
    assert.equal(requestCalls[0].params?.uri, toFileUriLike('/repo/docs/api design.md'));
    assert.equal(copied[0], '/repo/docs/api design.md:6');
    assert.ok(statuses.some((s) => s.includes('/repo/docs/api design.md:6')));

    // Second click after -32601 should NOT retry RPC, just copy directly.
    openSrcBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(requestCalls.length, 1);
    assert.equal(copied.length, 2);

    handle.destroy();
  } finally {
    restoreClipboard();
  }
});

test('mountNodeInspector handles resolved { isError: true, code: -32601 } from bridge createInspectorClient', async () => {
  const copied: string[] = [];
  const restoreClipboard = setMockClipboard(async (text) => {
    copied.push(text);
  });

  try {
    const doc = new FakeDocument();
    const stage = doc.createElement('div');
    const svg = doc.createElement('svg');
    const nodeA = createFakeSvgNode(doc, 'pele-node', 'A');
    svg.appendChild(nodeA);
    stage.appendChild(svg);
    const overlay = doc.createElement('div');
    stage.appendChild(overlay);
    doc.body.appendChild(stage);

    const entityMap = extractDiagramEntityMap('flowchart LR\n  A["Start"] --> B["End"]', {
      filePath: '/repo/README.md',
      lineOffset: 10,
    });

    let rpcCount = 0;
    const statuses: string[] = [];
    const handle = mountNodeInspector({
      app: {
        updateModelContext: async () => ({}),
        sendMessage: async () => ({}),
        request: async () => {
          rpcCount += 1;
          return { isError: true, code: -32601 };
        },
      },
      overlayMount: overlay as unknown as HTMLElement,
      stageEl: stage as unknown as HTMLElement,
      getSvg: () => svg as unknown as SVGSVGElement,
      getEntityMap: () => entityMap,
      getCapabilities: () => ({
        canServerTools: true,
        canMessage: false,
        canUpdateModelContext: false,
        canOpenLink: false,
        canToggleAuxPane: true,
        canWriteOpaqueResource: false,
      }),
      onStatus: (m) => statuses.push(m),
    });

    stage.dispatchEvent(makeEvent('pointerdown', { target: nodeA }));
    stage.dispatchEvent(makeEvent('pointerup', { target: nodeA }));
    const openSrcBtn = overlay.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'open-source');
    assert.ok(openSrcBtn);

    openSrcBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(rpcCount, 1);
    assert.equal(copied[0], '/repo/README.md:11');
    assert.ok(statuses.some((s) => s.includes('/repo/README.md:11')));

    // Disabled for the remainder of the session.
    openSrcBtn.click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(rpcCount, 1);
    assert.equal(copied.length, 2);

    handle.destroy();
  } finally {
    restoreClipboard();
  }
});

test('node-map.ts and node-inspector.ts satisfy offline, browser-safe, and D4 ratchet invariants', () => {
  const nodeMapSrc = fs.readFileSync(path.resolve('src/core/node-map.ts'), 'utf8');
  const inspectorSrc = fs.readFileSync(path.resolve('src/apps/node-inspector.ts'), 'utf8');

  assert.doesNotMatch(nodeMapSrc, /from\s+['"]node:|require\(['"]node:/);
  assert.doesNotMatch(nodeMapSrc, /Object\.(entries|keys)\(/);
  assert.doesNotMatch(nodeMapSrc, /\bas any\b/);

  assert.doesNotMatch(inspectorSrc, /from\s+['"]node:|require\(['"]node:/);
  assert.doesNotMatch(inspectorSrc, /100vh/);
  assert.doesNotMatch(inspectorSrc, /font-size:\s*(?:[0-9]|10|11)px/);
  assert.doesNotMatch(inspectorSrc, /localStorage|IndexedDB|document\.cookie/);
  assert.doesNotMatch(inspectorSrc, /https?:\/\//);
  assert.doesNotMatch(inspectorSrc, /\bas any\b/);
});
