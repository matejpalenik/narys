"use strict";
const { app, worker, I, M, R, assert } = require("./baseline/env.cjs");
const { StructureReadError, boundaryKinds } = app(
  "@narys/projection/structural-projection-read",
);
const { SourceBindingPolicy } = worker(
  "@narys/semantic-model/domain/source-binding-policy",
);
const { RecordKinds } = worker("@narys/semantic-model/vocabulary");
const { mapBody } = require("./baseline/codec.cjs");

const { Blocks, at } = require("./blocks.cjs");
const { open, split } = require("./reader.cjs");
const { resolve, address } = require("./addresses.cjs");
const { load } = require("./routes.cjs");
// Under this pinned vocabulary, association predicates cannot also produce
// intrinsic facts. A different mapping must prove this again before reading.
const ordinary = new Set(M.associations.map((a) => a.iri));
if (
  [
    M.rdfType,
    ...M.fields.map((x) => x.predicate),
    ...M.extensions.map((x) => x.predicate),
    ...Object.values(M.derived),
  ].some((x) => ordinary.has(x)) ||
  M.fields.some((x) => x.inverse && x.datatype !== null)
)
  throw Error("unsupported provenance mapping");
const limit = () => {
  throw new StructureReadError("reader-limit");
};
const absent = () => {
  throw new StructureReadError("unavailable");
};
const tag = (pos) => pos[0] + ":" + pos[1];

