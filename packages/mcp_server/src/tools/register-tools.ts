/**
 * MCP tool registration with tracing support
 */
import type { AttachmentDoc, TodoAlpha4 } from '@eddo/core-server';
import type { Client } from '@elastic/elasticsearch';
import type nano from 'nano';
import type { ToolRegistry } from '../tool_registry.js';

import {
  addNoteDescription,
  addNoteParameters,
  createTodoDescription,
  createTodoParameters,
  deleteAttachmentDescription,
  deleteAttachmentParameters,
  deleteNoteDescription,
  deleteNoteParameters,
  deleteTodoDescription,
  deleteTodoParameters,
  executeAddNote,
  executeCreateTodo,
  executeDeleteAttachment,
  executeDeleteNote,
  executeDeleteTodo,
  executeGetActiveTimeTracking,
  executeGetAttachment,
  executeGetBriefingData,
  executeGetRecapData,
  executeGetServerInfo,
  executeGetTodo,
  executeGetUserInfo,
  executeListAttachments,
  executeListTodos,
  executeSearchTodos,
  executeStartTimeTracking,
  executeStopTimeTracking,
  executeToggleCompletion,
  executeUpdateNote,
  executeUpdateTodo,
  executeUploadAttachment,
  getActiveTimeTrackingDescription,
  getActiveTimeTrackingParameters,
  getAttachmentDescription,
  getAttachmentParameters,
  getBriefingDataDescription,
  getBriefingDataParameters,
  getRecapDataDescription,
  getRecapDataParameters,
  getServerInfoDescription,
  getServerInfoParameters,
  getTodoDescription,
  getTodoParameters,
  getUserInfoDescription,
  getUserInfoParameters,
  listAttachmentsDescription,
  listAttachmentsParameters,
  listTodosDescription,
  listTodosParameters,
  searchTodosDescription,
  searchTodosParameters,
  startTimeTrackingDescription,
  startTimeTrackingParameters,
  stopTimeTrackingDescription,
  stopTimeTrackingParameters,
  toggleCompletionDescription,
  toggleCompletionParameters,
  updateNoteDescription,
  updateNoteParameters,
  updateTodoDescription,
  updateTodoParameters,
  uploadAttachmentDescription,
  uploadAttachmentParameters,
} from './index.js';
import { registerUrlTools } from './register_url_tools.js';
import { wrapToolExecution } from './tool-wrapper.js';
import type { ToolContext } from './types.js';

type GetUserDbFn = (context: ToolContext) => nano.DocumentScope<TodoAlpha4>;
type GetAttachmentsDbFn = (context: ToolContext) => nano.DocumentScope<AttachmentDoc>;
type GetEsClientFn = () => Client | null;

