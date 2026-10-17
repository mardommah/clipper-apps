// Set by `make compile` (scripts/compile.sh) in BOTH the page (Vite define) and the server binary
// (bun --define). Routes are baked into the binary while the page is read from disk, so a binary
// that failed to build or was not restarted serves a new page with old routes; comparing the two
// IDs shows that instead of "feature X does not work".
declare const __BUILD_ID__: string;
export const BUILD_ID = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
