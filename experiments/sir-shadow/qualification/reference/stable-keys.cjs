"use strict";
const width = 128;
// Cluster slot pages belonging to one file. The suffix keeps the complete
// source key and block number so a prefix collision cannot alias a page.
function pageKey(s, n) {
  return (
    s.slice(0, 4) +
    n.toString(16).padStart(12, "0").split("").reverse().join("") +
    s
  );
}
module.exports = { pageKey, width };
