import type { ExpandableFlow, ExpandableState } from "./expandable-flow";
import type { RepositoryIndex } from "./narys-repository/Components/RepositoryFileIndex";
import { ziplineRepositoryIndex, ziplineRepositoryMap } from "./zipline-repository-map";
import { ziplinePin } from "./zipline-runtime-fixture";

const uploadCode = "src/server/routes/api/upload/index.ts";
const expiryCode = "src/lib/tasks/run/deleteFiles.ts";

// Excerpts from Zipline v4.8.4, copyright dicedtomato, MIT license.
const transaction = ziplinePin(uploadCode, 301, 310, "Finish the metadata transaction",
  "    const [file] = await tx\n      .insert(files)\n      .values({ ...upload.data, name: `${fileName}${upload.extension}` })\n      .returning(uploadFileColumns);\n    if (!file) throw new ApiError(9005);\n    created.push(file);\n  }\n\n  return created;\n});");
const s3Write = ziplinePin(uploadCode, 314, 322, "Mark the object stored only after the write resolves",
  "response.files = await mapConcurrent(uploads, 4, async (upload, uploadIndex) => {\n  const { compressed, extension, file, removedGps } = upload;\n  const fileUpload = fileUploads[uploadIndex];\n\n  const storageData = compressed?.buffer ?? file.filepath;\n  await datasource.put(fileUpload.name, storageData, {\n    mimetype: fileUpload.type,\n  });\n  storedFiles.add(fileUpload.id);");
const cleanup = ziplinePin(uploadCode, 368, 379, "Attempt cleanup and rethrow the original error",
  "}).catch(async (error) => {\n  const failedIds = fileUploads.filter((file) => !storedFiles.has(file.id)).map((file) => file.id);\n\n  try {\n    await removeFiles(failedIds);\n  } catch (cleanupError) {\n    logger.error('failed to remove unsuccessful upload records', {\n      files: failedIds,\n      error: cleanupError,\n    });\n  }\n  throw error;");
const jsonReply = ziplinePin(uploadCode, 401, 401, "Send the JSON response",
  "return res.send(response);");
const expiredRows = ziplinePin(expiryCode, 12, 15, "Select expired records",
  "const expiredFiles = await db\n  .select({ id: files.id, name: files.name, size: files.size })\n  .from(files)\n  .where(and(isNotNull(files.deletesAt), lte(files.deletesAt, new Date())));");
const iterate = ziplinePin(expiryCode, 21, 25, "Walk the candidates and collect successful IDs",
  "const deletedFiles: typeof expiredFiles = [];\nfor (const file of expiredFiles) {\n  try {\n    if (!isThumbnail(file.name)) await datasource.delete(file.name);\n    deletedFiles.push(file);");
const deleteObject = ziplinePin(expiryCode, 22, 30, "Delete the object or log the failure",
  "for (const file of expiredFiles) {\n  try {\n    if (!isThumbnail(file.name)) await datasource.delete(file.name);\n    deletedFiles.push(file);\n  } catch {\n    this.logger.error('failed to delete file from datasource', {\n      file: file.name,\n    });\n  }");
const purgeRows = ziplinePin(expiryCode, 33, 39, "Remove only the collected IDs",
  "const count = await removeFiles(deletedFiles.map((f) => f.id));\n\nif (count)\n  this.logger.info(`deleted ${count} expired files`, {\n    size: bytes(deletedFiles.reduce((acc, f) => acc + f.size, 0)),\n    files: deletedFiles.map((f) => f.name),\n  });");
const deleteRows = ziplinePin("src/lib/db/models/file.ts", 74, 79, "Skip the database delete for an empty ID list",
  "export async function removeFiles(ids: string[], client: DbClient = db) {\n  if (!ids.length) return 0;\n\n  const rows = await client.delete(files).where(inArray(files.id, ids)).returning({ id: files.id });\n  return rows.length;\n}");

export interface ZiplineOutcome {
  readonly id: string;
  readonly question: string;
  readonly result: string;
  readonly steps: readonly string[];
}

