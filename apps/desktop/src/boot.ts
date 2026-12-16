// Apply before Electron loads the desktop runtime and starts its server.
process.env.DO_NOT_TRACK = "1";
process.env.T3CODE_TELEMETRY_ENABLED = "false";
process.env.T3CODE_OTEL_SDK_DISABLED = "true";
process.env.T3CODE_HOME = require("node:path").join(require("node:os").homedir(), ".508-code");
require("./compileCache.cjs");
require("./main.cjs");
