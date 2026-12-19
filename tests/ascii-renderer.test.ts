import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PeleError } from 'pele';
import {
  displayWidth,
  padToWidth,
  renderAsciiDiagram,
  renderTerminalGraphic,
  truncateToWidth,
} from '../src/core/ascii-renderer.js';

const PURE_ASCII_RE = /^[\x20-\x7e\n]*$/;
const BOX_DRAWING_RE = /[\u2500-\u257f\u2580-\u259f\u25b6\u25c0\u25bc\u2713\u25cf\u2022\u2026]/;

function assertMaxWidth(text: string, maxCols: number, label: string): void {
  for (const [idx, line] of text.split('\n').entries()) {
    const w = displayWidth(line);
    assert.ok(
      w <= maxCols,
      `${label} line ${idx + 1} exceeded maxWidth ${maxCols} (got ${w}): ${JSON.stringify(line)}`
    );
  }
}

describe('ascii-renderer: CJK & East Asian width helpers', () => {
  it('computes accurate terminal column widths for ASCII, CJK, combining marks, and emoji', () => {
    assert.equal(displayWidth('hello'), 5);
    assert.equal(displayWidth('中文测试'), 8);
    assert.equal(displayWidth('A中B！'), 6);
    assert.equal(displayWidth('e\u0301'), 1); // combining acute accent
    assert.equal(displayWidth('🚀'), 2);
    assert.equal(displayWidth('👨‍👩‍👧'), 2); // ZWJ emoji sequence
  });

  it('truncates and pads mixed CJK/ASCII strings without breaking column width', () => {
    assert.equal(displayWidth(truncateToWidth('中文测试字符串', 7, '…')), 7);
    assert.equal(truncateToWidth('中文测试字符串', 7, '...'), '中文...');
    assert.equal(truncateToWidth('short', 10), 'short');
    assert.equal(truncateToWidth('anything', 0), '');

    const padded = padToWidth('中A', 6, 'left');
    assert.equal(displayWidth(padded), 6);
    assert.equal(padded, '中A   ');

    const right = padToWidth('中A', 6, 'right');
    assert.equal(displayWidth(right), 6);
    assert.equal(right, '   中A');

    const centered = padToWidth('中A', 7, 'center');
    assert.equal(displayWidth(centered), 7);
  });
});

describe('ascii-renderer: Family 1 — directed graphs', () => {
  it('renders horizontal flowchart LR with Unicode boxes and arrows', () => {
    const res = renderAsciiDiagram('flowchart LR\n  A["Start"] --> B["Process"] --> C["End"]');
    assert.equal(res.diagramType, 'flowchart');
    assert.equal(res.mode, 'unicode');
    assert.ok(res.width <= 80);
    assertMaxWidth(res.text, 80, 'flowchart LR');
    assert.match(res.text, /╭─/);
    assert.match(res.text, /──▶/);
    assert.match(res.text, /Start/);
    assert.match(res.text, /Process/);
    assert.match(res.text, /End/);
  });

  it('renders vertical flowchart TD and handles cycles without infinite looping', () => {
    const res = renderAsciiDiagram('flowchart TD\n  A["Draft"] -->|"submit"| B["Review"]\n  B -->|"revise"| A');
    assert.equal(res.diagramType, 'flowchart');
    assert.ok(res.width <= 80);
    assertMaxWidth(res.text, 80, 'flowchart TD cycle');
    assert.match(res.text, /Draft/);
    assert.match(res.text, /Review/);
    assert.match(res.text, /submit/);
    assert.match(res.text, /revise/);
    assert.match(res.text, /▼/);
  });

  it('detects swimlane-beta via detectType() (not flowchart) and renders lanes + cross-lane flows', () => {
    const src = [
      'swimlane-beta LR',
      '  subgraph User',
      '    A["Start"] --> B["End"]',
      '  end',
      '  subgraph Agent',
      '    A --> C["Render"]',
      '    C --> B',
      '  end',
    ].join('\n');
    const res = renderAsciiDiagram(src);
    assert.equal(res.diagramType, 'swimlane');
    assert.ok(res.width <= 80);
    assertMaxWidth(res.text, 80, 'swimlane');
    assert.match(res.text, /User/);
    assert.match(res.text, /Agent/);
    assert.match(res.text, /Start/);
    assert.match(res.text, /Render/);
    assert.match(res.text, /End/);
    assert.match(res.text, /Flows/);
  });

  it('renders agentflow-beta, state, architecture, and block diagrams', () => {
    const agent = renderAsciiDiagram(
      'agentflow-beta TD\n  flow sg1["Pipeline"]\n    Start["Input"] --> Parse["Parse"]\n  end\n  Parse --> Done["Output"]'
    );
    assert.equal(agent.diagramType, 'agentflow');
    assert.match(agent.text, /Pipeline/);
    assert.match(agent.text, /Input/);
    assert.match(agent.text, /Output/);
    assertMaxWidth(agent.text, 80, 'agentflow');

    const state = renderAsciiDiagram(
      'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Active : start\n  state Active {\n    Run --> Verify\n  }\n  Active --> [*]'
    );
    assert.equal(state.diagramType, 'state');
    assert.match(state.text, /Idle/);
    assert.match(state.text, /Active/);
    assert.match(state.text, /Run/);
    assertMaxWidth(state.text, 80, 'state');

    const arch = renderAsciiDiagram(
      'architecture-beta\n  group api[API]\n  service gw(server)[Gateway] in api\n  service db(database)[Database]\n  gw:R -- L:db'
    );
    assert.equal(arch.diagramType, 'architecture');
    assert.match(arch.text, /Gateway/);
    assert.match(arch.text, /Database/);
    assertMaxWidth(arch.text, 80, 'architecture');

    const block = renderAsciiDiagram('block-beta\n  columns 2\n  A["Frontend"] B["Backend"]\n  A --> B');
    assert.equal(block.diagramType, 'block');
    assert.match(block.text, /Frontend/);
    assert.match(block.text, /Backend/);
    assertMaxWidth(block.text, 80, 'block');
  });
});

