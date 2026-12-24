import { CouchDBContainer } from '@testcontainers/couchdb';
import bcrypt from 'bcryptjs';
import { mkdir, writeFile } from 'node:fs/promises';

import { createUserRegistry, validateEnv } from '../../packages/core-server/src/index';
import {
  createDefaultUserPreferences,
  DESIGN_DOCS,
  REQUIRED_INDEXES,
  type TodoAlpha3,
} from '../../packages/core-shared/src/index';

const output = new URL('./runtime/', import.meta.url);
const username = 'teaser';
const password = 'eddo-demo-only-2026';

/** Starts an isolated database and retains ownership until termination. */
async function provision(): Promise<void> {
  const container = await new CouchDBContainer('couchdb:3.5')
    .withUsername('admin')
    .withPassword('teaser-container-only')
    .start();
  const url = container.getUrl();
  const settings = createSettings(url);
  const todos = await seedDatabase(url, settings);
  await saveRuntime(container.getId(), settings, todos);
  console.log(`ready: ${todos.length} demo todos; environment: dev/teaser/runtime/app.env`);
  const shutdown = async (): Promise<void> => {
    await container.stop();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  setInterval(() => undefined, 60_000);
}

/** Returns configuration restricted to the disposable database. */
function createSettings(url: string): Record<string, string> {
  return {
    NODE_ENV: 'development',
    COUCHDB_URL: url,
    DATABASE_PREFIX: 'eddo_teaser',
    COUCHDB_DB_NAME: 'eddo_teaser',
    PORT: '3100',
    CORS_ORIGIN: 'http://localhost:5173',
    JWT_SECRET: 'isolated-teaser-only-jwt-secret-not-for-production',
    ELASTICSEARCH_URL: '',
    OTEL_SDK_DISABLED: 'true',
    VITE_OTEL_ENABLED: 'false',
  };
}

/** Seeds a registered user and genuine application documents. */
async function seedDatabase(url: string, settings: Record<string, string>): Promise<TodoAlpha3[]> {
  const env = validateEnv(settings);
  const registry = createUserRegistry(url, env);
  await registry.ensureDatabase();
  await registry.create({
    username,
    email: 'teaser@example.invalid',
    password_hash: await bcrypt.hash(password, 12),
    database_name: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    permissions: ['read', 'write'],
    status: 'active',
    version: 'alpha2',
    preferences: createDefaultUserPreferences(),
  });
  await registry.ensureUserDatabase(username);
  const db = registry.getUserDatabase(username);
  for (const doc of DESIGN_DOCS) await db.insert(doc);
  for (const index of REQUIRED_INDEXES) await db.createIndex(index);
  const todos = createDemoTodos();
  await db.bulk({ docs: todos });
  return todos;
}

/** Records connection settings and screenshot provenance. */
async function saveRuntime(
  containerId: string,
  settings: Record<string, string>,
  todos: TodoAlpha3[],
): Promise<void> {
  await mkdir(output, { recursive: true });
  await writeFile(
    new URL('app.env', output),
    Object.entries(settings)
      .map(([key, value]) => `export ${key}=${JSON.stringify(value)}`)
      .join('\n') + '\n',
    { mode: 0o600 },
  );
  await writeFile(
    new URL('provenance.json', output),
    JSON.stringify(
      {
        containerId,
        database: 'eddo_teaser_user_teaser',
        username,
        password,
        todoIds: todos.map((todo) => todo._id),
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
}

/** Creates invented project work with real relationships and tracked time. */
function createDemoTodos(): TodoAlpha3[] {
  const titles = demoTitles;
  const today = new Date();
  today.setUTCHours(9, 0, 0, 0);
  const ids = titles.map((_, i) => new Date(today.getTime() - 86_400_000 + i * 1000).toISOString());
  return titles.map((title, i) => createDemoTodo(title, i, { today, ids }));
}

const demoTitles = [
  'Launch the Eddo developer preview',
  'Design a calmer weekly workflow',
  'Connect humans and coding agents',
  'Build the shared task graph',
  'Review offline sync recovery',
  'Polish keyboard navigation',
  'Document the next action',
  'Record the product walkthrough',
  'Review launch checklist',
  'Ship the developer preview',
  'Read: local-first software',
  'Plan tomorrow in five minutes',
];

interface DemoContext {
  today: Date;
  ids: string[];
}

function createDemoTodo(title: string, i: number, { today, ids }: DemoContext): TodoAlpha3 {
  return {
    _id: ids[i],
    version: 'alpha3',
    title,
    description:
      i === 0
        ? 'One shared place for the work. Built for humans and coding agents.'
        : 'Invented demo work for the Eddo product teaser.',
    context: i < 10 ? 'eddo' : 'personal',
    due: new Date(today.getTime() + (i % 3) * 86_400_000).toISOString(),
    tags: [demoTag(i)],
    completed: [4, 5].includes(i) ? today.toISOString() : null,
    parentId: [1, 2, 3, 4, 5, 6, 7, 8, 9].includes(i) ? ids[0] : null,
    blockedBy: i === 9 ? [ids[8]] : undefined,
    active:
      i < 8
        ? {
            [new Date(today.getTime() - 3_600_000 * (i + 1)).toISOString()]: new Date(
              today.getTime() - 3_600_000 * (i + 1) + (20 + i * 5) * 60_000,
            ).toISOString(),
          }
        : {},
    metadata: [2, 3, 4, 5, 6].includes(i)
      ? {
          'agent:session': 'demo-shared-work',
          'agent:files': ['packages/web-client/src/components/todo_graph.tsx'],
        }
      : undefined,
    link: null,
    repeat: i === 11 ? 1 : null,
  };
}

function demoTag(index: number): string {
  if (index === 0) return 'gtd:project';
  return index === 9 ? 'gtd:blocked' : 'gtd:next';
}

await provision();
