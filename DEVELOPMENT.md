# Development Guide

This guide provides detailed technical information for developing Eddo, a GTD-inspired todo and time tracking application built as a monorepo.

## Architecture Overview

### Monorepo Structure

- **`packages/web-client`**: React/TypeScript frontend using TanStack Query against the web-api REST APIs
- **`packages/web-api`**: Hono API server for authentication and CouchDB proxy
- **`packages/mcp_server`**: MCP (Model Context Protocol) server for external integrations
- **`packages/core-shared`**: Shared types, utilities, and data models
- **`packages/core-server`**: Server-side database and configuration utilities
- **`packages/core-client`**: Browser configuration
- **`packages/assistant-server`**: [Shared Pi Durable runtime](packages/assistant-server/README.md) with host-injected channel adapters
- **`packages/telegram_bot`**: Telegram assistant using Pi Durable and configurable model providers
- **`packages/setup`**: Setup wizard and environment checks
- **`packages/chat-agent`**: Bundled Pi skills and extensions

### Key Architectural Patterns

- **Server-Centric**: Server-side CouchDB serves as storage; the client caches server responses in TanStack Query (no Redux/Zustand)
- **Live Updates**: Real-time invalidation via the `/api/changes` SSE stream
- **Versioned Data Model**: Automatic migration system between schema versions (alpha1 → alpha4), migrated server-side at startup
- **Calendar Week View**: UI organized around calendar weeks with date-range queries
- **GTD-Style Contexts**: Todos grouped by context (e.g., "work", "private") in Kanban-style layout

### Data Flow

1. Components call typed API helpers in `src/api/` (fetch against `/api/todos`, `/api/attachments`)
2. TanStack Query caches responses; the `/api/changes` SSE stream invalidates affected queries
3. No centralized client store - server data is the source of truth
4. Server design documents and Mango indexes provide efficient querying

## Documentation

Detailed documentation is available in the `docs/` directory:

- [Getting Started](docs/01_getting-started.md) - Prerequisites and setup instructions
- [Project Structure](docs/02_project-structure.md) - Overview of the codebase organization
- [Architecture](docs/03_architecture.md) - Details of the application architecture and design
- [Development Workflow](docs/04_development-workflow.md) - Guidelines for making changes, testing, and code style
- [Deployment](docs/05_deployment.md) - Building and deploying the application

## Quick Start

### Prerequisites

- Node.js ≥24.0.0
- pnpm ≥11.5.3 (repository pin: 12.14.0)
- Docker (required for CouchDB, Elasticsearch, and tests)

### Installation

```bash
git clone https://github.com/walterra/eddoapp.git
cd eddoapp
pnpm install

# Interactive setup wizard (recommended for first-time setup)
pnpm dev:setup

# Or manually:
# 1. Copy .env.example to .env
# 2. Start Docker services: docker compose up -d
```

### Troubleshooting

Run `pnpm dev:doctor` to diagnose environment issues. It checks:

- Node.js/pnpm versions
- Docker daemon status
- CouchDB/Elasticsearch containers
- Port availability
- Configuration files

### Development Commands

```bash
# Start the web client, API, and MCP server
pnpm dev

# Or start components individually
pnpm dev:web-client    # React frontend (port 5173, dev only)
pnpm dev:web-api       # API server (port 3000, main entry point)
pnpm dev:mcp-server    # MCP server (port 3001)
pnpm dev:telegram-bot  # Telegram bot
```

**Development Access:**

- **Main Application**: http://localhost:3000/ (API server proxies to web client)
- **Web Client Dev Server**: http://localhost:5173/ (Vite dev server, used internally)
- **MCP Server**: http://localhost:3001/mcp (authenticated, current-protocol MCP service)