export interface ZiplineAlgorithm {
  readonly id: string;
  readonly title: string;
  readonly owner: string;
  readonly entrypoint: string;
  readonly scope: string;
  readonly flow: ExpandableFlow;
  readonly outcomes: readonly ZiplineOutcome[];
}

const upload: ZiplineAlgorithm = {
  id: "upload-algorithm", title: "Persist an upload", owner: "upload-api", entrypoint: "POST /api/upload",
  scope: "One prepared file, with S3 configured and a JSON response requested.",
  flow: {
    states: [
      { id: "commit-metadata", title: "Commit the file row", kind: "database", row: 0,
        detail: "The API awaits the metadata transaction. It already has the database row before it attempts to write bytes.",
        sources: [transaction] },
      { id: "put-bytes", title: "Write the file bytes", kind: "call", row: 1,
        detail: "The storage adapter receives the row's name, the payload, and the MIME type.",
        sources: [s3Write] },
      { id: "write-result", title: "Storage write rejected?", kind: "decision", row: 2,
        detail: "A resolved put adds the ID to the in-memory set of stored files. If the put rejects, the upload falls into the catch handler.",
        sources: [s3Write, cleanup] },
      { id: "remove-failed-row", title: "Try to remove the failed row", kind: "database", row: 2, column: 1,
        detail: "The catch handler passes IDs whose writes did not complete to removeFiles. It logs a cleanup failure if that call throws.",
        sources: [cleanup, deleteRows] },
      { id: "send-url", title: "Return the upload result", kind: "return", row: 3,
        detail: "The API returns the JSON response on this path.",
        sources: [jsonReply] },
      { id: "rethrow-write", title: "Rethrow the original error", kind: "throw", row: 3, column: 1,
        detail: "The original upload error propagates whether or not metadata cleanup succeeds.",
        sources: [cleanup] },
    ],
    transitions: [
      { from: "commit-metadata", to: "put-bytes" },
      { from: "put-bytes", to: "write-result" },
      { from: "write-result", to: "remove-failed-row", route: "side", label: "Yes" },
      { from: "write-result", to: "send-url", label: "No" },
      { from: "remove-failed-row", to: "rethrow-write" },
    ],
    exit: "send-url",
  },
  outcomes: [
    { id: "failed-put", question: "What if the S3 write fails?",
      result: "Zipline tries to remove the committed record and rethrows the original error. If cleanup also fails, it logs that failure and the record may remain.",
      steps: ["commit-metadata", "put-bytes", "write-result", "remove-failed-row", "rethrow-write"] },
    { id: "saved-upload", question: "What if the S3 write succeeds?",
      result: "Zipline records the successful write in memory and returns the upload result.",
      steps: ["commit-metadata", "put-bytes", "write-result", "send-url"] },
  ],
};

