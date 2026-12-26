# Application Architecture

## Application Flow
The application is structured as a React single-page application backed by server REST APIs:

- React entry point (`index.tsx`) → Main component (`eddo.tsx`) → Component hierarchy
- TanStack Query hooks fetch data from the web-api (`/api/todos`, `/api/attachments`)
- Components use hooks for state management and server interactions

## Data Architecture

- **Server Storage**: Todo data lives in server-side CouchDB, accessed via REST APIs
- **Versioned Schemas**: Implements schema versioning (alpha1→alpha4) with server-side migration paths
- **Type System**: Strong TypeScript typing throughout the codebase

## Component Architecture

- **Functional Components**: All React components are functional with hooks
- **Component Hierarchy**:
  - Presentation components (`todo_list_element`, `formatted_message`)
  - Container components (`todo_board` manages data and child components)
  - Forms and modals (`add_todo`, `todo_edit_modal`)

## State Management

- Local component state with `useState` for UI state
- Server data via TanStack Query
- Real-time updates via the `/api/changes` SSE stream

## Time Tracking Design

- Smart timestamp tracking using `active` records on todo items
- Utility functions calculate and format durations
- Clean separation between data storage and presentation logic

## Key Components

- **Main Application Flow**: Entry at `index.tsx` → `eddo.tsx` → Components
- **Data Layer**: Server REST APIs over CouchDB with versioned data schemas
- **UI Components**:
  - `todo_board.tsx`: Main display of todos organized by context and date
  - `add_todo.tsx`: Form for creating new todos
  - `todo_list_element.tsx`: Individual todo item with time tracking controls
  - `todo_edit_modal.tsx`: Modal for editing todo details
  - `page_wrapper.tsx`: Layout wrapper for the application

## Database

The web-api stores todo items in CouchDB and exposes them over REST:

- **Schema Versioning**: Todo schemas are versioned (alpha1, alpha2, alpha3) with migration paths
- **Data Model**: Todo items with properties like title, context, due date, completion status, and time tracking
- **Time Tracking**: Uses an `active` record that stores start/end timestamps for activity periods