import fs from 'node:fs';
import path from 'node:path';
import { buildCardHtml } from '../core/card.js';
import { hashCode } from '../core/markdown.js';
import type { ThemeMode } from '../core/palette.js';
import { renderDiagram, validateDiagram, type DiagramDiagnostic } from '../core/renderer.js';
import {
  assertSupportedModel,
  geminiPostJson,
  isPlainObject,
  type GeminiClientOptions,
} from './client.js';

export const INTERACTIONS_ENDPOINT = '/v1/interactions' as const;
export const DEFAULT_IMAGE_MODEL = 'gemini-4-hydrogen' as const;
export const MAX_REPAIR_TURNS_CAP = 2;

export type ImageToMermaidModel = 'gemini-4-hydrogen' | 'gemini-4-neon' | 'gemini-4-carbon';
export type ThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';
export type FromImageOutputFormat = 'mmd' | 'svg' | 'html';

const ALLOWED_IMAGE_MODELS: ReadonlySet<string> = new Set<ImageToMermaidModel>([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export interface InteractionStepContent {
  type?: string;
  text?: string;
  mime_type?: string;
  data?: string;
}

export interface InteractionStep {
  type?: string;
  content?: InteractionStepContent[];
}

export interface InteractionsApiResponse {
  id?: string;
  status?: string;
  output_text?: string | null;
  steps?: InteractionStep[];
}

export interface FromImageOptions extends GeminiClientOptions {
  imagePath: string;
  model?: string;
  thinkingLevel?: string;
  diagramTypeHint?: string;
  maxRepairs?: number;
}

export interface FromImageResult {
  ok: boolean;
  model: ImageToMermaidModel;
  thinkingLevel: ThinkingLevel;
  attempts: number;
  repairsUsed: number;
  maxRepairs: number;
  code: string;
  diagramType: string | null;
  mermaidType: string | null;
  diagnostics: DiagramDiagnostic[];
  interactionIds: string[];
}

export function resolveDefaultThinkingLevel(model: ImageToMermaidModel): ThinkingLevel {
  return model === 'gemini-4-carbon' ? 'medium' : 'high';
}

export function validateImageModelAndThinking(
  rawModel?: string,
  rawThinkingLevel?: string
): { model: ImageToMermaidModel; thinkingLevel: ThinkingLevel } {
  const modelCandidate = (rawModel ?? DEFAULT_IMAGE_MODEL).trim();
  assertSupportedModel(modelCandidate);
  if (!ALLOWED_IMAGE_MODELS.has(modelCandidate)) {
    throw new Error(
      `Unsupported model "${modelCandidate}" for from-image. Choose one of: gemini-4-hydrogen, gemini-4-neon, gemini-4-carbon.`
    );
  }
  const model = modelCandidate as ImageToMermaidModel;
  const levelCandidate = (rawThinkingLevel ?? resolveDefaultThinkingLevel(model))
    .trim()
    .toLowerCase();

  if (levelCandidate === 'minimal') {
    throw new Error(
      `thinking_level="minimal" is rejected by ${model}. Use "low", "medium", "high"${model === 'gemini-4-carbon' ? '' : ', or "xhigh"'}.`
    );
  }
  if (model === 'gemini-4-carbon' && levelCandidate === 'xhigh') {
    throw new Error(
      'thinking_level="xhigh" is not supported on gemini-4-carbon (max is "high").'
    );
  }
  if (
    levelCandidate !== 'low' &&
    levelCandidate !== 'medium' &&
    levelCandidate !== 'high' &&
    levelCandidate !== 'xhigh'
  ) {
    throw new Error(
      `Invalid thinking_level "${levelCandidate}". Expected low, medium, high${model === 'gemini-4-carbon' ? '' : ', or xhigh'}.`
    );
  }

  return { model, thinkingLevel: levelCandidate };
}

export function detectImageMimeType(imagePath: string): string {
  const ext = path.extname(imagePath).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    throw new Error(
      `Unsupported image extension "${ext || '(none)'}" for ${imagePath}. Supported: .png, .jpg, .jpeg, .webp, .gif.`
    );
  }
  return mime;
}

/**
 * Extracts trailing consecutive `model_output` text from the Interactions API `steps`
 * schema (falling back to `output_text` if provided by a mock or wrapper).
 */
export function extractInteractionOutputText(response: InteractionsApiResponse): string {
  const steps = Array.isArray(response.steps) ? response.steps : [];
  if (steps.length > 0) {
    const trailingParts: string[] = [];
    for (let i = steps.length - 1; i >= 0; i--) {
      const step = steps[i];
      if (!isPlainObject(step) || step.type !== 'model_output') {
        if (trailingParts.length > 0) break;
        continue;
      }
      const contents = Array.isArray(step.content) ? step.content : [];
      const stepTexts: string[] = [];
      for (const item of contents) {
        if (isPlainObject(item) && item.type === 'text' && typeof item.text === 'string') {
          stepTexts.push(item.text);
        }
      }
      if (stepTexts.length > 0) {
        trailingParts.unshift(stepTexts.join(''));
      }
    }
    if (trailingParts.length > 0) {
      return trailingParts.join('');
    }
  }
  return typeof response.output_text === 'string' ? response.output_text : '';
}

export function extractDiagramCode(outputText: string): string {
  const preferredFence = /```(?:mermaid|mmd)\s*\r?\n([\s\S]*?)```/i.exec(outputText);
  if (preferredFence?.[1]) {
    return preferredFence[1].replace(/\r\n/g, '\n').trim();
  }
  const genericFence = /```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)```/.exec(outputText);
  if (genericFence?.[1]) {
    return genericFence[1].replace(/\r\n/g, '\n').trim();
  }
  return outputText.replace(/\r\n/g, '\n').trim();
}

function buildInitialPrompt(diagramTypeHint?: string): string {
  const hintLine = diagramTypeHint
    ? `Preferred diagram type: ${diagramTypeHint}.`
    : 'Choose the most accurate standard Mermaid 12.1 or Pele diagram type (e.g. flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, architecture-beta, swimlane-beta).';
  return [
    'Convert the whiteboard sketch or diagram image into valid Mermaid/Pele diagram source code.',
    hintLine,
    'Rules:',
    '- Return a single ```mermaid or ```mmd fenced block containing only the diagram source.',
    '- Quote node labels that contain parentheses, brackets, slashes, colons, or HTML breaks.',
    '- Never place bare semicolons inside sequenceDiagram message text.',
    '- Preserve every visible label, arrow direction, and grouping faithfully without inventing nodes.',
  ].join('\n');
}

function buildRepairPrompt(code: string, diagnostics: DiagramDiagnostic[]): string {
  const diagLines = diagnostics.map((d) => {
    const snippetPart = d.snippet ? `\n  snippet: ${d.snippet}` : '';
    return `- [${d.code}] line ${d.line}, column ${d.column}: ${d.message}${snippetPart}`;
  });
  return [
    'The Mermaid/Pele diagram failed strict local validation (`validateDiagram()`).',
    'Fix all syntax errors below and return ONLY a single corrected ```mermaid or ```mmd fenced block:',
    '',
    'Diagnostics:',
    ...diagLines,
    '',
    'Previous diagram:',
    '```mermaid',
    code,
    '```',
  ].join('\n');
}

export async function generateDiagramFromImage(opts: FromImageOptions): Promise<FromImageResult> {
  const { model, thinkingLevel } = validateImageModelAndThinking(opts.model, opts.thinkingLevel);
  const maxRepairs = Math.min(
    MAX_REPAIR_TURNS_CAP,
    Math.max(0, Math.floor(opts.maxRepairs ?? MAX_REPAIR_TURNS_CAP))
  );

  const absImagePath = path.resolve(opts.imagePath);
  if (!fs.existsSync(absImagePath)) {
    throw new Error(`Image file not found: ${opts.imagePath}`);
  }
  const mimeType = detectImageMimeType(absImagePath);
  const imageBase64 = fs.readFileSync(absImagePath).toString('base64');

  const interactionIds: string[] = [];
  let previousInteractionId: string | undefined;
  let latestCode = '';
  let latestDiagramType: string | null = null;
  let latestMermaidType: string | null = null;
  let latestDiagnostics: DiagramDiagnostic[] = [];
  let attempts = 0;

  for (let turn = 0; turn <= maxRepairs; turn++) {
    const payload: Record<string, unknown> = {
      model,
      store: true,
      // Interaction-scoped: re-specify generation_config on every turn.
      generation_config: {
        thinking_level: thinkingLevel,
      },
      input:
        turn === 0
          ? [
              {
                type: 'image',
                mime_type: mimeType,
                data: imageBase64,
              },
              {
                type: 'text',
                text: buildInitialPrompt(opts.diagramTypeHint),
              },
            ]
          : [
              {
                type: 'text',
                text: buildRepairPrompt(latestCode, latestDiagnostics),
              },
            ],
    };

    if (turn > 0) {
      if (!previousInteractionId) {
        break;
      }
      payload.previous_interaction_id = previousInteractionId;
    }

    const response = await geminiPostJson<InteractionsApiResponse>(
      INTERACTIONS_ENDPOINT,
      payload,
      opts
    );
    attempts += 1;

    if (typeof response.id === 'string' && response.id.trim()) {
      previousInteractionId = response.id.trim();
      interactionIds.push(previousInteractionId);
    } else {
      previousInteractionId = undefined;
    }

    const outputText = extractInteractionOutputText(response);
    latestCode = extractDiagramCode(outputText);
    const validation = validateDiagram(latestCode);
    latestDiagramType = validation.diagramType;
    latestMermaidType = validation.mermaidType;
    latestDiagnostics = validation.diagnostics;

    if (validation.valid) {
      return {
        ok: true,
        model,
        thinkingLevel,
        attempts,
        repairsUsed: turn,
        maxRepairs,
        code: latestCode,
        diagramType: latestDiagramType,
        mermaidType: latestMermaidType,
        diagnostics: latestDiagnostics,
        interactionIds,
      };
    }

    if (turn < maxRepairs && !previousInteractionId) {
      break;
    }
  }

  return {
    ok: false,
    model,
    thinkingLevel,
    attempts,
    repairsUsed: Math.max(0, attempts - 1),
    maxRepairs,
    code: latestCode,
    diagramType: latestDiagramType,
    mermaidType: latestMermaidType,
    diagnostics: latestDiagnostics,
    interactionIds,
  };
}

export function renderFromImageOutput(
  result: FromImageResult,
  format: FromImageOutputFormat,
  theme: ThemeMode,
  title: string
): string {
  if (format === 'mmd') {
    return `${result.code}\n`;
  }
  const rendered = renderDiagram(result.code, {
    theme,
    standaloneSvg: format === 'svg',
  });
  if (format === 'svg') {
    return rendered.themedSvg;
  }
  return buildCardHtml({
    rendered,
    code: result.code,
    title,
    theme,
    standalonePage: true,
    sourceHash: hashCode(result.code),
  });
}
