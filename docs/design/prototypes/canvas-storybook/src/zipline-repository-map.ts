import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { RepositoryIndex } from "./narys-repository/Components/RepositoryFileIndex";
import type { SourceExcerpt } from "./presentation";
import repositoryPaths from "./zipline-repository-files.json";
import { ziplinePin, ziplineSnapshot } from "./zipline-runtime-fixture";

// Excerpts from Zipline v4.8.4, copyright dicedtomato. MIT license at the pinned source URL.
const browserRoutes = ziplinePin("src/client/routes.tsx", 52, 66, "Register the dashboard routes",
  "path: '/dashboard',\nComponent: Layout,\nloader: dashboardLoader,\nchildren: [\n  {\n    ErrorBoundary: DashboardErrorBoundary,\n    children: [\n      { index: true, lazy: () => import('./pages/dashboard/index') },\n      { path: 'metrics', lazy: () => import('./pages/dashboard/metrics') },\n      { path: 'settings', lazy: () => import('./pages/dashboard/settings') },\n      { path: 'files', lazy: () => import('./pages/dashboard/files') },\n      { path: 'folders/*', lazy: () => import('./pages/dashboard/folders') },\n      { path: 'urls', lazy: () => import('./pages/dashboard/urls') },\n      { path: 'upload/file', lazy: () => import('./pages/dashboard/upload/file') },\n      { path: 'upload/text', lazy: () => import('./pages/dashboard/upload/text') },");
const publicPages = ziplinePin("src/client/routes.tsx", 93, 104, "Register public folder pages",
  "{\n  path: 'folder/:id',\n  children: [\n    {\n      index: true,\n      lazy: () => import('./pages/folder/[id]'),\n    },\n    {\n      path: 'upload',\n      lazy: () => import('./pages/folder/[id]/upload'),\n    },\n  ],");
const browserUpload = ziplinePin("src/lib/client/upload/files.tsx", 189, 191, "Send the file from the browser",
  "req.open('POST', '/api/upload');\napplyUploadHeaders(req, { options, ephemeral, folder });\nreq.send(body);");
const uiProviders = ziplinePin("src/client/Root.tsx", 44, 53, "Provide the dashboard data fetcher",
  "return (\n  <SWRConfig\n    value={{\n      fetcher: async (url: RequestInfo | URL) => {\n        const res = await fetch(url);\n\n        if (!res.ok) {\n          const json = await res.json();\n\n          throw new Error(json.message);");
const language = ziplinePin("src/lib/i18n/index.ts", 38, 45, "Choose the language for browser and server rendering",
  "// the server always renders english, the browser picks: stored choice > browser languages > english\nexport function detectLanguage(): Language {\n  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;\n\n  const stored = readStoredLanguage();\n  if (stored) return stored;\n\n  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];");
const serverEntry = ziplinePin("src/server/index.ts", 73, 83, "Wire the server and start background tasks",
  "await registerPlugins(server);\nregisterHandlers(server, MODE);\nawait registerRoutes(server, MODE);\n\nif (process.env.ZIPLINE_OUTPUT_OPENAPI === 'true') {\n  await generateOpenApiSpec(server);\n  return;\n}\n\nstartTasks(server);\nawait listenServer(server);");
const serverStartup = ziplinePin("src/server/index.ts", 41, 52, "Migrate metadata and initialize configured storage",
  "await runMigrations();\n\nlogger.info('reading settings...');\nawait reloadSettings();\n\nconst config = global.__config__;\ngetDatasource(config);\n\nif (config.datasource.type === 'local') {\n  await mkdir(config.datasource.local!.directory, { recursive: true });\n}\n");
const routeRegistry = ziplinePin("src/server/startup/routes.ts", 39, 51, "Dispatch public links and register route plugins",
  "      const urlCount = await db.$count(urls, or(eq(urls.code, id), eq(urls.vanity, id)));\n      if (urlCount > 0) return urlsRoute(req, res);\n      else return filesRoute(req, res);\n    },\n  );\n} else {\n  server.get(config.files.route === '/' ? '/:id' : `${config.files.route}/:id`, filesRoute);\n  server.get(config.urls.route === '/' ? '/:id' : `${config.urls.route}/:id`, urlsRoute);\n}\n\nconst routes = await loadRoutes();\nconst routePlugins = Object.values(routes);\nawait Promise.all(routePlugins.map((route) => server.register(route)));");
