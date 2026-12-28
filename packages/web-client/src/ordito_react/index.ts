/**
 * React↔ordito interop: thin re-export barrel for @orditojs/react-adapter,
 * which upstreams the hooks web-client used to maintain here. See README.md
 * for the single-kernel-instance rule.
 */

export {
  subscribeViaEffect,
  useOrditoMutation,
  useOrditoResource,
  useOrditoSignal,
  type MutationStatus,
  type UseOrditoMutationResult,
  type UseOrditoResourceResult,
} from '@orditojs/react-adapter';
