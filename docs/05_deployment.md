# Build & Deployment

## Shared assistant deployment

The Assistant sidebar requires web-api, CouchDB, MCP, and exactly one assistant owner in addition to the browser bundle.
Follow [shared assistant operations](shared-assistant-operations.md) for configuration, stop-first deployment, recovery, and rollback restrictions.
Static client hosting alone does not provide authenticated assistant execution.

## Building for Production

The application uses Vite for building the production bundle:

1. **Create a production build**:

   ```bash
   pnpm build
   ```

   This command:
   - Compiles TypeScript to JavaScript
   - Bundles all dependencies
   - Optimizes assets
   - Generates production-ready files in the `dist` directory

2. **Preview the production build**:

   ```bash
   npx vite preview
   ```

   This command serves the production build locally for testing before deployment.

## Web API runtime

The web API uses ESM in development and compiled output.
Start the compiled API from the repository root:

```bash
pnpm --filter @eddo/web-api start
```

The start scripts preload `tsx` to resolve extensionless imports in the API and workspace packages.
Keep `tsx` in production dependencies; invoking `node dist/index.js` without the loader is unsupported.
The `start:otel` script loads telemetry instrumentation before the `tsx` loader.

## Deployment Process

The browser bundle supports static hosting. Authenticated integrations, including the shared assistant, still require their backend services:

1. **Static Hosting Options**:
   - GitHub Pages
   - Netlify
   - Vercel
   - AWS S3 + CloudFront
   - Any web server that can serve static files

2. **Deployment Steps**:
   - Build the application with `pnpm build`
   - Deploy the contents of the `dist` directory to your chosen hosting
   - Ensure all routes are directed to `index.html` for client-side routing

3. **Storage Considerations**:
   - The web client fetches data from the web-api REST APIs; it holds no local database
   - Deploy the web-api server with a reachable CouchDB instance
   - CouchDB credentials live in server environment variables only
