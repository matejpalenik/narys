import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { SourceExcerpt } from "./presentation";

export const ziplineSnapshot = {
  repository: "diced/zipline",
  revision: "7f2b2d0c355810a5159ee53c6fd4facbf6043988",
  url: "https://github.com/diced/zipline/tree/7f2b2d0c355810a5159ee53c6fd4facbf6043988",
};

function pin(path: string, start: number, end: number, label: string, code: string): SourceExcerpt {
  const range = start === end ? `L${start}` : `L${start}-L${end}`;
  return { path, range, label, code, href: `https://github.com/${ziplineSnapshot.repository}/blob/${ziplineSnapshot.revision}/${path}#${range}` };
}
export { pin as ziplinePin };

// Excerpts from Zipline v4.8.4, copyright dicedtomato. MIT license at the pinned source URL.
const browserCode = "src/lib/client/upload/files.tsx";
const routeCode = "src/server/routes/api/upload/index.ts";
const databaseCode = "src/lib/db/index.ts";
const objectCode = "src/lib/datasource/S3.ts";

const postFile = pin(browserCode, 189, 191, "Send the multipart request",
  "req.open('POST', '/api/upload');\napplyUploadHeaders(req, { options, ephemeral, folder });\nreq.send(body);");
const parseResult = pin(browserCode, 170, 178, "Resolve or reject the HTTP result",
  "req.addEventListener(\n  'load',\n  () => {\n    const { data: res, error } = handleUploadResponse<Response['/api/upload']>(req);\n\n    if (error || !res) return reject(new Error(error?.error ?? i18n.t('upload:errors.unknown')));\n\n    resolve(res);\n  },");
const presentResult = pin(browserCode, 65, 73, "Open the upload result dialog",
  "const allFiles = [...(uploadedNormal?.files ?? []), ...(uploadedPartial?.files ?? [])];\nif (allFiles.length > 0) {\n  showUploadModal(allFiles, {\n    clipboard: context.clipboard,\n    clearEphemeral: () => {\n      if (allFiles.length === files.length) context.clearEphemeral();\n    },\n    showCopyAll: true,\n  });");
const readFile = pin(routeCode, 113, 118, "Read multipart files to temporary storage",
  "let multipartFiles: SavedMultipartFile[] = [];\ntry {\n  const reqFiles = await req.saveRequestFiles({ tmpdir: config.core.tempDirectory });\n\n  multipartFiles = reqFiles.files;\n} catch (e) {");
const checkQuota = pin(routeCode, 126, 136, "Reject an empty upload or an exceeded quota",
  "if (!multipartFiles.length) throw new ApiError(1062);\n\nconst totalFileSize = multipartFiles.reduce((acc, x) => acc + x.file.bytesRead, 0);\n\n// use quota of user if anonymous\nlet quotaUser = req.user ? req.user : null;\nif (!quotaUser && folder?.userId) quotaUser = await getUser(folder.userId);\n\nconst quotaCheck = await checkQuota(quotaUser, totalFileSize, multipartFiles.length);\nif (quotaCheck !== true)\n  throw new ApiError(5002, typeof quotaCheck === 'string' ? quotaCheck : undefined);");
const startTransaction = pin(routeCode, 270, 274, "Open the metadata transaction and lock",
  "const fileUploads = await db.transaction(async (tx) => {\n  await lockFiles(tx);\n\n  if (quotaUser?.quota) {\n    await tx.select({ id: users.id }).from(users).where(eq(users.id, quotaUser.id)).for('update');");
const lockTable = pin("src/lib/db/models/file.ts", 32, 34, "Acquire a table lock",
  "export async function lockFiles(client: DbClient) {\n  await client.execute(sql`lock table ${files} in share row exclusive mode`);\n}");
const resolveName = pin(routeCode, 287, 296, "Resolve the storage name inside the transaction",
  "for (const [i, upload] of uploads.entries()) {\n  let fileName: string;\n  try {\n    fileName = await getFilename(\n      format,\n      upload.file.filename,\n      upload.extension,\n      options.overrides?.filename,\n      tx,\n    );");
const writeRow = pin(routeCode, 301, 310, "Insert and return the file record",
  "    const [file] = await tx\n      .insert(files)\n      .values({ ...upload.data, name: `${fileName}${upload.extension}` })\n      .returning(uploadFileColumns);\n    if (!file) throw new ApiError(9005);\n    created.push(file);\n  }\n\n  return created;\n});");
