import type { RuntimeRequestInput } from './state.js';

export type ChatCommand = 'new';

/** Restricts native command handling to web submissions. */
export function requestChatCommand(input: RuntimeRequestInput): ChatCommand | undefined {
  if (!('account' in input) || input.source.channel !== 'web') return undefined;
  return parseChatCommand(input.text);
}

/** Recognizes exact host commands without interpreting ordinary messages or command arguments. */
export function parseChatCommand(text: string): ChatCommand | undefined {
  const commands = new Map<string, ChatCommand>([['/new', 'new']]);
  return commands.get(text.trim());
}

/** Returns deterministic command output without invoking a model. */
export function chatCommandAnswer(command: ChatCommand): string {
  switch (command) {
    case 'new':
      return 'Started a new conversation.';
    default: {
      const unsupported: never = command;
      throw new Error(`Unsupported chat command: ${unsupported}`);
    }
  }
}
