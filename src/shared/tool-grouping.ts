import type { AttachmentItem, ChatMessage, ToolCallItem } from './types';

export type ToolCategory = 'search' | 'fetch' | 'docgen' | 'files' | 'terminal' | 'other';

export interface ToolCategoryGroup {
  category: ToolCategory;
  label: string;
  singularUnit: string;
  pluralUnit: string;
  items: ToolCallItem[];
}

export type TimelineBlock =
  | { id: string; kind: 'thinking'; text: string }
  | { id: string; kind: 'step_text'; text: string }
  | { id: string; kind: 'final_text'; text: string }
  | { id: string; kind: 'steering'; text: string; attachments?: AttachmentItem[]; createdAt?: string }
  | { id: string; kind: 'tool_step'; groups: ToolCategoryGroup[]; totalCount: number; hasRunning: boolean };

const CATEGORY_META: Record<
  ToolCategory,
  { label: string; singularUnit: string; pluralUnit: string }
> = {
  search: { label: 'Ricerca web', singularUnit: 'ricerca', pluralUnit: 'ricerche' },
  fetch: { label: 'Lettura fonti web', singularUnit: 'pagina', pluralUnit: 'pagine' },
  docgen: { label: 'Creazione documento', singularUnit: 'documento', pluralUnit: 'documenti' },
  files: { label: 'File e workspace', singularUnit: 'operazione', pluralUnit: 'operazioni' },
  terminal: { label: 'Comandi e script', singularUnit: 'comando', pluralUnit: 'comandi' },
  other: { label: 'Strumenti agente', singularUnit: 'azione', pluralUnit: 'azioni' }
};

export function classifyToolCall(tc: ToolCallItem): ToolCategory {
  const name = (tc.name || '').toLowerCase();
  const hay = `${name} ${(tc.title || '').toLowerCase()}`;
  if (/(docgen|create_word|create_excel|create_powerpoint|create_pdf|\.(docx|xlsx|pptx|pdf)\b)/.test(hay)) {
    return 'docgen';
  }
  if (/(web_fetch|fetch_url|open_url|read_page|browse|fetch)/.test(name)) {
    return 'fetch';
  }
  if (/(web_search|search_web|search_code|search_issues|search_repositories|search|ricerca|cerca)/.test(hay)) {
    return 'search';
  }
  if (/(https?:\/\/|web_fetch|fetch_url|open_url|read_page|fetch)/.test(hay)) {
    return 'fetch';
  }
  if (/(powershell|bash|shell|terminal|execute|command|cmd|exec|run_)/.test(hay)) {
    return 'terminal';
  }
  if (/(view|read|file|glob|grep|edit|create|write|list|dir|folder|workspace|patch)/.test(hay)) {
    return 'files';
  }
  return 'other';
}

export function groupToolsByCategory(tools: ToolCallItem[]): ToolCategoryGroup[] {
  const map = new Map<ToolCategory, ToolCallItem[]>();
  const order: ToolCategory[] = [];
  for (const tc of tools) {
    const cat = classifyToolCall(tc);
    if (!map.has(cat)) {
      map.set(cat, []);
      order.push(cat);
    }
    map.get(cat)!.push(tc);
  }
  return order.map((category) => {
    const meta = CATEGORY_META[category];
    return {
      category,
      label: meta.label,
      singularUnit: meta.singularUnit,
      pluralUnit: meta.pluralUnit,
      items: map.get(category)!
    };
  });
}

export function extractToolDetail(tc: ToolCallItem): string | undefined {
  if (tc.input) {
    try {
      const parsed = JSON.parse(tc.input) as Record<string, unknown>;
      const candidate =
        parsed.query ||
        parsed.url ||
        parsed.fileName ||
        parsed.path ||
        parsed.filePath ||
        parsed.command ||
        parsed.pattern ||
        parsed.title;
      if (typeof candidate === 'string' && candidate.trim()) {
        return candidate.trim();
      }
    } catch {
      // ignore non-JSON input
    }
  }
  if (tc.output) {
    const clean = tc.output.split('DOCGEN_ARTIFACT_JSON:')[0].trim();
    if (clean) return clean.slice(0, 140);
  }
  return undefined;
}

