"use strict";
const { I, assert } = require("./baseline/env.cjs");
const { mapBody, tupleRefs, must } = require("./baseline/codec.cjs");
// Shards are content-independent path keys. A slot identifies a record only
// with its shard and the snapshot binding. Cross-shard references are tagged.
function address(s, i) {
  return s + ":" + i;
}
function resolve(s, ref) {
  if (Number.isSafeInteger(ref) && ref >= 0) return address(s, ref);
  if (
    !ref ||
    !Number.isSafeInteger(ref.i) ||
    ref.i < 0 ||
    typeof ref.s !== "string" ||
    !/^[a-f0-9]{64}$/.test(ref.s)
  )
    throw Error("bad reference");
  return address(ref.s, ref.i);
}
function relative(s, target) {
  return target.s === s ? target.i : { s: target.s, i: target.i };
}
function encodeFor(s, positions, origin, tokens) {
  const local = (id) => relative(s, must(positions, id));
  const slots = (id) => ["r", local(id)];
  function token(raw) {
    const parts = must(tokens, raw);
    assert.equal(I.sha256(I.tuple(parts)), raw);
    const [a, b, c, d, e] = parts;
    return ["h", [slots(a), b, c, slots(d), e === null ? null : token(e)]];
  }

  function record(r) {
    const id = r.id,
      p = r.identity.policy,
      t = JSON.parse(r.identity.key);
    assert.equal(I.tuple(t), r.identity.key);
    assert.equal(I.recordId(origin, r.identity), id);
    if (
      !t.every(
        (v) => v === null || typeof v === "string" || typeof v === "number",
      )
    )
      throw Error("unexpected tuple");
    if (p === "revision" || p === "source-span") {
      assert.equal(t[0], origin.repository);
      assert.equal(t[1], origin.revision);
      t[1] = ["v"];
    }
    for (const j of tupleRefs(r, t)) t[j] = slots(t[j]);
    if (
      p === "synthetic-control" &&
      r.kind === "ControlFlowTransition" &&
      t.length === 5
    )
      t[4] = token(t[4]);
    if (
      p === "synthetic-control" &&
      r.kind === "ControlPoint" &&
      t.length === 3
    ) {
      if (positions.has(t[2])) t[2] = slots(t[2]);
      else if (tokens.has(t[2])) t[2] = token(t[2]);
      else throw Error("unsupported discriminator");
    }

    const value = { ...r, id: null, identity: { ...r.identity, key: t } };
    if (r.kind === "SourceRevision") {
      assert.equal(r.revisionIdentifier, origin.revision);
      value.revisionIdentifier = null;
    }
    return mapBody(value, local, token);
  }
  return { local, record };
}
function decoder(origin, lookup, options = {}) {
  const memo = new Map(),
    active = new Set();
  function decodeFor(key) {
    const s = key.slice(0, 64);
    const ref = (v) => publicId(resolve(s, v));
    function atom(op) {
      if (!Array.isArray(op)) return op;
      if (op[0] === "v") return origin.revision;
      if (op[0] === "r") return ref(op[1]);
      if (op[0] === "h") return I.sha256(I.tuple(op[1].map(atom)));
      throw Error("unknown binding");
    }
    return { atom, ref };
  }
  function identity(key, value) {
    if (memo.has(key)) return memo.get(key);
    if (active.has(key)) throw Error("cyclic identity");
    active.add(key);
    const { policy, key: t } = value.identity;
    const identity = { policy, key: I.tuple(t.map(decodeFor(key).atom)) };
    const pair = { identity, id: I.recordId(origin, identity) };
    if (options.maxMemo && memo.size >= options.maxMemo) memo.clear();
    options.onIdentity?.(key, pair.id);
    memo.set(key, pair);
    active.delete(key);
    return pair;
  }
  function publicId(key) {
    return (memo.get(key) ?? identity(key, lookup(key))).id;
  }
  function record(key, value = lookup(key)) {
    options.onRecord?.(key);
    const bound = identity(key, value),
      { ref, atom } = decodeFor(key),
      out = mapBody(value, ref, atom);
    out.id = bound.id;
    out.identity = bound.identity;
    if (out.kind === "SourceRevision") out.revisionIdentifier = origin.revision;
    return out;
  }
  return {
    record,
    publicId,
    clear: () => memo.clear(),
    fromPage: (key, value) => identity(key, value).id,
  };
}
module.exports = { address, resolve, relative, encodeFor, decoder };