describe('ascii-renderer: Family 2 — sequence diagrams', () => {
  it('renders actor header boxes, lifelines, autonumber, dotted replies, and self-messages with CJK labels', () => {
    const src = [
      'sequenceDiagram',
      '  autonumber',
      '  participant U as 用户',
      '  participant S as 渲染服务',
      '  U->>S: 请求图表',
      '  S-->>U: 返回SVG',
      '  U->>U: 刷新视图',
    ].join('\n');
    const res = renderAsciiDiagram(src);
    assert.equal(res.diagramType, 'sequence');
    assert.ok(res.width <= 80);
    assertMaxWidth(res.text, 80, 'sequence CJK');
    assert.match(res.text, /┌/);
    assert.match(res.text, /│/);
    assert.match(res.text, /▶/);
    assert.match(res.text, /◀/);
    assert.match(res.text, /╌/);
    assert.match(res.text, /用户/);
    assert.match(res.text, /渲染服务/);
    assert.match(res.text, /\[1\] 请求图表/);
    assert.match(res.text, /\[3\] 刷新视图/);
  });

  it('gracefully falls back to compact transcript when too many actors exceed maxWidth', () => {
    const actors = Array.from({ length: 10 }, (_, i) => `  participant A${i} as Actor${i}`).join('\n');
    const res = renderAsciiDiagram(`sequenceDiagram\n${actors}\n  A0->>A9: Ping`, { maxWidth: 40 });
    assert.equal(res.diagramType, 'sequence');
    assert.ok(res.fallbackReason);
    assert.ok(res.width <= 40);
    assertMaxWidth(res.text, 40, 'sequence overflow');
    assert.match(res.text, /\[1\] Actor0 ──▶ Actor9: Ping/);
  });
});