See the [MCP service guide](packages/mcp_server/README.md) for protocol, limits, and rollout requirements.
See [skill distribution](packages/chat-agent/README.md#skill-dependencies-and-distribution) for local links and container packaging.

### Build Commands

```bash
pnpm build              # Build all packages
pnpm build:web-client   # Build client only
pnpm build:mcp-server   # Build MCP server only
pnpm build:core-shared  # Build shared core package only
pnpm build:telegram-bot # Build telegram bot only
```

### Testing Commands

**Note**: Integration and e2e tests automatically start/stop CouchDB containers using testcontainers. Docker must be running, but no manual CouchDB setup is needed.

```bash
pnpm test              # Run unit tests
pnpm test:unit         # Run unit tests explicitly
pnpm test:integration:mcp-server # MCP integration tests with disposable CouchDB
pnpm test:integration:durable    # Durable recovery and assistant web projection tests; no model API calls
pnpm test:e2e          # Run end-to-end tests (auto-starts CouchDB container)
pnpm test:all          # Run full test suite with linting
pnpm test:ci           # CI test suite
```

### UI E2E Tests (Playwright)

Browser tests in `e2e/` drive the real UI against dev-mode servers.
A CouchDB testcontainer starts automatically; Playwright starts the Vite
(5173) and web-api (3000) dev servers, reusing them when `pnpm dev` is already running.

```bash
pnpm test:e2e:ui:install   # One-time: downloads the Chromium browser
pnpm test:e2e:ui           # Run UI e2e tests
```

On Linux CI-style hosts, install browser system dependencies with
`pnpm exec playwright install --with-deps chromium`.

Run VCR boundary tests with `pnpm test:integration:agent-loop -- packages/telegram_bot/src/integration-tests/vcr`.
The runner provisions disposable CouchDB and MCP services; these tests make no live LLM requests.

### Quality Commands

```bash
pnpm lint              # ESLint check
pnpm lint:format       # Prettier format check
pnpm format            # Prettier formatting
pnpm tsc:check         # TypeScript type checking
pnpm knip              # Check unused dependencies
pnpm check:no-zod      # Reject direct Zod imports and dependencies
pnpm check:commit      # TypeScript, dependency policy, ESLint, and formatting checks
```

The web API uses ESM to load import-only dependencies such as pi-schema.
See [Web API runtime](docs/05_deployment.md#web-api-runtime) for compiled startup and loader requirements.

The unit suite and commit checks enforce the direct-dependency validation policy.
See [Boundary validation](packages/core-shared/src/validation/README.md) for pi-schema contracts and transitive dependency scope.

## Data Model

Current data model (Alpha3):

```typescript
interface TodoAlpha3 {
  _id: string; // ISO timestamp of creation
  active: Record<string, string | null>; // Time tracking entries
  completed: string | null;
  context: string; // GTD context
  description: string;
  due: string; // ISO date string
  link: string | null; // Added in alpha3
  repeat: number | null; // Days
  tags: string[];
  title: string;
  version: 'alpha3';
}
```

## Configuration

### AI Model Configuration

Set `LLM_MODEL` to a registered model ID, with a provider prefix when required.
Configure the selected provider's credentials and restart the Telegram bot after changes.
See [runtime configuration](spec/durable_telegram_operations.md#runtime-configuration) for token limits, reasoning controls, and recovery behavior.

### Telegram Bot Configuration

```bash
TELEGRAM_BOT_TOKEN=your-bot-token
ANTHROPIC_API_KEY=your-claude-api-key
```

### CouchDB Configuration (for Backup/Restore)

```bash
# Required
COUCHDB_HOST=localhost
COUCHDB_PORT=5984
COUCHDB_PROTOCOL=http

# Authentication (choose one method)
# Method 1: Username/Password
COUCHDB_USERNAME=your-username
COUCHDB_PASSWORD=your-password

# Method 2: Admin credentials
COUCHDB_ADMIN_USERNAME=admin
COUCHDB_ADMIN_PASSWORD=admin-password
```

## Telegram Bot

The Telegram bot provides AI-powered todo management through natural language:

```bash
# Start the bot
pnpm dev:telegram-bot
```

Features:

- Natural language todo creation and management
- Configurable model providers with native tool calls
- Authenticated MCP access to todo data
- Shared interactive/report conversations with durable recovery

See [Telegram operations](spec/durable_telegram_operations.md) for deployment, replay policies, report contracts, telemetry, and capacity limits.
See [shared assistant hosting](spec/shared_assistant_host.md) for internal transport, web-only startup, and single-owner restrictions.
See the [assistant web API](spec/shared_assistant_web_api.md) for authenticated history, submission, status, and SSE reconnects.
See [shared assistant operations](docs/shared-assistant-operations.md) for coordinated deployment, rollback restrictions, and browser acceptance.
See [agent integration tests](packages/telegram_bot/src/integration-tests/README.md) for recording and playback workflows.
Recording calls a model provider and incurs API charges; playback runs without provider credentials.

## MCP Server Testing

The MCP (Model Context Protocol) server provides programmatic access to the todo system.

### Testing the MCP Server

```bash
# Start the MCP server separately when pnpm dev is not running
pnpm dev:mcp-server

# Export EDDO_MCP_API_KEY before using the manual client
pnpm test:mcp-manual getServerInfo '{"section":"all"}'
pnpm test:mcp-manual getServerInfo '{"section":"tagstats"}'

# Isolated integration tests; do not use the running development server
pnpm test:integration:mcp-server
```

### MCP Server Features

- **Structured JSON responses**: All responses include execution metrics, error handling, and recovery suggestions
- **API key authentication**: Per-user database isolation using X-API-Key headers
- **Error handling**: Error recovery with actionable suggestions
- **Performance metrics**: Execution time tracking and performance insights
- **Auto-database creation**: Automatic database creation when needed

## Backup & Restore

### Interactive Backup & Restore

```bash
pnpm backup:interactive   # Create backups with interactive CLI
pnpm restore:interactive  # Restore databases with interactive CLI
```

### Command Line Backup & Restore

```bash
# Direct backup with arguments
pnpm backup --database eddo_user_example --backup-dir ./backups/manual

# Restore to an explicit target; --force deletes an existing target database
pnpm restore ./backups/manual/<database>-<timestamp>.json --database eddo_recovery_check --force

# Verify backup integrity
pnpm backup:verify
```

### Backup Features

- **Automatic database discovery**: Lists all available databases
- **Progress tracking**: Real-time progress indicators with file size and duration
- **Timestamped filenames**: Automatic backup file naming with ISO timestamps
- **Verification**: Built-in backup integrity checking
- **Parallel processing**: Configurable parallelism for faster backups
- **Error handling**: Error recovery and user-friendly messages
- **Force restore**: Option to recreate databases before restore for clean state

For backup scope, archive formats, and coordinated recovery, use the [disaster recovery guide](docs/07_disaster-recovery.md).

## Additional Tools

### CLI Interface

```bash
pnpm cli              # Interactive CLI
pnpm cli:test         # Test CLI functionality
```

### Mock Data

```bash
pnpm populate-mock-data         # Add sample data
pnpm populate-mock-data:dry-run # Preview without changes
```

### Single Test Execution

```bash
pnpm vitest:run src/path/to/file.test.ts  # Run specific test file
```

### Performance Benchmarks

Use the [benchmark guide](scripts/benchmarks/README.md) for isolated synthetic workloads, browser prerequisites, timing reports, and background writes.
Telemetry forwarding and opt-in benchmark traces are documented in [Synology telemetry setup](spec/synology_telemetry.md).

## CI/CD Features

- **Pre-commit hooks**: Automatic TypeScript checking, linting, and formatting via Husky
- **GitHub Actions**: Automated testing with testcontainers (auto-managed CouchDB)
- **Database isolation**: Per-user database isolation with API key authentication for MCP server
- **Test optimization**: Separate unit/integration/e2e test commands for faster feedback

## Contributing

When contributing to this repository, please ensure you follow the coding standards and development workflow documented in [Development Workflow](docs/04_development-workflow.md).
