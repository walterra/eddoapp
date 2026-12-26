/**
 * Todo REST API routes.
 * Typed CRUD endpoints over the user's alpha4 todos in CouchDB (nano).
 * Requires JWT auth and userDatabaseMiddleware; static paths register before /:id.
 */
import { createEnv } from '@eddo/core-server';
import { type TodoAlpha4 } from '@eddo/core-shared';
import { SchemaValidationError } from '@eddo/core-shared/validation/schema_parser';
import { Hono, type Context } from 'hono';
import nano, { type DocumentScope } from 'nano';

import { getUserDatabaseContext, userDatabaseMiddleware } from '../middleware/user-db';
import { logger, withSpan } from '../utils/logger';
import { validationDetails } from '../utils/validation_details';
import {
  bulkUpdateTodos,
  createTodo,
  deleteTodo,
  getTodo,
  isNotFoundError,
  listActiveIds,
  listActivityTodos,
  listChildrenByParents,
  listContexts,
  listTags,
  listTodosInRange,
  updateTodo,
} from './todos_handlers';
import {
  activitiesWindowQuerySchema,
  bulkRequestSchema,
  childrenQuerySchema,
  dateRangeQuerySchema,
  removeClientRevision,
  todoBodySchema,
} from './todos_schemas';

/** Nano scope factory keyed by database name; injectable for tests. */
export type TodoDbProvider = (dbName: string) => DocumentScope<TodoAlpha4>;

interface TodoRouteOptions {
  readonly operation: string;
  readonly failureMessage: string;
}

/** Lazily creates a nano connection so module import never touches the environment. */
function createDbProvider(): TodoDbProvider {
  let connection: ReturnType<typeof nano> | null = null;
  return (dbName: string) => {
    connection ??= nano(createEnv().COUCHDB_URL);
    return connection.db.use<TodoAlpha4>(dbName);
  };
}

/** Parses a JSON request body, reporting malformed JSON as a validation failure. */
async function parseJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new SchemaValidationError([
      { path: '', code: 'invalid_json', message: 'Invalid JSON body' },
    ]);
  }
}

/** Maps handler failures to the API error envelope with consistent statuses. */
function toErrorResponse(c: Context, options: TodoRouteOptions, error: unknown): Response {
  if (error instanceof SchemaValidationError) {
    return c.json({ error: options.failureMessage, details: validationDetails(error) }, 400);
  }
  if (isNotFoundError(error)) {
    return c.json({ error: 'Todo not found' }, 404);
  }
  logger.error({ error }, `Todo ${options.operation} route failed`);
  return c.json({ error: 'Internal server error' }, 500);
}

/** Wraps a handler in a telemetry span and unified error mapping. */
function runTodoRoute(
  c: Context,
  options: TodoRouteOptions,
  handler: () => Promise<Response>,
): Promise<Response> {
  const attributes: Record<string, string> = { 'http.method': c.req.method };
  const todoId = c.req.param('id');
  if (todoId) attributes['todo.id'] = todoId;
  return withSpan(`todo_rest_${options.operation}`, attributes, async () => {
    try {
      return await handler();
    } catch (error) {
      return toErrorResponse(c, options, error);
    }
  });
}

/** Resolves the todo database for the authenticated user. */
function userDb(c: Context, dbProvider: TodoDbProvider): DocumentScope<TodoAlpha4> {
  return dbProvider(getUserDatabaseContext(c).userDatabaseName);
}