describe('ascii-renderer: Family 3 — hierarchical trees', () => {
  it('renders mindmap without duplicating nodes from flat model.nodes', () => {
    const res = renderAsciiDiagram('mindmap\n  root((Pele))\n    Core\n      SVG\n      ASCII\n    UI\n      Card');
    assert.equal(res.diagramType, 'mindmap');
    assertMaxWidth(res.text, 80, 'mindmap');
    assert.match(res.text, /├── /);
    assert.match(res.text, /└── /);
    assert.equal((res.text.match(/\bSVG\b/g) ?? []).length, 1);
    assert.equal((res.text.match(/\bASCII\b/g) ?? []).length, 1);
    assert.equal((res.text.match(/\bCard\b/g) ?? []).length, 1);
  });

  it('renders treeView skipping virtual root and ishikawa fishbone hierarchy', () => {
    const tree = renderAsciiDiagram('treeView-beta\n  src/\n    core/\n      renderer.ts\n      palette.ts');
    assert.equal(tree.diagramType, 'treeView');
    assertMaxWidth(tree.text, 80, 'treeView');
    assert.match(tree.text, /src\//);
    assert.match(tree.text, /core\//);
    assert.match(tree.text, /renderer\.ts/);
    assert.ok(!tree.text.startsWith('/\n'));

    const fish = renderAsciiDiagram('ishikawa\n  Latency\n    Network\n      DNS\n      TLS\n    CPU\n      GC');
    assert.equal(fish.diagramType, 'ishikawa');
    assertMaxWidth(fish.text, 80, 'ishikawa');
    assert.match(fish.text, /Latency/);
    assert.match(fish.text, /Network/);
    assert.match(fish.text, /TLS/);
  });
});

describe('ascii-renderer: Family 4 — quantitative & board diagrams', () => {
  it('renders pie chart reading ES6 Map sections (P-001)', () => {
    const res = renderAsciiDiagram(
      'pie showData\n  title 分布统计\n  "Alpha & Beta" : 45\n  "中文占比" : 35\n  "Other" : 20'
    );
    assert.equal(res.diagramType, 'pie');
    assertMaxWidth(res.text, 80, 'pie');
    assert.match(res.text, /Alpha & Beta/);
    assert.match(res.text, /中文占比/);
    assert.match(res.text, /45\.0%/);
    assert.match(res.text, /35\.0%/);
    assert.match(res.text, /█/);
  });

  it('renders xychart, gantt (resolved dates), and kanban (wide + narrow fallback)', () => {
    const xy = renderAsciiDiagram(
      'xychart-beta\n  title "Q1 Latency"\n  x-axis [Jan, Feb, Mar]\n  y-axis "ms" 0 --> 100\n  bar [20, 80, 50]\n  line [30, 60, 40]'
    );
    assert.equal(xy.diagramType, 'xychart');
    assertMaxWidth(xy.text, 80, 'xychart');
    assert.match(xy.text, /BAR/);
    assert.match(xy.text, /LINE/);
    assert.match(xy.text, /80/);

    const gantt = renderAsciiDiagram(
      'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section W1\n  Design :done, a1, 2026-01-01, 3d\n  Build :active, a2, after a1, 5d'
    );
    assert.equal(gantt.diagramType, 'gantt');
    assertMaxWidth(gantt.text, 80, 'gantt');
    assert.match(gantt.text, /W1/);
    assert.match(gantt.text, /Design/);
    assert.match(gantt.text, /Build/);
    assert.match(gantt.text, /✓/);
    assert.match(gantt.text, /●/);
    assert.match(gantt.text, /█/);

    const kanbanSrc =
      'kanban\n  todo[Todo]\n    t1[Task One]@{ assigned: "Alice", priority: "High" }\n  done[Done]\n    t2[Task Two]';
    const wide = renderAsciiDiagram(kanbanSrc, { maxWidth: 80 });
    assert.equal(wide.diagramType, 'kanban');
    assert.equal(wide.fallbackReason, undefined);
    assertMaxWidth(wide.text, 80, 'kanban wide');
    assert.match(wide.text, /Task One/);
    assert.match(wide.text, /@Alice/);

    const narrow = renderAsciiDiagram(kanbanSrc, { maxWidth: 32 });
    assert.equal(narrow.diagramType, 'kanban');
    assert.ok(narrow.fallbackReason);
    assertMaxWidth(narrow.text, 32, 'kanban narrow');
  });
});

describe('ascii-renderer: Family 5 — spatial & remaining Pele diagram types', () => {
  const cases: Array<[string, string, RegExp]> = [
    ['wardley', 'wardley-beta\n  title Tea\n  anchor Business [0.95, 0.63]\n  component Cup [0.73, 0.78]\n  Business -> Cup', /Business.*Commodity|Business.*Product/],
    ['venn', 'venn-beta\n  set A ["Set A"]\n  set B ["Set B"]\n  union A,B ["Overlap"]', /Overlap/],
    ['c4', 'C4Context\n  title Core\n  Person(u, "User")\n  System_Boundary(b1, "AppBoundary") {\n    System(s, "App")\n  }\n  Rel(u, s, "Uses")', /AppBoundary/],
    ['cynefin', 'cynefin-beta\n  complex\n    "Probe"\n    "Sense"\n  clear\n    "Categorize"', /Probe/],
    ['er', 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER {\n    string id PK\n    string name\n  }', /CUSTOMER ──▶ ORDER/],
    ['class', 'classDiagram\n  class Animal {\n    +String name\n    +speak()\n  }\n  Animal <|-- Dog', /Animal/],
    ['gitGraph', 'gitGraph\n  commit id: "init"\n  branch feat\n  commit id: "c1"\n  checkout main\n  merge feat', /c1/],
    ['timeline', 'timeline\n  title History\n  section 2025\n    Q1 : Launch', /Launch/],
    ['journey', 'journey\n  title Checkout\n  section Buy\n    Cart: 4: User', /4\/5/],
    ['quadrantChart', 'quadrantChart\n  title Priority\n  x-axis Low --> High\n  y-axis Cold --> Hot\n  quadrant-1 Do\n  ItemA: [0.8, 0.9]', /ItemA/],
    ['requirement', 'requirementDiagram\n  requirement R1 {\n    id: 1\n    text: Must work\n    risk: low\n    verifymethod: test\n  }\n  element E1 {\n    type: module\n  }\n  E1 - satisfies -> R1', /Must work/],
    ['sankey', 'sankey-beta\n  A,B,10\n  B,C,6', /A ──▶ B/],
    ['packet', 'packet-beta\n  0-7: "Version"\n  8-15: "Type"', /Version/],
    ['radar', 'radar-beta\n  title Skills\n  axis Speed, Quality, DX\n  curve v1{3, 4, 5}', /Speed/],
    ['treemap', 'treemap-beta\n  "Root"\n    "Alpha": 40\n    "Beta": 60', /Alpha: 40/],
    ['railroad', 'railroad-ebnf-beta\n  expr = term, { "+", term };', /expr =/],
    ['usecase', 'usecase-beta\n  actor User\n  usecase (Login)\n  User --> Login', /Login/],
    ['info', 'info', /Pele Info/],
  ];

  for (const [expectedType, src, pattern] of cases) {
    it(`renders ${expectedType} as non-empty <= 80-col structured card`, () => {
      const res = renderAsciiDiagram(src);
      assert.equal(res.diagramType, expectedType);
      assert.ok(res.text.trim().length > 0);
      assert.ok(res.width <= 80);
      assertMaxWidth(res.text, 80, expectedType);
      assert.match(res.text, pattern);
    });
  }

  it('skips C4 virtual global boundary and resolves ER internal entity IDs', () => {
    const c4 = renderAsciiDiagram(
      'C4Context\n  Person(u, "User")\n  System_Boundary(b1, "Real") {\n    System(s, "Svc")\n  }'
    );
    assert.ok(!c4.text.includes('Boundary: global'));

    const er = renderAsciiDiagram('erDiagram\n  CUSTOMER ||--o{ ORDER : places');
    assert.ok(!er.text.includes('entity-CUSTOMER-0'));
    assert.match(er.text, /CUSTOMER ──▶ ORDER/);
  });
});

describe('ascii-renderer: CJK box alignment, pure ASCII mode, clipping, and errors', () => {
  it('aligns mixed CJK and ASCII box borders to identical display widths', () => {
    const res = renderAsciiDiagram(
      'pie showData\n  title 图表对齐测试\n  "中文长标签A" : 60\n  "ASCII" : 40'
    );
    const lines = res.text.split('\n');
    const expectedWidth = displayWidth(lines[0]);
    for (const [idx, line] of lines.entries()) {
      assert.equal(
        displayWidth(line),
        expectedWidth,
        `Line ${idx + 1} misaligned: got ${displayWidth(line)}, expected ${expectedWidth} (${JSON.stringify(line)})`
      );
    }
  });

  it('emits zero Unicode box-drawing chars in pure ascii mode', () => {
    const samples = [
      'flowchart LR\n  A["Start"] --> B["End"]',
      'sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: Hello\n  B-->>A: World',
      'mindmap\n  root((Root))\n    BranchA\n      Leaf1\n    BranchB',
      'pie showData\n  title Mix\n  "Alpha" : 70\n  "Beta" : 30',
      'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section S\n  Task1 :done, a1, 2026-01-01, 2d\n  Task2 :active, a2, after a1, 3d',
      'kanban\n  todo[Todo]\n    t1[Item 1]',
      'cynefin-beta\n  complex\n    "Probe"',
      'venn-beta\n  set A ["A"]\n  set B ["B"]\n  union A,B ["AB"]',
      'erDiagram\n  CUSTOMER ||--o{ ORDER : places',
    ];
    for (const src of samples) {
      const res = renderAsciiDiagram(src, { mode: 'ascii', maxWidth: 80 });
      assert.equal(res.mode, 'ascii');
      assert.ok(!BOX_DRAWING_RE.test(res.text), `Found box-drawing char in ascii mode:\n${res.text}`);
      assert.match(res.text, PURE_ASCII_RE, `Found non-ASCII char in ascii mode:\n${res.text}`);
      assertMaxWidth(res.text, 80, `ascii mode ${res.diagramType}`);
    }
  });

  it('clips oversized labels cleanly at default 80 cols, custom width, and minimum clamp 32', () => {
    const longLabel = 'VeryLongNodeName_'.repeat(8);
    const dflt = renderAsciiDiagram(`flowchart LR\n  A["${longLabel}"] --> B["End"]`);
    assert.ok(dflt.width <= 80);
    assertMaxWidth(dflt.text, 80, 'default 80 clip');

    const w40 = renderAsciiDiagram(`flowchart LR\n  A["${longLabel}"] --> B["End"]`, { maxWidth: 40 });
    assert.ok(w40.width <= 40);
    assertMaxWidth(w40.text, 40, 'width 40 clip');

    const clamped = renderAsciiDiagram(`flowchart LR\n  A["${longLabel}"] --> B["End"]`, { maxWidth: 10 });
    assert.ok(clamped.width <= 32);
    assertMaxWidth(clamped.text, 32, 'clamp 32');
  });

  it('throws PeleError on empty input or invalid diagram syntax', () => {
    assert.throws(() => renderAsciiDiagram(''), PeleError);
    assert.throws(() => renderAsciiDiagram('flowchart TD\n  A -->'), PeleError);
  });
});

describe('ascii-renderer: Kitty / iTerm2 runtime probe & fallback', () => {
  it('gracefully falls back to unicode when rsvg-convert and @resvg/resvg-js are absent', () => {
    const prevPath = process.env.PATH;
    process.env.PATH = '';
    try {
      const fallback = renderAsciiDiagram('flowchart LR\n  A["Hi"] --> B["Bye"]').text;
      const kitty = renderTerminalGraphic('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'kitty', fallback);
      assert.equal(kitty.protocolUsed, 'unicode');
      assert.equal(kitty.payload, fallback);
      assert.match(kitty.fallbackReason ?? '', /rsvg-convert|resvg-js/);

      const iterm = renderTerminalGraphic('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'iterm2', fallback);
      assert.equal(iterm.protocolUsed, 'unicode');
      assert.equal(iterm.payload, fallback);
      assert.match(iterm.fallbackReason ?? '', /rsvg-convert|resvg-js/);
    } finally {
      process.env.PATH = prevPath;
    }
  });
});

describe('ascii-renderer: CLI render -f ascii|unicode|kitty|iterm2 --width', () => {
  const cliPath = path.resolve(process.cwd(), 'dist', 'cli.cjs');
  const sample = 'flowchart LR\n  A["Start"] --> B["Process"] --> C["End"]\n';

  it('renders unicode and pure ascii modes via dist/cli.cjs with --width clamping', () => {
    const unicodeRes = spawnSync(process.execPath, [cliPath, 'render', '-', '-f', 'unicode', '--width', '80'], {
      input: sample,
      encoding: 'utf8',
    });
    assert.equal(unicodeRes.status, 0, unicodeRes.stderr);
    assert.match(unicodeRes.stdout, /╭─/);
    assert.match(unicodeRes.stdout, /──▶/);
    assertMaxWidth(unicodeRes.stdout.trimEnd(), 80, 'cli unicode 80');

    const asciiRes = spawnSync(process.execPath, [cliPath, 'render', '-', '-f', 'ascii', '--width', '60'], {
      input: sample,
      encoding: 'utf8',
    });
    assert.equal(asciiRes.status, 0, asciiRes.stderr);
    assert.ok(!BOX_DRAWING_RE.test(asciiRes.stdout));
    assert.match(asciiRes.stdout, PURE_ASCII_RE);
    assertMaxWidth(asciiRes.stdout.trimEnd(), 60, 'cli ascii 60');

    const badWidth = spawnSync(process.execPath, [cliPath, 'render', '-', '-f', 'ascii', '--width', '0'], {
      input: sample,
      encoding: 'utf8',
    });
    assert.notEqual(badWidth.status, 0);
  });

  it('falls back to unicode and warns on stderr for kitty/iterm2 when rasterizers are unavailable', () => {
    for (const fmt of ['kitty', 'iterm2'] as const) {
      const res = spawnSync(process.execPath, [cliPath, 'render', '-', '-f', fmt, '-w', '80'], {
        input: sample,
        encoding: 'utf8',
        env: { ...process.env, PATH: '' },
      });
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /╭─/);
      assert.match(res.stdout, /──▶/);
      assert.match(res.stderr, /rsvg-convert|resvg-js/);
    }
  });
});
