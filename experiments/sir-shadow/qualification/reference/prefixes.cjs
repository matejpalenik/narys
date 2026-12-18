"use strict";
// At most 8 MiB for the optional bare-ID lookup after packing. Stream the
// ordinal prefixes. The cold compatibility reader can rebuild on demand.
const { assert } = require("./baseline/env.cjs");
const { tag, allocate, capacity, checksum, format } = require("./tap.cjs");
class Prefixes {
  lanes = [[], []];
  n = [0, 0];
  active = true;
  add(lane, id) {
    if (!this.active) return;
    const i = this.n[lane]++;
    if (8 * (capacity(this.n[0]) + capacity(this.n[1])) > 8388608) {
      this.active = false;
      this.lanes = null;
      return;
    }
    if (i % 4096 === 0) this.lanes[lane].push(new Uint32Array(4096));
    this.lanes[lane].at(-1)[i % 4096] = tag(id);
  }
  finish(origin) {
    if (!this.active) return null;
    const build = (k) => {
      const table = allocate(this.n[k]),
        len = table.data.length / 2;
      for (let i = 0; i < table.length; i++) {
        const prefix = this.lanes[k][Math.floor(i / 4096)][i % 4096];
        let p = prefix % len;
        while (table.data[2 * p + 1]) p = (p + 1) % len;
        table.data[2 * p] = prefix;
        table.data[2 * p + 1] = i + 1;
      }
      return table;
    };
    return { ...origin, format, records: build(0), relations: build(1) };
  }
}
module.exports = { Prefixes };
