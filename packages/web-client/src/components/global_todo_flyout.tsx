/**
 * Global ordito flyout mount.
 *
 * Mounts the ordito todo flyout (ordito/views/flyout/flyout_panel.ts) into
 * the host once; the drawer itself reacts to the flyout singleton's open
 * todo id, so no re-keying is needed. Replaces the React TodoFlyout drawer.
 */
import { type FC, useEffect } from 'react';

import { mountTodoFlyout } from '../ordito/views/flyout/flyout_panel';

/**
 * Mounts the global todo flyout.
 * Use this once per app; consumers open todos through the flyout state
 * (ordito flyout singleton) or the React adapter (hooks/use_todo_flyout).
 */
export const GlobalTodoFlyout: FC = () => {
  useEffect(() => mountTodoFlyout(), []);
  return null;
};