const expiry: ZiplineAlgorithm = {
  id: "expiry-algorithm", title: "Expire stored files", owner: "maintenance", entrypoint: "deleteFiles() · interval job",
  scope: "One expiration run. Follow a candidate through the loop into the final metadata delete.",
  flow: {
    states: [
      { id: "find-expired", title: "Read expired file rows", kind: "database", row: 0,
        detail: "The query selects file rows whose expiration time has arrived.",
        sources: [expiredRows] },
      { id: "more-expired", title: "Another expired file?", kind: "decision", row: 1,
        detail: "The loop processes every row selected by the query. Work on each candidate finishes before the next one starts.",
        sources: [iterate, deleteObject] },
      { id: "purge-expired-rows", title: "Delete the collected rows", kind: "database", row: 1, column: 1,
        detail: "After the loop, Zipline removes just the collected IDs. An empty list issues no delete.",
        sources: [purgeRows, deleteRows] },
      { id: "delete-expired-object", title: "Delete the object if needed", kind: "call", row: 2,
        detail: "A non-thumbnail file is deleted through the storage adapter. The loop skips the storage call for thumbnail names.",
        sources: [deleteObject] },
      { id: "delete-result", title: "Storage delete threw?", kind: "decision", row: 3,
        detail: "The ID is only collected if the storage call resolved or was skipped.",
        sources: [deleteObject] },
      { id: "retain-expired-row", title: "Log failure and keep the row", kind: "action", row: 3, column: 1,
        detail: "The catch logs the error and leaves this ID out of the final delete.",
        sources: [deleteObject, purgeRows] },
      { id: "collect-expired-row", title: "Collect the row ID", kind: "action", row: 4,
        detail: "The file is added to the list of rows to remove once the loop finishes.",
        sources: [iterate, purgeRows] },
      { id: "next-expired", title: "Continue the scan", kind: "continue", row: 5,
        detail: "Both paths advance the same for-of loop.",
        sources: [deleteObject] },
    ],
    transitions: [
      { from: "find-expired", to: "more-expired" },
      { from: "more-expired", to: "purge-expired-rows", route: "side", label: "No" },
      { from: "more-expired", to: "delete-expired-object", label: "Yes" },
      { from: "delete-expired-object", to: "delete-result" },
      { from: "delete-result", to: "retain-expired-row", route: "side", label: "Yes" },
      { from: "delete-result", to: "collect-expired-row", label: "No" },
      { from: "retain-expired-row", to: "next-expired", route: "merge" },
      { from: "collect-expired-row", to: "next-expired" },
      { from: "next-expired", to: "more-expired", route: "loop", label: "Next file" },
    ],
    exit: "purge-expired-rows",
  },
  outcomes: [
    { id: "failed-delete", question: "What if deleting the object throws?",
      result: "The job logs the failure, keeps this record, and continues scanning. Rows collected for other files can still be removed.",
      steps: ["find-expired", "more-expired", "delete-expired-object", "delete-result", "retain-expired-row", "next-expired", "more-expired", "purge-expired-rows"] },
    { id: "removed-file", question: "What if deleting the object succeeds?",
      result: "The job collects the ID and removes its metadata when the scan completes.",
      steps: ["find-expired", "more-expired", "delete-expired-object", "delete-result", "collect-expired-row", "next-expired", "more-expired", "purge-expired-rows"] },
    { id: "empty-scan", question: "What if no files have expired?",
      result: "The loop is skipped. removeFiles receives an empty list and skips the database delete.",
      steps: ["find-expired", "more-expired", "purge-expired-rows"] },
  ],
};

export const ziplineAlgorithms = [upload, expiry] as const;

function evidencePaths(states: readonly ExpandableState[]): string[] {
  return [...new Set(states.flatMap(state => state.sources.map(source => source.path)))].sort();
}

export const ziplineAlgorithmIndex: RepositoryIndex = {
  ...ziplineRepositoryIndex,
  areas: {
    ...ziplineRepositoryIndex.areas,
    ...Object.fromEntries(ziplineAlgorithms.flatMap(algorithm => [
      [algorithm.id, { title: algorithm.title, paths: evidencePaths(algorithm.flow.states) }],
      ...algorithm.flow.states.map(state => [
        state.id, { title: state.title, paths: evidencePaths([state]) },
      ]),
    ])),
  },
};

function attachAlgorithms(states: readonly ExpandableState[]): readonly ExpandableState[] {
  return states.map(state => {
    const algorithms = ziplineAlgorithms.filter(algorithm => algorithm.owner === state.id);
    if (algorithms.length) {
      return { ...state, body: {
        states: algorithms.map(algorithm => ({
          id: algorithm.id, title: algorithm.title, kind: "subflow",
          kindLabel: algorithm.entrypoint,
          detail: algorithm.scope, sources: algorithm.flow.states[0].sources,
          body: algorithm.flow, region: { kind: "subflow", label: "Control flow" },
        })),
        transitions: [], exit: state.id, entryEdge: false,
      } };
    }
    if (!state.body) return state;
    return { ...state, body: { ...state.body, states: attachAlgorithms(state.body.states) } };
  });
}

const repository = ziplineRepositoryMap();
const withAlgorithms = { ...repository, states: attachAlgorithms(repository.states) };

export function ziplineRepositoryWithAlgorithms(): ExpandableFlow {
  return withAlgorithms;
}
