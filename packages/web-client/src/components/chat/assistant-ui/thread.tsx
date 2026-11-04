/**
 * Minimal Thread component for assistant-ui rendering.
 * Based on assistant-ui primitives but simplified for our use case.
 * Styled to match Eddo's activity sidebar and table view.
 */

import {
  ActionBarPrimitive,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
} from '@assistant-ui/react';
import { ArrowUpIcon, Copy, LoaderCircle, Square } from 'lucide-react';
import type { FC } from 'react';
import { createContext, useContext } from 'react';

import { ImageLightboxProvider, useImageLightbox } from './image-lightbox-context';
import { MarkdownText } from './markdown-text';

/** Reasoning visibility context */
interface ReasoningVisibilityContextValue {
  showReasoning: boolean;
}

const ReasoningVisibilityContext = createContext<ReasoningVisibilityContextValue>({
  showReasoning: true,
});

function useReasoningVisibility(): ReasoningVisibilityContextValue {
  return useContext(ReasoningVisibilityContext);
}

/** Props for Thread */
export interface ThreadProps {
  showReasoning: boolean;
  allowCancellation?: boolean;
  maxMessageLength?: number;
}

/** Main Thread component */
export const Thread: FC<ThreadProps> = ({
  showReasoning,
  allowCancellation = true,
  maxMessageLength,
}) => {
  return (
    <ImageLightboxProvider>
      <ReasoningVisibilityContext.Provider value={{ showReasoning }}>
        <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col bg-neutral-50 dark:bg-neutral-800">
          <ThreadPrimitive.Viewport className="flex flex-1 flex-col overflow-y-auto">
            <ThreadPrimitive.Empty>
              <ThreadWelcome />
            </ThreadPrimitive.Empty>

            <ThreadPrimitive.Messages
              components={{
                UserMessage,
                AssistantMessage,
              }}
            />
          </ThreadPrimitive.Viewport>

          <div className="border-t border-neutral-200 p-3 dark:border-neutral-700">
            <Composer allowCancellation={allowCancellation} maxMessageLength={maxMessageLength} />
          </div>
        </ThreadPrimitive.Root>
      </ReasoningVisibilityContext.Provider>
    </ImageLightboxProvider>
  );
};

/** Welcome message when thread is empty */
const ThreadWelcome: FC = () => {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-4">
      <div className="text-center">
        <h2 className="text-lg font-semibold text-neutral-700 dark:text-neutral-300">
          Start a conversation
        </h2>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          Type a message to begin chatting with the AI assistant.
        </p>
      </div>
    </div>
  );
};

/** Message composer */
interface ComposerProps {
  allowCancellation: boolean;
  maxMessageLength?: number;
}
const Composer: FC<ComposerProps> = ({ allowCancellation, maxMessageLength }) => {
  return (
    <ComposerPrimitive.Root className="flex items-end gap-2">
      <ComposerPrimitive.Input
        aria-label="Message"
        autoFocus
        className="focus:border-primary-500 focus:ring-primary-500 min-w-0 flex-1 resize-none rounded-lg border border-neutral-300 bg-white p-3 text-sm outline-none focus:ring-1 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100"
        maxLength={maxMessageLength}
        placeholder="Type a message..."
        rows={1}
      />

      <ThreadPrimitive.If running={false}>
        <ComposerPrimitive.Send asChild>
          <button
            aria-label="Send message"
            className="bg-primary-600 hover:bg-primary-700 flex h-10 w-10 items-center justify-center rounded-lg text-white disabled:opacity-50"
            type="submit"
          >
            <ArrowUpIcon className="h-5 w-5" />
          </button>
        </ComposerPrimitive.Send>
      </ThreadPrimitive.If>

      <ThreadPrimitive.If running>
        {allowCancellation ? (
          <ComposerPrimitive.Cancel asChild>
            <button
              aria-label="Stop generation"
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
              type="button"
            >
              <Square className="h-4 w-4" />
            </button>
          </ComposerPrimitive.Cancel>
        ) : (
          <span
            aria-label="Assistant response pending"
            className="flex h-10 w-10 items-center justify-center text-neutral-500"
            role="status"
          >
            <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin" />
          </span>
        )}
      </ThreadPrimitive.If>
    </ComposerPrimitive.Root>
  );
};

/** User message component */
const UserMessage: FC = () => {
  return (
    <MessagePrimitive.Root className="border-b border-neutral-200 px-3 py-3 dark:border-neutral-700">
      <div className="text-sm text-neutral-900 dark:text-neutral-100">
        <MessagePrimitive.Content />
      </div>
    </MessagePrimitive.Root>
  );
};

/** Image component for message content with lightbox support */
const ImageBlock: FC<{ image: string }> = ({ image }) => {
  const { openLightbox } = useImageLightbox();

  return (
    <div className="my-2">
      <img
        alt="Generated content"
        className="max-w-full cursor-pointer rounded-lg shadow-md transition-opacity hover:opacity-90"
        onClick={() => openLightbox(image)}
        src={image}
      />
    </div>
  );
};

/** Assistant message component - full width */
const AssistantMessage: FC = () => {
  return (
    <MessagePrimitive.Root className="relative w-full border-b border-neutral-200 bg-white py-3 pr-12 pl-3 dark:border-neutral-700 dark:bg-neutral-900">
      <div className="w-full overflow-hidden text-sm text-neutral-900 dark:text-neutral-100">
        <MessagePrimitive.Content
          components={{
            Text: MarkdownText,
            Reasoning: ReasoningBlock,
            Image: ImageBlock,
          }}
        />
      </div>
      <AssistantActionBar />
    </MessagePrimitive.Root>
  );
};

/** Reasoning/thinking block */
const ReasoningBlock: FC = () => {
  const { showReasoning } = useReasoningVisibility();
  if (!showReasoning) return null;

  return (
    <div className="my-2 rounded border-l-4 border-purple-500 bg-purple-50 p-3 text-sm dark:bg-purple-900/20">
      <div className="mb-1 font-medium text-purple-700 dark:text-purple-300">Thinking...</div>
      <MarkdownText />
    </div>
  );
};

/** Action bar for assistant messages */
const AssistantActionBar: FC = () => {
  return (
    <ActionBarPrimitive.Root className="absolute top-2 right-2 text-neutral-400 dark:text-neutral-500">
      <ActionBarPrimitive.Copy asChild>
        <button
          aria-label="Copy message"
          className="focus-visible:ring-primary-500 flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-neutral-100 hover:text-neutral-700 focus-visible:ring-2 focus-visible:outline-none dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          title="Copy message"
          type="button"
        >
          <Copy aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>
  );
};
