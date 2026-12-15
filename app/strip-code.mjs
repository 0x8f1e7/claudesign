// The gate against code in a screen lives with the page's modules (renderer/src/strip-code.mjs), so the page's round check
// (renderer/src/round-check.mjs, #39) reads the same rule the server does. This name stays for the server and its checks.
export * from "./renderer/src/strip-code.mjs";