const login = ziplinePin("src/server/routes/api/auth/login.ts", 82, 87, "Complete sign-in after the configured second factor",
  "if (user.totpSecret && !code)\n  return res.send({\n    totp: true,\n  });\n\nawait saveSession(session, user, false);");
const uploadRoute = ziplinePin("src/server/routes/api/upload/index.ts", 60, 69, "Register the multipart upload API",
  "server.post<{\n  Headers: UploadHeaders;\n}>(\n  PATH,\n  {\n    preHandler: [userMiddleware, rateLimit],\n    schema: {\n      description:\n        'Upload one or more files for the authenticated user, applying quota, folder, and upload option restrictions.',\n      consumes: ['multipart/form-data'],");
const partialRoute = ziplinePin("src/server/routes/api/upload/partial.ts", 44, 50, "Register the chunked upload API",
  "export type ApiUploadPartialResponse = ApiUploadResponse & {\n  partialSuccess?: boolean;\n  partialToken?: string;\n};\n\nexport const PATH = '/api/upload/partial';\nexport default typedPlugin(");
const redirectLink = ziplinePin("src/server/routes/urls.dy.ts", 92, 96, "Redirect an accepted short link",
  "    return res.callNotFound();\n  }\n\n  return res.redirect(url.destination);\n}");
const manageFiles = ziplinePin("src/server/routes/api/user/files/index.ts", 31, 45, "Expose the file search endpoint",
  "export const PATH = '/api/user/files';\nexport default typedPlugin(\n  async (server) => {\n    server.get(\n      PATH,\n      {\n        schema: {\n          description:\n            'List, filter, and search files for the authenticated user (or another user if permitted).',\n          querystring: paginationQs.extend({\n            searchField: searchFieldSchema.optional().default('name'),\n            searchQuery: z.string().optional(),\n            id: z.string().optional(),\n            folder: z.string().optional(),\n          }),");
const dbConnection = ziplinePin("src/lib/db/index.ts", 32, 39, "Choose PostgreSQL or embedded PGlite",
  "function createDatabase(): Database {\n  const connectionString = getDatabaseUrl();\n  const directory = getPgliteDir(connectionString);\n  logger.info('connecting to database');\n\n  return directory\n    ? drizzlePglite({ client: createPglite(directory), relations, logger: queryLogger() })\n    : drizzle({ connection: connectionString, relations, logger: queryLogger() });");
const fileSchema = ziplinePin("src/lib/db/schema.ts", 249, 262, "Declare file metadata columns",
  "export const files = pgTable(\n  'File',\n  {\n    id: id(),\n    createdAt: createdAt(),\n    updatedAt: updatedAt(),\n    deletesAt: timestamp({ precision: 3, mode: 'date', withTimezone: true }),\n    name: text().notNull(),\n    originalName: text(),\n    size: bigint({ mode: 'number' }).notNull(),\n    type: text().notNull(),\n    views: integer().default(0).notNull(),\n    maxViews: integer(),\n    favorite: boolean().default(false).notNull(),");
const dbMigration = ziplinePin("src/lib/db/migration/index.ts", 80, 88, "Check and prepare the Drizzle migration history",
  "async function adoptPrismaDatabase(client: Client, baseline: MigrationMeta) {\n  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');\n  try {\n    await assertCompletePrismaMigrationHistory(client);\n    await prepareDrizzleMigrationTable(client);\n\n    const hasMigrationHistory = await hasDrizzleMigrationHistory(client);\n    if (hasMigrationHistory)\n      throw new Error('Drizzle migration history appeared while preparing the Prisma baseline');");
const storageFactory = ziplinePin("src/lib/datasource/index.ts", 19, 24, "Select the local or S3 adapter from configuration",
  "switch (config.datasource.type) {\n  case 'local':\n    datasource = global.__datasource__ = new LocalDatasource(config.datasource.local!.directory);\n    break;\n  case 's3':\n    datasource = global.__datasource__ = new S3Datasource({");
const localWrite = ziplinePin("src/lib/datasource/Local.ts", 45, 63, "Move, copy, or write bytes to the filesystem",
  "// handles path-based writes without duplicating bytes when the source can be consumed\nif (typeof data === 'string') {\n  if (!noDelete) {\n    try {\n      await rename(data, path);\n      return;\n    } catch (e) {\n      if (!isFsError(e, 'EXDEV')) throw e;\n    }\n  }\n\n  await copyFile(data, path);\n\n  if (!noDelete) await rm(data);\n\n  return;\n}\n\nreturn writeFile(path, data);");