/** Registers todo CRUD tools */
function registerTodoTools(
  server: ToolRegistry,
  getUserDb: GetUserDbFn,
  couch: nano.ServerScope,
): void {
  server.addTool({
    name: 'createTodo',
    description: createTodoDescription,
    parameters: createTodoParameters,
    execute: wrapToolExecution('createTodo', (args, ctx) =>
      executeCreateTodo(args, ctx, getUserDb, couch),
    ),
  });

  server.addTool({
    name: 'listTodos',
    description: listTodosDescription,
    parameters: listTodosParameters,
    execute: wrapToolExecution('listTodos', (args, ctx) => executeListTodos(args, ctx, getUserDb)),
  });

  server.addTool({
    name: 'getTodo',
    description: getTodoDescription,
    parameters: getTodoParameters,
    execute: wrapToolExecution('getTodo', (args, ctx) => executeGetTodo(args, ctx, getUserDb)),
  });

  server.addTool({
    name: 'updateTodo',
    description: updateTodoDescription,
    parameters: updateTodoParameters,
    execute: wrapToolExecution('updateTodo', (args, ctx) =>
      executeUpdateTodo(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'toggleTodoCompletion',
    description: toggleCompletionDescription,
    parameters: toggleCompletionParameters,
    execute: wrapToolExecution('toggleTodoCompletion', (args, ctx) =>
      executeToggleCompletion(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'deleteTodo',
    description: deleteTodoDescription,
    parameters: deleteTodoParameters,
    execute: wrapToolExecution('deleteTodo', (args, ctx) =>
      executeDeleteTodo(args, ctx, getUserDb),
    ),
  });
}

/** Registers note management tools */
function registerNoteTools(server: ToolRegistry, getUserDb: GetUserDbFn): void {
  server.addTool({
    name: 'addNote',
    description: addNoteDescription,
    parameters: addNoteParameters,
    execute: wrapToolExecution('addNote', (args, ctx) => executeAddNote(args, ctx, getUserDb)),
  });

  server.addTool({
    name: 'updateNote',
    description: updateNoteDescription,
    parameters: updateNoteParameters,
    execute: wrapToolExecution('updateNote', (args, ctx) =>
      executeUpdateNote(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'deleteNote',
    description: deleteNoteDescription,
    parameters: deleteNoteParameters,
    execute: wrapToolExecution('deleteNote', (args, ctx) =>
      executeDeleteNote(args, ctx, getUserDb),
    ),
  });
}

/** Registers time tracking tools */
function registerTimeTrackingTools(server: ToolRegistry, getUserDb: GetUserDbFn): void {
  server.addTool({
    name: 'startTimeTracking',
    description: startTimeTrackingDescription,
    parameters: startTimeTrackingParameters,
    execute: wrapToolExecution('startTimeTracking', (args, ctx) =>
      executeStartTimeTracking(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'stopTimeTracking',
    description: stopTimeTrackingDescription,
    parameters: stopTimeTrackingParameters,
    execute: wrapToolExecution('stopTimeTracking', (args, ctx) =>
      executeStopTimeTracking(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'getActiveTimeTracking',
    description: getActiveTimeTrackingDescription,
    parameters: getActiveTimeTrackingParameters,
    execute: wrapToolExecution('getActiveTimeTracking', (_args, ctx) =>
      executeGetActiveTimeTracking({}, ctx, getUserDb),
    ),
  });
}

/** Registers attachment management tools */
function registerAttachmentTools(server: ToolRegistry, getAttachmentsDb: GetAttachmentsDbFn): void {
  server.addTool({
    name: 'uploadAttachment',
    description: uploadAttachmentDescription,
    parameters: uploadAttachmentParameters,
    execute: wrapToolExecution('uploadAttachment', (args, ctx) =>
      executeUploadAttachment(args, ctx, getAttachmentsDb),
    ),
  });

  server.addTool({
    name: 'getAttachment',
    description: getAttachmentDescription,
    parameters: getAttachmentParameters,
    execute: wrapToolExecution('getAttachment', (args, ctx) =>
      executeGetAttachment(args, ctx, getAttachmentsDb),
    ),
  });

  server.addTool({
    name: 'deleteAttachment',
    description: deleteAttachmentDescription,
    parameters: deleteAttachmentParameters,
    execute: wrapToolExecution('deleteAttachment', (args, ctx) =>
      executeDeleteAttachment(args, ctx, getAttachmentsDb),
    ),
  });

  server.addTool({
    name: 'listAttachments',
    description: listAttachmentsDescription,
    parameters: listAttachmentsParameters,
    execute: wrapToolExecution('listAttachments', (args, ctx) =>
      executeListAttachments(args, ctx, getAttachmentsDb),
    ),
  });
}

/** Registers search tools (requires Elasticsearch) */
function registerSearchTools(
  server: ToolRegistry,
  getEsClient: GetEsClientFn,
  getUserDb: GetUserDbFn,
): void {
  server.addTool({
    name: 'searchTodos',
    description: searchTodosDescription,
    parameters: searchTodosParameters,
    execute: wrapToolExecution('searchTodos', (args, ctx) =>
      executeSearchTodos(args, ctx, getEsClient, getUserDb),
    ),
  });
}

/** Registers utility and info tools */
function registerUtilityTools(server: ToolRegistry, getUserDb: GetUserDbFn): void {
  server.addTool({
    name: 'getUserInfo',
    description: getUserInfoDescription,
    parameters: getUserInfoParameters,
    execute: wrapToolExecution('getUserInfo', (_, ctx) => executeGetUserInfo({}, ctx)),
  });

  server.addTool({
    name: 'getServerInfo',
    description: getServerInfoDescription,
    parameters: getServerInfoParameters,
    execute: wrapToolExecution('getServerInfo', (args, ctx) =>
      executeGetServerInfo(args, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'getBriefingData',
    description: getBriefingDataDescription,
    parameters: getBriefingDataParameters,
    execute: wrapToolExecution('getBriefingData', (_args, ctx) =>
      executeGetBriefingData({}, ctx, getUserDb),
    ),
  });

  server.addTool({
    name: 'getRecapData',
    description: getRecapDataDescription,
    parameters: getRecapDataParameters,
    execute: wrapToolExecution('getRecapData', (_args, ctx) =>
      executeGetRecapData({}, ctx, getUserDb),
    ),
  });
}

/** Options for registering MCP tools */
export interface RegisterToolsOptions {
  server: ToolRegistry;
  getUserDb: GetUserDbFn;
  getAttachmentsDb: GetAttachmentsDbFn;
  couch: nano.ServerScope;
  getEsClient?: GetEsClientFn;
}

/**
 * Registers all MCP tools on the server with tracing wrappers.
 */
export function registerTools(options: RegisterToolsOptions): void {
  const { couch, getAttachmentsDb, getEsClient, getUserDb, server } = options;

  registerUrlTools(server, getUserDb);
  registerTodoTools(server, getUserDb, couch);
  registerNoteTools(server, getUserDb);
  registerAttachmentTools(server, getAttachmentsDb);
  registerTimeTrackingTools(server, getUserDb);
  registerUtilityTools(server, getUserDb);

  // Register search tools only if ES client getter is provided
  if (getEsClient) {
    registerSearchTools(server, getEsClient, getUserDb);
  }
}
