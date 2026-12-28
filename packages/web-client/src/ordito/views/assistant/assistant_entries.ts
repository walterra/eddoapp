/**
 * Assistant panel entry model and message projection.
 *
 * Panel entries are the committed thread state: user/assistant messages
 * (text, thinking, images) and tool-call cards. projectMessageEnd maps
 * pi-coding-agent message_end payloads onto entries — assistant messages
 * append their text plus one running card per toolCall block, toolResult
 * messages resolve the matching card. historyToPanelEntries replays the
 * same projection over persisted session entries for hydration.
 */

import type { SessionEntry } from '@eddo/core-shared';

/** Tool lifecycle states (mirrors the chat kit's ToolStatus). */
export type ToolStatus = 'running' | 'done' | 'errored';

/** One committed panel entry: a chat message or a tool-call card. */
export type PanelEntry =
  | {
      kind: 'user';
      id: string;
      content: string;
      /** Images carried by the message as data or remote URLs. */
      images?: readonly string[];
    }
  | {
      kind: 'assistant';
      id: string;
      content: string;
      /** Joined thinking blocks (assistant reasoning); omitted when empty. */
      thinking?: string;
      /** Images carried by the message as data or remote URLs. */
      images?: readonly string[];
    }
  | {
      kind: 'tool';
      id: string;
      name: string;
      args: unknown;
      result: unknown;
      status: ToolStatus;
    };

/** A message payload as streamed by the prompt SSE feed. */
interface PiMessagePayload {
  role: string;
  content?: unknown;
  toolCallId?: string;
  isError?: boolean;
}

/** Joins the text blocks of a message payload. */
export function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .filter((block): block is { type: 'text'; text: string } => {
      const candidate = block as { type?: unknown; text?: unknown };
      return candidate.type === 'text' && typeof candidate.text === 'string';
    })
    .map((block) => block.text)
    .join('\n');
}

/** Joins the thinking blocks of a message payload. */
export function thinkingOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .flatMap((block) => {
      const candidate = block as { type?: unknown; thinking?: unknown };
      return candidate.type === 'thinking' && typeof candidate.thinking === 'string'
        ? [candidate.thinking]
        : [];
    })
    .join('\n');
}

/**
 * Extracts the image sources of a message payload.
 *
 * Supports the persisted core-shared shape (`source` union) and the
 * pi-coding-agent wire shape (`data` + `mimeType` directly).
 *
 * @param content the message content to scan
 * @return data or remote URLs, in block order
 */
export function imagesOf(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const candidate = block as {
      type?: unknown;
      source?: unknown;
      data?: unknown;
      mimeType?: unknown;
    };
    if (candidate.type !== 'image') return [];
    const source = candidate.source as
      { type?: unknown; data?: unknown; mediaType?: unknown; url?: unknown } | undefined;
    if (source !== undefined) {
      if (source.type === 'base64' && typeof source.data === 'string') {
        return [`data:${String(source.mediaType ?? 'image/png')};base64,${source.data}`];
      }
      if (source.type === 'url' && typeof source.url === 'string') return [source.url];
    }
    if (typeof candidate.data === 'string') {
      return [`data:${String(candidate.mimeType ?? 'image/png')};base64,${candidate.data}`];
    }
    return [];
  });
}

/** Extracts toolCall blocks from a message payload. */
function toolCallsOf(content: unknown): Array<{ id: string; name: string; args: unknown }> {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const candidate = block as { type?: unknown; id?: unknown; name?: unknown };
    if (candidate.type !== 'toolCall' || typeof candidate.id !== 'string') return [];
    return [{ id: candidate.id, name: String(candidate.name ?? ''), args: block }];
  });
}

/** Narrows an event payload into a PiMessagePayload, or null. */
function asPayload(value: unknown): PiMessagePayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as { role?: unknown };
  return typeof candidate.role === 'string' ? (value as PiMessagePayload) : null;
}

/** Tool entry type guard. */
export function isToolEntry(entry: PanelEntry): entry is Extract<PanelEntry, { kind: 'tool' }> {
  return entry.kind === 'tool';
}

/** Builds the committed entries for one assistant message payload. */
function assistantEntriesOf(payload: PiMessagePayload, nextId: () => string): PanelEntry[] {
  const text = textOf(payload.content);
  const thinking = thinkingOf(payload.content);
  const images = imagesOf(payload.content);
  const message: PanelEntry[] =
    text === ''
      ? []
      : [
          {
            kind: 'assistant',
            id: nextId(),
            content: text,
            ...(thinking === '' ? {} : { thinking }),
            ...(images.length === 0 ? {} : { images }),
          },
        ];
  const calls: PanelEntry[] = toolCallsOf(payload.content).map((call) => ({
    kind: 'tool',
    id: `tool:${call.id}`,
    name: call.name,
    args: call.args,
    result: undefined,
    status: 'running',
  }));
  return [...message, ...calls];
}

/** Resolves the tool card matching a toolResult payload. */
function withResolvedToolResult(
  previous: readonly PanelEntry[],
  payload: PiMessagePayload,
): readonly PanelEntry[] {
  const toolId = `tool:${payload.toolCallId ?? ''}`;
  return previous.map((entry) =>
    isToolEntry(entry) && entry.id === toolId
      ? {
          ...entry,
          result: textOf(payload.content),
          status: payload.isError ? 'errored' : 'done',
        }
      : entry,
  );
}

/**
 * Projects one message_end payload (assistant or toolResult) onto entries.
 *
 * @param previous the current entries
 * @param message the message_end message payload
 * @param nextId stable entry-id source
 * @return the projected entries
 */
export function projectMessageEnd(
  previous: readonly PanelEntry[],
  message: unknown,
  nextId: () => string,
): readonly PanelEntry[] {
  const payload = asPayload(message);
  if (payload === null) return previous;
  if (payload.role === 'assistant') return [...previous, ...assistantEntriesOf(payload, nextId)];
  if (payload.role === 'toolResult') return withResolvedToolResult(previous, payload);
  return previous;
}

/** Builds the user entry for one persisted user message. */
function userEntryOf(message: { content?: unknown }, id: string): PanelEntry | undefined {
  const text = typeof message.content === 'string' ? message.content : textOf(message.content);
  const images = imagesOf(message.content);
  if (text === '' && images.length === 0) return undefined;
  return {
    kind: 'user',
    id,
    content: text,
    ...(images.length === 0 ? {} : { images }),
  };
}

/**
 * Builds panel entries from persisted thread entries (history hydration).
 *
 * User entries append their text (and images when carried as content
 * blocks); assistant and toolResult entries go through the same projection
 * as live message_end events, so tool cards resolve against their calls.
 *
 * @param entries the persisted session entries
 * @return the panel entries for the thread
 */
export function historyToPanelEntries(entries: readonly SessionEntry[]): readonly PanelEntry[] {
  let sequence = 0;
  const nextId = (): string => `history-${(sequence += 1)}`;
  return entries.reduce<readonly PanelEntry[]>((collected, entry) => {
    if (entry.type !== 'message') return collected;
    const message = entry.message as { role?: string; content?: unknown };
    if (message.role === 'user') {
      const user = userEntryOf(message, nextId());
      return user === undefined ? collected : [...collected, user];
    }
    return projectMessageEnd(collected, entry.message, nextId);
  }, []);
}
