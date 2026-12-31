/**
 * Integration test for the island registration wiring: importing ./islands
 * registers the todo-board and todo-table islands, and mountOrditoIslands
 * mounts the real view chunks into the marker elements (views render with
 * the host settings snapshot; failed fetches fall back to the views' own
 * empty/error states).
 */

import { describe, expect, it, vi } from 'vitest';

import { mountOrditoIslands } from '../shell/ordito_islands';

import { type OrditoIslandSettings, setOrditoIslandSettings } from './island_settings';
import './islands';

const SETTINGS: OrditoIslandSettings = {
  now: new Date('2026-04-15T12:00:00Z'),
  selectedTimeRange: { type: 'current-week' },
  timeZone: 'UTC',
};

/** Lets the lazy loader chain (await + dynamic import + mount) settle. */
const settleIslands = async (): Promise<void> => {
  await vi.waitFor(
    () => {
      expect(document.querySelector('.ob-board, .todo-table')).not.toBeNull();
    },
    { timeout: 5000 },
  );
};

/** Puts a lone island marker into the document body. */
const mountMarker = (name: string): Element => {
  document.body.innerHTML = `<div data-ordito-island="${name}"></div>`;
  const marker = document.querySelector(`[data-ordito-island="${name}"]`);
  if (marker === null) throw new Error('marker missing');
  return marker;
};

describe('island registrations', () => {
  it('mounts the ordito board into a todo-board marker', async () => {
    setOrditoIslandSettings(SETTINGS);
    const marker = mountMarker('todo-board');
    const disposeIslands = mountOrditoIslands(document.body);
    await settleIslands();
    expect(marker.querySelector('.ob-board')).not.toBeNull();
    disposeIslands();
    document.body.innerHTML = '';
  });

  it('mounts the ordito table into a todo-table marker', async () => {
    setOrditoIslandSettings(SETTINGS);
    const marker = mountMarker('todo-table');
    const disposeIslands = mountOrditoIslands(document.body);
    await settleIslands();
    expect(marker.querySelector('.todo-table')).not.toBeNull();
    disposeIslands();
    document.body.innerHTML = '';
  });
});