/** Registers the aggregation endpoints fed by CouchDB views. */
function registerTodoAggregationRoutes(todosApp: Hono, dbProvider: TodoDbProvider): void {
  todosApp.get('/contexts', (c) =>
    runTodoRoute(c, { operation: 'contexts', failureMessage: 'Request failed' }, async () =>
      c.json({ contexts: await listContexts(userDb(c, dbProvider)) }),
    ),
  );

  todosApp.get('/tags', (c) =>
    runTodoRoute(c, { operation: 'tags', failureMessage: 'Request failed' }, async () =>
      c.json({ tags: await listTags(userDb(c, dbProvider)) }),
    ),
  );

  todosApp.get('/active', (c) =>
    runTodoRoute(c, { operation: 'active', failureMessage: 'Request failed' }, async () =>
      c.json({ ids: await listActiveIds(userDb(c, dbProvider)) }),
    ),
  );

  todosApp.get('/activities', (c) =>
    runTodoRoute(
      c,
      { operation: 'activities', failureMessage: 'Invalid window parameters' },
      async () =>
        c.json({
          todos: await listActivityTodos(
            userDb(c, dbProvider),
            activitiesWindowQuerySchema.parse(c.req.query()),
          ),
        }),
    ),
  );
}

/** Registers the read endpoints; static paths register before /:id. */
function registerTodoReadRoutes(todosApp: Hono, dbProvider: TodoDbProvider): void {
  todosApp.get('/', (c) =>
    runTodoRoute(c, { operation: 'list', failureMessage: 'Invalid query parameters' }, async () =>
      c.json({
        todos: await listTodosInRange(
          userDb(c, dbProvider),
          dateRangeQuerySchema.parse(c.req.query()),
        ),
      }),
    ),
  );

  todosApp.get('/children', (c) =>
    runTodoRoute(
      c,
      { operation: 'children', failureMessage: 'Invalid query parameters' },
      async () =>
        c.json({
          todos: await listChildrenByParents(
            userDb(c, dbProvider),
            childrenQuerySchema.parse(c.req.query()),
          ),
        }),
    ),
  );

  registerTodoAggregationRoutes(todosApp, dbProvider);

  todosApp.get('/:id', (c) =>
    runTodoRoute(c, { operation: 'get', failureMessage: 'Request failed' }, async () =>
      c.json(await getTodo(userDb(c, dbProvider), c.req.param('id'))),
    ),
  );
}

/** Registers the write endpoints; /bulk registers before /:id. */
function registerTodoWriteRoutes(todosApp: Hono, dbProvider: TodoDbProvider): void {
  todosApp.post('/bulk', (c) =>
    runTodoRoute(c, { operation: 'bulk', failureMessage: 'Invalid request body' }, async () => {
      const body = bulkRequestSchema.parse(await parseJsonBody(c));
      return c.json(await bulkUpdateTodos(userDb(c, dbProvider), body.todos));
    }),
  );

  todosApp.post('/', (c) =>
    runTodoRoute(c, { operation: 'create', failureMessage: 'Invalid request body' }, async () =>
      c.json(
        await createTodo(userDb(c, dbProvider), todoBodySchema.parse(await parseJsonBody(c))),
        201,
      ),
    ),
  );

  todosApp.put('/:id', (c) =>
    runTodoRoute(c, { operation: 'update', failureMessage: 'Invalid request body' }, async () => {
      const update = todoBodySchema.parse(removeClientRevision(await parseJsonBody(c)));
      return c.json(await updateTodo(userDb(c, dbProvider), c.req.param('id'), update));
    }),
  );

  todosApp.delete('/:id', (c) =>
    runTodoRoute(c, { operation: 'delete', failureMessage: 'Request failed' }, async () => {
      await deleteTodo(userDb(c, dbProvider), c.req.param('id'));
      return c.body(null, 204);
    }),
  );
}

/** Builds the todo routes app with all endpoints; static paths register before /:id. */
export function createTodosRoutes(dbProvider: TodoDbProvider = createDbProvider()): Hono {
  const todosApp = new Hono();
  todosApp.use('/*', userDatabaseMiddleware);
  registerTodoReadRoutes(todosApp, dbProvider);
  registerTodoWriteRoutes(todosApp, dbProvider);
  return todosApp;
}

/** Todo REST routes for mounting at /api/todos. */
export const todosRoutes = createTodosRoutes();
