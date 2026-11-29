"use strict";
// One entry point for Node: require("open-filters")
module.exports = {
  ...require("./flash/flash.js"),
  ...require("./captions/parse.js"),
  ...require("./captions/words.js"),
  loadLists: require("./captions/check.js").loadLists,
  checkVideo: require("./flash/check.js").checkFile,
};
