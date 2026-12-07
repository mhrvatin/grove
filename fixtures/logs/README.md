# Log viewer fixtures

Synthetic slot logs for the log viewer preview (`src/cli/preview-logs.ts`). Each `<name>-server.log` becomes one dashboard row, and `<name>-up.log` is its launch log. The lines copy the shapes of real Vite, SvelteKit and pino output: banners, failed requests, plain stack traces, and pino JSON with errors and cause chains.
