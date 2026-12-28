/**
 * Island registration entry point: pulled in once from the host bundle
 * (eddo.tsx) so every migrated ordito island registers itself. Each module
 * registers one island name and lazily loads its view chunk on first mount.
 */

import './todo_board_island';
import './todo_table_island';