function connect(source, dir, pin, control, bounds = {}) {
  // One private reader per authorization scope. Nothing is cached across bindings.
  let view,
    db,
    active = control;
  const stats = {
    identities: 0,
    records: 0,
    memberSlots: 0,
    relations: 0,
    decodedBytes: 0,
    blocks: 0,
    routes: 0,
    hintHits: 0,
    missingLocator: 0,
    work: 0,
  };
  const ids = new Map(),
    seen = new Map(),
    relations = new Map(),
    assocById = new Map();
  function charge(k, n) {
    active.charge(k, n);
  }
  function step(n = 1) {
    stats.work += n;
    if (stats.work > (bounds.work ?? 350000)) limit();
    if ((stats.work & 63) === 0) charge("items", 0);
  }
  function fetch(type, n, data) {
    stats.blocks++;
    stats.decodedBytes += n;
    if (type === "members") stats.memberSlots += data.length;
    if (
      stats.blocks > (bounds.blocks ?? 8192) ||
      stats.decodedBytes > (bounds.decodedBytes ?? 128 * 1024 * 1024)
    )
      limit();
    charge("items", 0);
  }
  try {
    view = open(source, pin.index, {
      pointOnly: true,
      onFetch: fetch,
      onIdentity: (key, id) => {
        if (ids.size >= 50000) limit();
        const prior = ids.get(id);
        if (prior && prior !== key) absent();
        ids.set(id, key);
        stats.identities++;
      },
      onRecord: () => {
        stats.records++;
        if (stats.records > 24000) limit();
      },
    });
    if (
      view.grant.root !== pin.root ||
      view.origin.revision !== pin.revision ||
      view.root !== pin.content ||
      view.snapshotId !== pin.snapshotId
    )
      absent();
    db = new Blocks(dir);
    db.onFetch = fetch;
    const routes = load(db, pin, view, step);
    const reverse = bounds.compat?.bind(pin);
    const pos = split;
    const key = ([s, i]) => address(s, i);

    function setHint(hint) {
      if (!hint) return;
      if (
        hint.snapshotId !== pin.snapshotId ||
        hint.content !== pin.content ||
        hint.root !== pin.root
      )
        absent();
      pos(hint.key);
      if (view.decode.publicId(hint.key) !== hint.id) absent();

      stats.hintHits++;
    }
    const id = (p) => view.decode.publicId(key(p));
    function record(p) {
      step();
      const k = key(p);
      if (!seen.has(k)) seen.set(k, view.decode.record(k));
      return seen.get(k);
    }
    function binding(p) {
      step();
      const k = tag(p);
      if (relations.has(k)) return relations.get(k);
      const s = p[0];
      const [a, b] = at(view.db, "relations", view.file(s).relations, p[1]);
      const ref = (x) => view.decode.publicId(resolve(s, x));
      const link = mapBody(a, ref),
        support = mapBody(b, ref);
      link.id = I.associationId(link.kind, link.sourceId, link.targetId);
      support.associationId = link.id;
      for (const row of support.supports) row.runId = view.run.id;
      stats.relations++;
      if (stats.relations > 24000) limit();
      const v = { link, support };
      relations.set(k, v);
      assocById.set(link.id, p);
      return v;
    }
    function lookup(needle, assoc = false) {
      step();
      const hit = assoc ? assocById.get(needle) : ids.get(needle);
      if (hit) return assoc ? hit : pos(hit);
      if (
        typeof needle !== "string" ||
        !(
          assoc
            ? /^urn:narys:sir:association:[0-9a-f]{64}$/
            : /^urn:narys:sir:record:[0-9a-f]{64}$/
        ).test(needle)
      )
        return;
      if (!reverse) {
        stats.missingLocator++;
        absent();
      }
      stats.routes++;
      for (const p of reverse(assoc, needle)) {
        step();
        if ((assoc ? binding(p).link.id : id(p)) === needle) return p;
      }
    }
    function locator(needle) {
      const k = ids.get(needle);
      if (!k) return;
      return {
        snapshotId: pin.snapshotId,
        content: pin.content,
        root: pin.root,
        key: k,
        id: needle,
      };
    }
    function consume(row) {
      charge("rows", 1);
      charge("bytes", Buffer.byteLength(JSON.stringify(row)));
      return row;
    }
    function aux(p, k) {
      if (k === "incoming") {
        const unique = new Map();
        for (const target of routes.rows(p, "byCallable")) {
          const x = view.find(key(target));
          if (x.kind !== RecordKinds.TargetBinding) absent();
          const ref = resolve(target[0], x.referenceId);
          for (const call of routes.rows(target, "byBinding")) {
            const c = view.find(key(call));
            if (c.kind !== RecordKinds.CallSite) absent();
            if (resolve(call[0], c.targetReferenceId) === ref)
              unique.set(key(call), call);
          }
        }
        return [...unique.values()].sort(routes.compare);
      }
      const values = routes.rows(p, k === "refOrder" ? "references" : k);
      if (k.startsWith("out/") || k === "refOrder") {
        const value = k === "refOrder" ? id : (q) => binding(q).link.targetId;
        const entries = values.map((q) => [value(q), q]);
        entries.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
        return entries.map((x) => x[1]);
      }
      return values;
    }
    function* bucket(p, k) {
      if (k === "root" || k === "caller" || k === "guard") {
        for (const v of view.neighbours(key(p), k)) {
          step();
          yield pos(v);
        }
      } else if (k === "children" || k === "incident") {
        const entries = [];
        for (const choice of k === "children"
          ? ["parent", "region"]
          : ["source", "target"]) {
          for (const v of view.neighbours(key(p), choice)) {
            step();
            entries.push(pos(v));
          }
        }
        entries.sort(routes.compare);
        let last;
        for (const q of entries) {
          if (k !== "incident" || last !== key(q)) yield q;
          last = key(q);
        }
      } else yield* aux(p, k);
    }
    function collect(subjects, fn) {
      if (!subjects.length) return [];
      charge("statements", 1);
      const rows = [];
      for (const publicId of new Set(subjects)) {
        const p = lookup(publicId);
        if (!p) continue;
        for (const row of fn(p)) rows.push(consume(row));
      }
      return rows;
    }
    const read = (k, subjects) =>
      collect(subjects, function* (p) {
        for (const q of bucket(p, k)) yield record(q);
      });
    function readAll(list) {
      charge("statements", 1);
      return Array.from(list, (p) => consume(record(p)));
    }
    function window(xs, { limit, after }, byLink = false) {
      const get = (i) => {
        const p = xs[i];
        return byLink ? binding(p).link.targetId : id(p);
      };
      let lo = 0,
        hi = xs.length;
      if (after !== undefined)
        while (lo < hi) {
          charge("items", 1);
          const j = Math.floor((lo + hi) / 2);
          if (get(j) <= after) lo = j + 1;
          else hi = j;
        }
      const result = [];
      for (let j = lo; j < Math.min(xs.length, lo + limit); j++) {
        step();
        result.push(get(j));
      }
      return result;
    }
    function* facts(p) {
      const r = record(p);
      const supports = [
        {
          runId: view.run.id,
          basis: "deterministic",
          evidenceIds: r.evidenceIds,
          ...(r.contextId === undefined ? {} : { contextId: r.contextId }),
        },
      ];
      const present = new Set();
      for (const statement of R.local(r)) {
        step();
        present.add(R.key(statement));
        yield {
          subjectId: r.id,
          predicateIri: statement.predicate,
          object: statement.object,
          supports,
        };
      }
      // Forward postings are stored in canonical bySubject order. They include
      // the extra inverse/placement statements as well as ordinary links.
      for (const [predicate, dst] of view.neighbours(key(p), "forward")) {
        step();
        if (ordinary.has(predicate)) continue;
        const object = { kind: "iri", value: view.decode.publicId(dst) };
        const term = R.key({ subject: r.id, predicate, object });
        if (present.has(term)) continue;
        present.add(term);
        yield { subjectId: r.id, predicateIri: predicate, object, supports };
      }
    }
    const revision = view.decode.publicId(resolve(null, view.m.primary));
    setHint(bounds.hint);
    const reader = {
      snapshot: {
        snapshotId: view.snapshotId,
        schemaVersion: view.m.schemaVersion,
        sourceRevisionId: revision,
      },
      contextless: !view.m.contexts,
      contexts(a) {
        if (!a.length) return [];
        charge("statements", 1);
        if (!view.m.contexts) return [];
        const { Tree, hex } = require("./baseline/store.cjs");
        const tree = new Tree(view.db, "context-index");
        return [...new Set(a)].flatMap((id) => {
          step();
          const pos = tree.find(view.m.byContext, hex(id));
          if (pos === undefined) return [];
          const v = at(view.db, "contexts", view.m.contexts, pos);
          if (v.id !== id) absent();
          return [
            consume(mapBody(v, (x) => view.decode.publicId(resolve(null, x)))),
          ];
        });
      },
      records: (a) =>
        collect(a, function* (p) {
          yield record(p);
        }),
      sourceModules: () =>
        readAll(routes.catalog(RecordKinds.SourceModule, false)),
      orderedRecords(page) {
        if (
          page.kinds.some(
            (k) => k !== RecordKinds.SourceModule && !boundaryKinds.includes(k),
          )
        )
          throw new StructureReadError("outside-pilot");
        charge("statements", 1);
        const found = [];
        for (const k of new Set(page.kinds)) {
          const values = window(routes.catalog(k, true), page);
          charge("items", values.length);
          found.push(...values);
        }
        return found.sort().slice(0, page.limit).map(consume);
      },
      orderedReferences(page) {
        charge("statements", 1);
        const p = lookup(page.moduleId);
        return p ? window(aux(p, "refOrder"), page).map(consume) : [];
      },
      orderedTargets(page) {
        charge("statements", 1);
        const p = lookup(page.sourceId),
          found = new Set();
        if (p)
          for (const kind of new Set(page.kinds))
            for (const v of window(aux(p, "out/" + kind), page, true)) {
              charge("items", 1);
              found.add(v);
            }
        return [...found].sort().slice(0, page.limit).map(consume);
      },
      associations(q) {
        if (!q.kinds.length || !q.endpointIds.length) return [];
        charge("statements", 1);
        const result = [];
        for (const endpoint of new Set(q.endpointIds)) {
          if (q.oppositeIds !== undefined) {
            // Intersect known endpoints. An absent pair is answerable from
            // that endpoint's complete postings, without reversing a hash.
            const p = lookup(endpoint);
            const joined = new Map();
            for (const other of new Set(q.oppositeIds))
              for (const kind of new Set(q.kinds)) {
                charge("items", 1);
                if (!p) continue;
                if (!joined.has(kind)) {
                  const links = new Map();
                  for (const q2 of routes.rows(p, q.direction + "/" + kind)) {
                    const link = binding(q2).link;
                    links.set(
                      q.direction === "out" ? link.targetId : link.sourceId,
                      link,
                    );
                  }
                  joined.set(kind, links);
                }
                const link = joined.get(kind).get(other);
                if (link) result.push(consume(link));
              }
          } else {
            const p = lookup(endpoint);
            if (p)
              for (const kind of new Set(q.kinds))
                for (const q2 of aux(p, q.direction + "/" + kind))
                  result.push(consume(binding(q2).link));
          }
        }
        return result;
      },
      roles: (a) => read("roles", a),
      callableRoots: (a) => read("root", a),
      callSites: (a) => read("caller", a),
      incomingCalls: (a) => read("incoming", [a]),
      moduleReferences: (a) => read("references", a),
      moduleResolutions: (a) => read("resolutions", a),
      componentUses: (a) => read("uses", a),
      authHandoffs: (a) => read("auth", a),
      sqlWriteRecords: (k, a) => read(k, a),
      workflowDefinitions: () =>
        readAll(routes.catalog(RecordKinds.WorkflowDefinition, false)),
      workflowEntries: (a) => read("workflow", a),
      outboundRequests: (a) => read("outbound", a),
      receiverAssessments: (a) => read("receiver", a),
      guardOwners: (a) => read("guard", a),
      executableChildren: (a) => read("children", a),
      transitions: (a) => [
        ...new Map(read("incident", a).map((x) => [x.id, x])).values(),
      ],
      coverage: (a) =>
        collect(a, function* (p) {
          const s = p[0];
          for (const [f, i] of aux(p, "coverage")) {
            if (f !== p[0]) absent();
            yield mapBody(
              at(view.db, "assessments", view.file(s).assessments, i),
              (v) => view.decode.publicId(resolve(s, v)),
            );
          }
        }),
      sourceBindingPolicy() {
        charge("statements", 1);
        return SourceBindingPolicy.fromVersions(
          view.run.producer === SourceBindingPolicy.producer
            ? [consume(view.run).producerVersion]
            : [],
        );
      },
      provenance({ subjectIds, associationIds }) {
        const assertions = collect(subjectIds, facts),
          associations = [];
        if (associationIds.length) charge("statements", 1);
        for (const id of new Set(associationIds)) {
          const p = lookup(id, true);
          if (!p) absent();
          associations.push(consume(binding(p).support));
        }
        const runs = [];
        for (const row of [...assertions, ...associations])
          for (const support of row.supports) {
            charge("items", 1 + support.evidenceIds.length);
            if (support.runId !== view.run.id) absent();
          }
        if (assertions.length || associations.length) {
          charge("statements", 1);
          runs.push(consume(view.run));
        }
        return { facts: assertions, associations, runs };
      },
    };
    return {
      reader,
      locator,
      origin: view.origin,
      stats: () => ({
        ...stats,
        sourceReads: view.db.reads,
        indexReads: db.reads,
        compressed: view.db.byteReads + db.byteReads,
      }),
      reset(c, hint, reuseCatalog = false) {
        // Reuse verified pages, handles and optionally bounded order. Resolve every ID and
        // charge the complete workload again at each new request boundary.
        active = c;
        view.decode.clear();
        ids.clear();
        // The source revision is an implicit anchor on every request.
        ids.set(revision, resolve(null, view.m.primary));
        seen.clear();
        relations.clear();
        assocById.clear();
        routes.clear(reuseCatalog);
        for (const k of Object.keys(stats)) stats[k] = 0;
        for (const src of [db, view.db]) {
          src.reads = 0;
          src.byteReads = 0;
        }
        setHint(hint);
      },
      close() {
        db.close();
        view.db.close();
      },
      retained(scope, spanId) {
        if (scope !== view.snapshotId) absent();
        const p = lookup(spanId);
        if (!p) absent();
        const span = record(p);
        if (span.kind !== "SourceSpan" || span.revisionId !== revision)
          absent();
        const data = view.file(p[0]).evidence;
        if (!data || at(view.db, "ranges", data.ranges, p[1]) === null) return;
        const bytes = view.excerpt(key(p));
        return {
          span,
          origin: view.origin,
          bytes,
          excerptSha256: I.sha256(bytes),
        };
      },
    };
  } catch (e) {
    if (db) db.close();
    view?.db.close();
    throw e;
  }
}
module.exports = { connect };