const databaseConnection = pin(databaseCode, 32, 39, "Choose PostgreSQL or embedded PGlite",
  "function createDatabase(): Database {\n  const connectionString = getDatabaseUrl();\n  const directory = getPgliteDir(connectionString);\n  logger.info('connecting to database');\n\n  return directory\n    ? drizzlePglite({ client: createPglite(directory), relations, logger: queryLogger() })\n    : drizzle({ connection: connectionString, relations, logger: queryLogger() });");
const storeObject = pin(routeCode, 316, 322, "Use the inserted file name to store the bytes",
  "const fileUpload = fileUploads[uploadIndex];\n\nconst storageData = compressed?.buffer ?? file.filepath;\nawait datasource.put(fileUpload.name, storageData, {\n  mimetype: fileUpload.type,\n});\nstoredFiles.add(fileUpload.id);");
const chooseS3 = pin("src/lib/datasource/index.ts", 19, 24, "Choose the configured storage adapter",
  "switch (config.datasource.type) {\n  case 'local':\n    datasource = global.__datasource__ = new LocalDatasource(config.datasource.local!.directory);\n    break;\n  case 's3':\n    datasource = global.__datasource__ = new S3Datasource({");
const putObject = pin(objectCode, 221, 230, "Write the configured S3 key and check the response",
  "const command = new PutObjectCommand({\n  Bucket: this.options.bucket,\n  Key: this.key(file),\n  Body: typeof data === 'string' ? createReadStream(data) : data,\n  ...(options.mimetype ? { ContentType: options.mimetype } : {}),\n});\nconst res = await this.client.send(command);\n\nif (!isOk(res.$metadata.httpStatusCode || 0))\n  throw new Error(`S3 put failed with status ${res.$metadata.httpStatusCode ?? 'unknown'}`);");
const removeFailedRows = pin(routeCode, 368, 379, "Attempt to remove rows for unconfirmed writes",
  "}).catch(async (error) => {\n  const failedIds = fileUploads.filter((file) => !storedFiles.has(file.id)).map((file) => file.id);\n\n  try {\n    await removeFiles(failedIds);\n  } catch (cleanupError) {\n    logger.error('failed to remove unsuccessful upload records', {\n      files: failedIds,\n      error: cleanupError,\n    });\n  }\n  throw error;");
const buildUrl = pin(routeCode, 332, 345, "Build the public URL and response payload",
  "const responseUrl = `${domain}${formatRootUrl(config.files.route, urlPath)}`;\n\nconst compressedResponse = compressed\n  ? { mimetype: compressed.mimetype, ext: compressed.ext, failed: compressed.failed }\n  : undefined;\n\nconst responseFile = {\n  id: fileUpload.id,\n  name: fileUpload.name,\n  type: fileUpload.type,\n  url: responseUrl,\n  removedGps: removedGps || undefined,\n  compressed: compressedResponse,\n};");
const sendResult = pin(routeCode, 401, 401, "Send the JSON response",
  "return res.send(response);");

