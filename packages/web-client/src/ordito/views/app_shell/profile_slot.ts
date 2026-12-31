/**
 * Profile page slot: the React UserProfile behind the ordito adapter.
 *
 * The profile page stays React until it is ported (migration bridge, like
 * the graph slot): the adapter renders it into a host element with the
 * shell's onClose callback and tears the React root down with the shell
 * view. React therefore appears here only through the interop seam.
 */

import { adapt, type AdaptedComponent } from '@orditojs/core';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { UserProfile } from '../../../components/user_profile';

/** Props of the profile slot. */
export interface ProfileSlotProps {
  /** Called when the profile page requests closing (back to todos). */
  readonly onClose: () => void;
}

/** Mounts the React profile page into `el`; returns the teardown. */
function renderProfilePage(el: Element, props: ProfileSlotProps): () => void {
  const root: Root = createRoot(el);
  root.render(createElement(UserProfile, { onClose: props.onClose }));
  return (): void => root.unmount();
}

/** The adapted profile component (mount-only; props are fixed per mount). */
const profileSlot: AdaptedComponent<ProfileSlotProps> = adapt<ProfileSlotProps>(renderProfilePage);

/**
 * Mounts the profile slot into `container`.
 *
 * @param container the element the profile page renders into
 * @param props the slot props (onClose back to the todos view)
 * @return disposer unmounting the React root
 */
export function mountProfileSlot(container: HTMLElement, props: ProfileSlotProps): () => void {
  const result = profileSlot(props);
  container.append(...result.fragment.childNodes);
  return (): void => result.dispose();
}