const s3Write = ziplinePin("src/lib/datasource/S3.ts", 221, 230, "Send PutObject to the configured bucket",
  "const command = new PutObjectCommand({\n  Bucket: this.options.bucket,\n  Key: this.key(file),\n  Body: typeof data === 'string' ? createReadStream(data) : data,\n  ...(options.mimetype ? { ContentType: options.mimetype } : {}),\n});\nconst res = await this.client.send(command);\n\nif (!isOk(res.$metadata.httpStatusCode || 0))\n  throw new Error(`S3 put failed with status ${res.$metadata.httpStatusCode ?? 'unknown'}`);");
const jobRegistration = ziplinePin("src/server/startup/tasks.ts", 13, 29, "Register recurring jobs and optional work",
  "const tasks = new Tasks();\nserver.decorate('tasks', tasks);\n\ntasks.interval('deletefiles', ms(config.tasks.deleteInterval as StringValue), deleteFiles());\ntasks.interval('maxviews', ms(config.tasks.maxViewsInterval as StringValue), maxViews());\ntasks.interval('clearinvites', ms(config.tasks.clearInvitesInterval as StringValue), clearInvites());\ntasks.interval(\n  'cleanthumbnails',\n  ms(config.tasks.cleanThumbnailsInterval as StringValue),\n  cleanThumbnails(),\n);\n\nif (config.features.metrics.enabled)\n  tasks.interval('metrics', ms(config.tasks.metricsInterval as StringValue), metrics());\n\nif (config.features.thumbnails.enabled) {\n  tasks.interval('thumbnails', ms(config.tasks.thumbnailsInterval as StringValue), thumbnailTask());");
const scheduler = ziplinePin("src/lib/tasks/index.ts", 49, 58, "Start recurring tasks and worker threads",
  "if ('interval' in task) {\n  this.logger.debug('running first run', {\n    id: task.id,\n  });\n  void this.runInterval(task as IntervalTask);\n\n  this.startInterval(task as IntervalTask);\n} else if ('path' in task) {\n  this.startWorker(task as WorkerTask);\n}");
const thumbnail = ziplinePin("src/offload/thumbnails.ts", 119, 127, "Create and write the thumbnail",
  "await pipeline(stream, createWriteStream(tmpFile));\n\nconst thumbnail = await genThumbnail(tmpFile, thumbnailTmpFile);\nif (thumbnail.length === 0) continue;\n\nremoveThumbnail = true;\nawait datasource.put(thumbnailPath, thumbnail, {\n  mimetype: formatMimes[config.features.thumbnails.format],\n});");
const combine = ziplinePin("src/offload/partial.ts", 64, 72, "Write a chunk at its target offset",
  "const chunk = readChunks[i];\nconst chunkPath = join(directory, chunk.file);\n\nawait pipeline(\n  createReadStream(chunkPath),\n  createWriteStream(temporaryPath, { start: chunk.start, flags: i === 0 ? 'w' : 'r+' }),\n);\nawait rm(chunkPath);\nsend({ type: 'progress', chunksComplete: i + 1 });");
const expiration = ziplinePin("src/lib/tasks/run/deleteFiles.ts", 21, 33, "Remove expired bytes before removing their rows",
  "const deletedFiles: typeof expiredFiles = [];\nfor (const file of expiredFiles) {\n  try {\n    if (!isThumbnail(file.name)) await datasource.delete(file.name);\n    deletedFiles.push(file);\n  } catch {\n    this.logger.error('failed to delete file from datasource', {\n      file: file.name,\n    });\n  }\n}\n\nconst count = await removeFiles(deletedFiles.map((f) => f.id));");
const configuration = ziplinePin("src/lib/config/index.ts", 20, 23, "Read and validate settings",
  "async function prepareSettings(settings?: Awaited<ReturnType<typeof readDatabaseSettings>>) {\n  const { config: parsed, tampered } = await read(settings);\n  const validated = validateConfigObject(parsed);\n  const cachedValues: Partial<CachedConfig> = { tos: null };");
