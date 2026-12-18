"use strict";
// Optional sampler input. Only the two processes under test are named.
// The shell sampler measures these processes without altering the Java command.
const fs = require("node:fs"),
  cp = require("node:child_process");
const { syncBuiltinESMExports } = require("node:module");
const { S, STUDY_TAG } = process.env;
if (STUDY_TAG) {
  const original = cp.spawn;
  const save = (child) => {
    const dest = S + "/monitor";
    fs.writeFileSync(
      dest + ".tmp",
      [STUDY_TAG, process.pid, child || 0].join(" ") + "\n",
    );
    fs.renameSync(dest + ".tmp", dest);
  };
  save();
  cp.spawn = function (cmd, args, ...rest) {
    const c = original.call(this, cmd, args, ...rest);
    if (
      args?.some(
        (v) => typeof v === "string" && v.endsWith("/ValidationGraph.java"),
      )
    ) {
      save(c.pid);
      c.once("exit", () => save());
    }
    return c;
  };
  syncBuiltinESMExports();
}