/**
 * Converts a ChatMessage into an ordered, Claude-style timeline of steps:
 * - Intermediate text before tool calls becomes 'step_text'
 * - Consecutive tool calls within a step are grouped by semantic category ('tool_step')
 * - Final assistant text after all tool calls becomes 'final_text'
 */
export function buildMessageTimeline(message: ChatMessage): TimelineBlock[] {
  const toolMap = new Map<string, ToolCallItem>();
  for (const tc of message.toolCalls) {
    toolMap.set(tc.id, tc);
  }

  // Fallback for legacy messages persisted before segments existed
  if (!message.segments || message.segments.length === 0) {
    const blocks: TimelineBlock[] = [];
    if (message.thinking) {
      blocks.push({ id: 'legacy-thinking', kind: 'thinking', text: message.thinking });
    }
    if (message.toolCalls.length > 0) {
      blocks.push({
        id: 'legacy-tools',
        kind: 'tool_step',
        groups: groupToolsByCategory(message.toolCalls),
        totalCount: message.toolCalls.length,
        hasRunning: message.toolCalls.some((t) => t.status === 'running')
      });
    }
    if (message.content) {
      blocks.push({ id: 'legacy-content', kind: 'final_text', text: message.content });
    }
    return blocks;
  }

  // Collapse consecutive tool segments into per-step tool_step blocks
  const rawBlocks: Array<
    | { id: string; kind: 'thinking'; text: string }
    | { id: string; kind: 'text'; text: string }
    | { id: string; kind: 'steering'; text: string; attachments?: AttachmentItem[]; createdAt?: string }
    | { id: string; kind: 'tool_step'; tools: ToolCallItem[] }
  > = [];

  for (const seg of message.segments) {
    if (seg.type === 'thinking') {
      if (!seg.text.trim()) continue;
      rawBlocks.push({ id: seg.id, kind: 'thinking', text: seg.text });
    } else if (seg.type === 'text') {
      if (!seg.text.trim()) continue;
      rawBlocks.push({ id: seg.id, kind: 'text', text: seg.text });
    } else if (seg.type === 'steering') {
      if (!seg.text.trim() && !(seg.attachments && seg.attachments.length > 0)) continue;
      rawBlocks.push({
        id: seg.id,
        kind: 'steering',
        text: seg.text,
        attachments: seg.attachments,
        createdAt: seg.createdAt
      });
    } else if (seg.type === 'tool') {
      const tc = toolMap.get(seg.toolCallId);
      if (!tc) continue;
      const last = rawBlocks[rawBlocks.length - 1];
      if (last && last.kind === 'tool_step') {
        last.tools.push(tc);
      } else {
        rawBlocks.push({ id: seg.id, kind: 'tool_step', tools: [tc] });
      }
    }
  }

  // Find index of the last tool_step or steering block: any text before it is intermediate ('step_text'),
  // and text after it (or when there are none) is the main 'final_text'.
  let lastDividerIdx = -1;
  for (let i = rawBlocks.length - 1; i >= 0; i--) {
    if (rawBlocks[i].kind === 'tool_step' || rawBlocks[i].kind === 'steering') {
      lastDividerIdx = i;
      break;
    }
  }

  return rawBlocks.map((b, idx): TimelineBlock => {
    if (b.kind === 'thinking') {
      return { id: b.id, kind: 'thinking', text: b.text };
    }
    if (b.kind === 'steering') {
      return {
        id: b.id,
        kind: 'steering',
        text: b.text,
        attachments: b.attachments,
        createdAt: b.createdAt
      };
    }
    if (b.kind === 'tool_step') {
      return {
        id: b.id,
        kind: 'tool_step',
        groups: groupToolsByCategory(b.tools),
        totalCount: b.tools.length,
        hasRunning: b.tools.some((t) => t.status === 'running')
      };
    }
    return {
      id: b.id,
      kind: idx < lastDividerIdx ? 'step_text' : 'final_text',
      text: b.text
    };
  });
}