const webhooks = ziplinePin("src/lib/webhooks/index.ts", 8, 17, "Notify configured Discord and HTTP destinations",
  "export function onUpload(config: Config, args: Parameters<typeof discordOnUpload>[1]) {\n  void Promise.all([discordOnUpload(config, args), httpOnUpload(config, args)]).catch((error) =>\n    logger.error('upload webhook failed', { error: error instanceof Error ? error.message : error }),\n  );\n}\n\nexport function onShorten(config: Config, args: Parameters<typeof discordOnShorten>[1]) {\n  void Promise.all([discordOnShorten(config, args), httpOnShorten(config, args)]).catch((error) =>\n    logger.error('shorten webhook failed', { error: error instanceof Error ? error.message : error }),\n  );");
const helper = ziplinePin("src/lib/bytes.ts", 3, 8, "Convert stored byte counts and display values",
  "export function bytes(value: string): number;\nexport function bytes(value: number, options?: BytesOptions): string;\nexport function bytes(value: string | number, options?: BytesOptions): string | number {\n  if (typeof value === 'string') return bytesFn(value) ?? 0;\n  return bytesFn(Number(value), { ...options, unitSeparator: ' ' }) ?? '';\n}");
const tooling = ziplinePin("package.json", 7, 19, "Define the test, build, runtime, and maintenance commands",
  "\"scripts\": {\n  \"test\": \"node --import tsx --enable-source-maps --test --test-reporter ./src/lib/tests/test-reporter.ts \\\"tests/**/*.ts\\\"\",\n  \"build\": \"tsx scripts/build.ts\",\n  \"dev\": \"cross-env NODE_ENV=development DEBUG=zipline tsx --import ./src/dotenv.js --enable-source-maps ./src/server\",\n  \"dev:nd\": \"cross-env NODE_ENV=development tsx --import ./src/dotenv.js --enable-source-maps ./src/server\",\n  \"dev:inspector\": \"cross-env NODE_ENV=development DEBUG=zipline tsx --import ./src/dotenv.js --inspect=0.0.0.0:9229 --enable-source-maps ./src/server\",\n  \"start\": \"cross-env NODE_ENV=production node --trace-warnings --import ./src/dotenv.js ./build/server/index.js\",\n  \"start:inspector\": \"cross-env NODE_ENV=production node --import ./src/dotenv.js --inspect=0.0.0.0:9229 --enable-source-maps ./build/server/index.js\",\n  \"ctl\": \"cross-env NODE_ENV=production node --import ./src/dotenv.js --enable-source-maps ./build/ctl/index.js\",\n  \"validate\": \"tsx scripts/validate.ts\",\n  \"openapi\": \"tsx scripts/openapi.ts\",\n  \"db:prototype\": \"drizzle-kit push\",\n  \"db:migrate\": \"drizzle-kit generate\",");
const cli = ziplinePin("src/ctl/index.ts", 15, 30, "Expose configuration and user management commands",
  "cli\n  .command('read-config')\n  .option('-f, --format', 'whether or not to format the json')\n  .summary('output the configuration as json, exactly how Zipline sees it')\n  .action(readConfig);\n\ncli\n  .command('list-users')\n  .option('-f, --format', 'whether or not to format the json')\n  .option(\n    '-e, --extra [extra...]',\n    'extra properties to include in the output, \"list\" is used to list all possible keys',\n  )\n  .option('-i, --id [user_id]', 'list a specific user by their id')\n  .summary('list all users')\n  .action(listUsers);");
const container = ziplinePin("Dockerfile", 56, 61, "Install the container entrypoint and management command",
  "COPY docker/entrypoint.sh /zipline/entrypoint\nCOPY docker/ziplinectl.sh /zipline/ziplinectl\n\nRUN ln -s /zipline/ziplinectl /usr/local/bin/ziplinectl\n\nENTRYPOINT [\"/zipline/entrypoint\"]");
const tests = ziplinePin(".github/workflows/test.yml", 40, 44, "Run the project test suite in CI",
  "- name: Install\n  run: pnpm install\n\n- name: Test\n  run: pnpm test");
const readme = ziplinePin("README.md", 4, 6, "Project purpose and repository metadata",
  "The next generation ShareX / File upload server\n\n![Stars](https://img.shields.io/github/stars/diced/zipline?logo=github&style=for-the-badge)");

interface Area {
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly detail: string;
  readonly sources: readonly [SourceExcerpt, ...SourceExcerpt[]];
  readonly paths?: readonly string[];
  readonly column?: number;
  readonly children?: readonly Area[];
}

