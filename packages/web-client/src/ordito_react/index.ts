/**
 * React↔ordito interop: hooks consuming ordito resources, mutations, and
 * signals from React components. See README.md for the single-kernel-
 * instance rule and usage examples.
 */

export { subscribeViaEffect } from './effect_bridge';
export { useOrditoMutation, type OrditoMutationResult } from './use_ordito_mutation';
export { useOrditoResource, type OrditoResourceResult } from './use_ordito_resource';
export { useOrditoSignal } from './use_ordito_signal';