const send: ExpandableState = {
  id: "send", row: 0, title: "Send the file", kind: "call",
  detail: "The browser sends the selected file as multipart form data to POST /api/upload.", sources: [postFile],
};
const validate: ExpandableState = {
  id: "validate", row: 1, title: "Check the upload", kind: "action",
  detail: "The API parses the multipart body into temporary files and rejects empty uploads or exceeded quotas. Per-file policy checks follow before the transaction.",
  sources: [readFile, checkQuota],
};
const reserve: ExpandableState = {
  id: "reserve", row: 2, title: "Reserve the file record", kind: "subflow",
  detail: "The API waits for the metadata transaction to finish before it starts writing file bytes. The transaction locks the files table, rechecks any configured quota and resolves the file name before inserting.",
  sources: [startTransaction, resolveName, writeRow, storeObject],
  region: { kind: "transaction", label: "Inside the metadata transaction" },
  body: {
    states: [
      { id: "lock", title: "Lock before reserving", kind: "database",
        detail: "The API locks the files table. For an uploader with a quota, it also locks the user row before rechecking usage.",
        sources: [startTransaction, lockTable] },
      { id: "name-object", title: "Resolve the storage name", kind: "action",
        detail: "The API resolves the name in the same transaction. That name becomes part of both the database row and the S3 object key.",
        sources: [resolveName, writeRow, storeObject, putObject] },
    ],
    transitions: [{ from: "lock", to: "name-object" }], exit: "name-object",
  },
};
const insert: ExpandableState = {
  id: "insert", row: 3, title: "Insert the file row", kind: "database",
  detail: "The configured PostgreSQL database stores file metadata, including the file name, size and MIME type. The insert returns the saved row to the API.",
  sources: [writeRow, databaseConnection],
};
const store: ExpandableState = {
  id: "store", row: 4, title: "Store the file bytes", kind: "call",
  detail: "The API passes the saved name and the file bytes to the configured S3 adapter. If storage fails, the API attempts to remove rows whose writes were unconfirmed and propagates the error.",
  sources: [storeObject, chooseS3, removeFailedRows],
};
const put: ExpandableState = {
  id: "put", row: 5, title: "Write the object", kind: "action",
  detail: "For the selected small-file path, the S3 adapter running in the API sends PutObject to the configured bucket with the file key, bytes and content type.",
  sources: [putObject],
};
const reply: ExpandableState = {
  id: "reply", row: 6, title: "Return the file URL", kind: "return",
  detail: "After storage succeeds, the API builds the public URL and returns it in the JSON response.", sources: [buildUrl, sendResult],
};
const result: ExpandableState = {
  id: "result", row: 7, title: "Show the upload result", kind: "action",
  detail: "The browser parses the JSON and opens the result dialog when the batch has an uploaded file.", sources: [parseResult, presentResult],
};

const groups: readonly ExpandableState[] = [
  {
    id: "browser", title: "Browser", kind: "subflow", kindLabel: "Upload dashboard",
    detail: "Sends the selected file and shows the returned link.", sources: [postFile, presentResult],
    region: { kind: "runtime", label: "Upload dashboard" },
    body: { states: [send, result], transitions: [{ from: send.id, to: result.id, label: "After HTTP response" }], exit: result.id },
  },
  {
    id: "api", title: "Zipline API", kind: "subflow", kindLabel: "Application server",
    detail: "Checks the upload, reserves its metadata, stores the bytes, and returns the file URL.",
    sources: [readFile, startTransaction, storeObject, sendResult],
    region: { kind: "runtime", label: "Application server" },
    body: { states: [validate, reserve, store, reply], transitions: [
      { from: validate.id, to: reserve.id }, { from: reserve.id, to: store.id, label: "Metadata committed" },
      { from: store.id, to: reply.id, label: "Object stored" },
    ], exit: reply.id },
  },
  {
    id: "postgres", title: "PostgreSQL", kind: "subflow", kindLabel: "File metadata", column: 2,
    detail: "Stores the file record in this configuration. Zipline also supports embedded PGlite.",
    sources: [databaseConnection, writeRow], region: { kind: "runtime", label: "File metadata" },
    body: { states: [insert], transitions: [], exit: insert.id },
  },
  {
    id: "s3", title: "S3 bucket", kind: "subflow", kindLabel: "Object storage", column: 2,
    detail: "Stores the uploaded bytes when Zipline is configured for S3. The application server owns and calls the adapter.",
    sources: [chooseS3, putObject], region: { kind: "runtime", label: "Object storage" },
    body: { states: [put], transitions: [], exit: put.id },
  },
];

export function ziplineRuntimeLanes(): ExpandableFlow {
  return { states: groups, transitions: [
    { from: send.id, to: validate.id, label: "POST /api/upload" },
    { from: validate.id, to: reserve.id },
    { from: reserve.id, to: insert.id, label: "Insert metadata" },
    { from: insert.id, to: store.id, label: "Metadata committed" },
    { from: store.id, to: put.id, label: "PutObject" },
    { from: put.id, to: reply.id, label: "Object stored" },
    { from: reply.id, to: result.id, label: "JSON response" },
  ], exit: result.id };
}

export function ziplineSystemMap(): ExpandableFlow {
  return { states: groups, transitions: [
    { from: "browser", to: "api", label: "POST /api/upload" },
    { from: "api", to: "browser", label: "JSON response" },
    { from: "api", to: "postgres", label: "File metadata" },
    { from: "api", to: "s3", label: "File bytes" },
  ], exit: "browser" };
}