const areas: readonly Area[] = [
  {
    id: "browser", title: "Browser & pages", caption: "User interface", column: 0,
    detail: "The React app includes the signed-in dashboard, upload forms, and pages for shared files, folders and short links.",
    sources: [browserRoutes, publicPages, browserUpload],
    children: [
      {
        id: "dashboard", title: "Dashboard & sign-in", caption: "Browser routes",
        detail: "The browser routes expose sign-in and a dashboard for files, folders, short links, metrics and administration.",
        sources: [browserRoutes, uiProviders], paths: ["src/client/", "src/components/pages/", "src/components/Layout.tsx"],
      },
      {
        id: "public-pages", title: "Shared pages & previews", caption: "File, folder and link views",
        detail: "Shared folders have their own routes, including an upload page. File and short-link views have separate render entry points and page components.",
        sources: [publicPages, routeRegistry],
        paths: ["src/client/pages/folder/", "src/client/pages/view/", "src/client/ssr-view/", "src/client/ssr-view-url/",
          "src/components/pages/view/", "src/components/render/"],
      },
      {
        id: "upload-client", title: "Upload client", caption: "File and text forms",
        detail: "Upload forms and helpers send the selected files to the API and handle progress and results in the browser.",
        sources: [browserUpload, browserRoutes],
        paths: ["src/lib/client/upload/", "src/components/upload/", "src/components/pages/upload/", "src/client/pages/dashboard/upload/"],
      },
      {
        id: "ui-foundations", title: "Components, themes & locales", caption: "Shared UI",
        detail: "Reusable UI, client state, translations and themes support the dashboard and public views.",
        sources: [language, uiProviders], paths: ["src/components/", "src/lib/client/", "src/lib/i18n/", "src/lib/theme/", "public/"],
      },
    ],
  },
  {
    id: "tooling", title: "Tooling & delivery", caption: "Repository operations", column: 0,
    detail: "Zipline includes operator commands, build and container setup, CI tests and root documentation.",
    sources: [tooling, cli, container, tests],
    children: [
      {
        id: "cli", title: "Operator commands", caption: "ziplinectl",
        detail: "The operator CLI exposes configuration and user commands, directory import and database migration operations.",
        sources: [cli, tooling], paths: ["src/ctl/", "docker/ziplinectl.sh"],
      },
      {
        id: "build", title: "Build & deployment", caption: "Packaging, container and CI",
        detail: "Build scripts and package configuration prepare the runtime bundle. The container installs a startup script and the operator CLI.",
        sources: [tooling, container],
        paths: ["scripts/", "docker/", ".github/workflows/", "Dockerfile", ".dockerignore", "docker-compose.dev.yml",
          "docker-compose.yml", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.json", "tsup.config.ts",
          "vite.config.ts", "vite-env.d.ts", "postcss.config.mjs", "drizzle.config.ts", "flake.lock", "flake.nix", ".envrc",
          ".oxfmtrc.json", ".oxlintrc.json"],
      },
      {
        id: "verification", title: "Tests & fixtures", caption: "Automated checks",
        detail: "The repository test suite runs locally and in CI. Its tracked cases include uploads-related helpers, rendering, configuration and data access.",
        sources: [tests, tooling], paths: ["tests/", "src/lib/tests/", ".github/workflows/test.yml"],
      },
      {
        id: "repo-materials", title: "Repository files", caption: "Docs and project metadata",
        detail: "The root README, license, security policy and repository metadata are part of the same revision.",
        sources: [readme], paths: [""],
      },
    ],
  },
  {
    id: "server", title: "Zipline server", caption: "Fastify application", column: 1,
    detail: "The server registers the HTTP routes, serves public links and the dashboard entry point, and starts background work.",
    sources: [serverEntry, routeRegistry],
    children: [
      {
        id: "startup", title: "Startup & HTTP wiring", caption: "Server initialization",
        detail: "Startup applies database migrations, reads settings, chooses a storage adapter and registers the Fastify plugins and routes.",
        sources: [serverStartup, serverEntry], paths: ["src/server/", "src/lib/server-util/"],
      },
      {
        id: "auth", title: "Sign-in & sessions", caption: "Account access",
        detail: "The account layer includes sign-in and invitations, OAuth and passkey support, and session and access checks.",
        sources: [login],
        paths: ["src/server/routes/api/auth/", "src/server/routes/api/user/mfa/", "src/server/routes/api/user/sessions.ts",
          "src/server/routes/api/user/token.ts", "src/server/middleware/", "src/server/session.ts", "src/server/plugins/oauth.ts",
          "src/lib/oauth/", "src/lib/accessToken.ts", "src/lib/totp.ts"],
      },
      {
        id: "http", title: "Files, links & management", caption: "HTTP endpoints",
        detail: "The server registers the upload and management API plugins and routes public file and short-link requests.",
        sources: [routeRegistry, uploadRoute, manageFiles], paths: ["src/lib/api/"],
        children: [
          {
            id: "upload-api", title: "Receive uploads", caption: "Multipart and chunked",
            detail: "Regular multipart uploads and partial uploads use separate API endpoints.",
            sources: [uploadRoute, partialRoute], paths: ["src/server/routes/api/upload/", "src/lib/uploader/"],
          },
          {
            id: "public-http", title: "Serve files & redirects", caption: "Public routes",
            detail: "Public routes serve files and views and redirect short links to their destination.",
            sources: [routeRegistry, redirectLink],
            paths: ["src/server/routes/", "src/lib/ssr/"],
          },
          {
            id: "manage-api", title: "Manage files & settings", caption: "Dashboard and admin API",
            detail: "The API supports files, folders, tags, short links, settings and instance administration.",
            sources: [manageFiles, routeRegistry], paths: ["src/server/routes/api/"],
          },
        ],
      },
    ],
  },
  {
    id: "shared", title: "Shared code", caption: "Configuration and libraries", column: 1,
    detail: "Configuration and common helpers support several areas of the server and client. Integration code dispatches configured notifications.",
    sources: [configuration, webhooks, helper],
    children: [
      {
        id: "config", title: "Read & validate settings", caption: "Instance configuration",
        detail: "Zipline reads the configured settings, validates them, and makes the result available to the runtime.",
        sources: [configuration], paths: ["src/lib/config/", "src/dotenv.js"],
      },
      {
        id: "integrations", title: "Send notifications", caption: "Discord and HTTP",
        detail: "Upload and short-link hooks dispatch to configured Discord and HTTP handlers.",
        sources: [webhooks], paths: ["src/lib/webhooks/", "src/lib/discord/"],
      },
      {
        id: "helpers", title: "Common utilities", caption: "Shared implementation",
        detail: "The remaining library modules include helpers for formats, media, paths, URLs, metrics and other shared concerns.",
        sources: [helper], paths: ["src/lib/", "mimes.json", "code.json"],
      },
    ],
  },
  {
    id: "data", title: "Data & storage", caption: "Metadata and file bytes", column: 2,
    detail: "Drizzle accesses file and application metadata through PostgreSQL or embedded PGlite. A separate adapter writes bytes locally or to S3.",
    sources: [dbConnection, storageFactory],
    children: [
      {
        id: "database", title: "Metadata database", caption: "PostgreSQL or PGlite",
        detail: "One database interface selects PostgreSQL or embedded PGlite. Schema and model code define access to files, links, accounts and other records.",
        sources: [dbConnection, fileSchema], paths: ["src/lib/db/"],
        children: [
          {
            id: "database-models", title: "Schemas & models", caption: "Drizzle records",
            detail: "Schemas, relations, and query helpers define and access Zipline's persisted records.",
            sources: [fileSchema], paths: ["src/lib/db/schema.ts", "src/lib/db/relations.ts", "src/lib/db/enums.ts", "src/lib/db/models/"],
          },
          {
            id: "database-migrations", title: "Migrate & import", caption: "Metadata lifecycle",
            detail: "Migration code applies the tracked Drizzle changes and handles upgrades. Import code brings older data into the application.",
            sources: [dbMigration, serverStartup], paths: ["src/lib/db/migration/", "src/lib/import/", "drizzle/"],
          },
        ],
      },
      {
        id: "object-store", title: "File storage adapters", caption: "Local filesystem or S3",
        detail: "Configuration selects one file storage adapter. The API and workers use its common interface.",
        sources: [storageFactory], paths: ["src/lib/datasource/"],
        children: [
          {
            id: "local", title: "Local filesystem", caption: "Storage adapter",
            detail: "Local writes move or copy files from a staging path, or write bytes directly.",
            sources: [localWrite], paths: ["src/lib/datasource/Local.ts"],
          },
          {
            id: "s3", title: "S3 storage", caption: "Storage adapter",
            detail: "The S3 adapter sends object requests to the configured bucket. The excerpt shows the single-request write.",
            sources: [s3Write], paths: ["src/lib/datasource/S3.ts"],
          },
        ],
      },
    ],
  },
  {
    id: "background", title: "Background work", caption: "Scheduled jobs and workers", column: 2,
    detail: "The server starts recurring expiration, cleanup and metrics tasks. Worker threads process thumbnails and combine uploaded chunks.",
    sources: [jobRegistration, scheduler, thumbnail, combine],
    children: [
      {
        id: "scheduler", title: "Run scheduled jobs", caption: "Task runner",
        detail: "The task runner can execute interval jobs and start worker threads.",
        sources: [jobRegistration, scheduler], paths: ["src/server/startup/tasks.ts", "src/lib/tasks/index.ts", "src/lib/worker.ts", "src/offload/"],
      },
      {
        id: "thumbnail-worker", title: "Generate thumbnails", caption: "Background processing",
        detail: "The worker reads an existing object, generates its thumbnail and writes the result through the storage adapter.",
        sources: [thumbnail], paths: ["src/offload/thumbnails.ts", "src/lib/tasks/run/thumbnails.ts"],
      },
      {
        id: "chunk-worker", title: "Combine upload chunks", caption: "Background processing",
        detail: "A worker writes each incoming chunk at its target offset and checks the size of the combined file.",
        sources: [combine], paths: ["src/offload/partial.ts"],
      },
      {
        id: "maintenance", title: "Expire files & collect metrics", caption: "Recurring maintenance",
        detail: "Recurring jobs cover expired files, view limits, invites, stale thumbnails and metrics. File expiration removes metadata after the corresponding storage deletion succeeds.",
        sources: [jobRegistration, expiration], paths: ["src/lib/tasks/run/"],
      },
    ],
  },
];

