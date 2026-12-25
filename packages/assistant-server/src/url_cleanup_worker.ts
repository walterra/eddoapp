import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import {
  defineDoc,
  type ConversationId,
  type Harness,
  type TaskId,
} from '@earendil-works/pi-durable';
import type { ResolvedRuntimeOptions } from './runtime.js';
import { createUrlCleanupTask } from './url_cleanup_task.js';

const CleanupWorker = defineDoc({
  kind: 'eddo.url-cleanup-worker',
  version: 1,
  scope: 'session',
  checkpointWhen: () => true,
  initial: (): { conversation?: ConversationId; task?: TaskId<string> } => ({}),
});

/** Starts one account-scoped worker; the task's checkpoint survives host shutdown and recovery. */
export async function startUrlCleanupWorker(
  harness: Harness,
  options: ResolvedRuntimeOptions,
): Promise<void> {
  if (!options.urlCleanup) return;
  let conversation = (await harness.snapshot(CleanupWorker, context))?.conversation;
  if (conversation === undefined) {
    const created = await harness.createConversation(
      {
        ownership: { kind: 'ownerless' },
        agent: { model: options.model, thinkingLevel: 'off' },
        init: async (tx, id) => {
          (await tx.doc(CleanupWorker)).conversation = id;
        },
      },
      context,
    );
    conversation = created.id;
  }
  const conversationId = conversation;
  await harness.commit(async (tx) => {
    const worker = await tx.doc(CleanupWorker);
    const previous = worker.task === undefined ? undefined : await tx.task(worker.task);
    if (previous && previous.state.status !== 'terminal') return;
    worker.task = await tx.createTask(
      createUrlCleanupTask(options.urlCleanup!),
      {},
      {
        conversationId,
        ownership: { kind: 'conversation' },
        background: true,
      },
    );
  }, context);
}