type Scope = { title: string; paths: string[] };

function indexAreas(roots: readonly Area[], paths: readonly string[]) {
  const scopes: Record<string, Scope> = {};
  const rules: { match: string; owners: readonly Scope[] }[] = [];

  function collect(area: Area, ancestors: readonly Scope[]) {
    const scope: Scope = { title: area.title, paths: [] };
    scopes[area.id] = scope;
    const owners = [...ancestors, scope];
    for (const match of area.paths ?? []) rules.push({ match, owners });
    for (const child of area.children ?? []) collect(child, owners);
  }

  for (const root of roots) collect(root, []);
  rules.sort((a, b) => b.match.length - a.match.length);

  // The most specific rule owns the file. Its ancestors include it for scoped browsing.
  for (const path of paths) {
    const rule = rules.find(({ match }) => path === match || (match.endsWith("/") && path.startsWith(match)) || match === "");
    if (!rule || (path.startsWith("src/") && rule.match === "")) throw new Error(`Zipline source area missing for ${path}`);
    for (const owner of rule.owners) owner.paths.push(path);
  }
  return scopes;
}

const scopes = indexAreas(areas, repositoryPaths);

export const ziplineRepositoryIndex: RepositoryIndex = {
  paths: repositoryPaths,
  sourceRoot: `https://github.com/${ziplineSnapshot.repository}/blob/${ziplineSnapshot.revision}/`,
  areas: scopes,
};

function component(area: Area): ExpandableState {
  const count = scopes[area.id].paths.length;
  return {
    id: area.id, title: area.title, kind: "subflow", column: area.column,
    kindLabel: `${area.caption} · ${count} ${count === 1 ? "file" : "files"}`,
    detail: area.detail, sources: area.sources,
    region: area.children ? { kind: "runtime", label: area.caption } : undefined,
    body: area.children ? {
      states: area.children.map(component), transitions: [], exit: area.id, entryEdge: false,
    } : undefined,
  };
}

const map: ExpandableFlow = {
  states: areas.map(component),
  transitions: [
    { from: "browser", to: "server", label: "HTTP requests" },
    { from: "server", to: "data", label: "Metadata & bytes" },
    { from: "server", to: "background", label: "Starts jobs" },
  ],
  exit: "server",
};

export function ziplineRepositoryMap(): ExpandableFlow {
  return map;
}
