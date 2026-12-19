/**
 * dogfood-kit: staff a local production build with LLM workers and judge them by the transactions.
 *
 * @typedef {import('./evidence.mjs').Finding} Finding
 * @typedef {import('./evidence.mjs').Tile} Tile
 * @typedef {import('./run.mjs').Run} Run
 * @typedef {import('./run.mjs').Phase} Phase
 * @typedef {import('./provider.mjs').Budget} Budget
 * @typedef {import('./provider.mjs').Model} Model
 * @typedef {import('./provider.mjs').Chat} Chat
 * @typedef {import('./provider.mjs').UsageRow} UsageRow
 * @typedef {import('./browser.mjs').Control} Control
 * @typedef {import('./browser.mjs').Actions} Actions
 * @typedef {import('./browser.mjs').Observation} Observation
 * @typedef {import('./browser.mjs').BrowserActionsOptions} BrowserActionsOptions
 * @typedef {import('./worker.mjs').Job} Job
 * @typedef {import('./worker.mjs').ShiftOptions} ShiftOptions
 * @typedef {import('./worker.mjs').ShiftReport} ShiftReport
 */
/**
 * @template A
 * @typedef {import('./world.mjs').World<A>} World
 */
export { board, serveBoard, BOARD_KIT, boardKitTags, cleanWorkers, cleanFindings } from './board.mjs';
export { liveHub, relayLive, looksSecret, maskTyped } from './live.mjs';
export { timeline, summaryBullets, cleanTimeline } from './timeline.mjs';
export { createReports, reportBugTool, similarity, REPORT_BUG_TOOL, REPORT_STATUSES } from './reports.mjs';
export {
  createCoverage,
  coverageReport,
  scoreCoverage,
  mergeCoverage,
  diffUniverse,
  normalizeUniverse,
  normalizeRoute,
  controlKey,
  coverageHint,
  crawlCoverage,
  applyCrawl,
  cleanCoverage,
  readWaves,
} from './coverage.mjs';
export { browserActions } from './browser.mjs';
export { matched, panel, survival } from './evaluation.mjs';
export { validateFinding, render, scorecard } from './evidence.mjs';
export { budget, conversation, history, Stop } from './provider.mjs';
export { createRun } from './run.mjs';
export { shift } from './worker.mjs';
export { withWorld } from './world.mjs';
export {
  EMPLOYEE_CALLS,
  createEmployeeHooks,
  SHIFT_TOOL,
  CLOSE_MINUTES,
  REPORT_RESERVE_CALLS,
} from './employee.mjs';
export { runPersona } from './persona.mjs';
export { verifyHandoffs, verifyWave, STATES, classify, matches, observed } from './verification.mjs';
export * as notebook from './notebook.mjs';
export * as context from './persona-context.mjs';
export * as routing from './persona-route.mjs';
export {
  BROWSER_READS,
  runConfined,
  makeOps,
  identityFor,
  allowedUrl,
  NAME_RE as workerNamePattern,
} from './worker-browser.mjs';
export { startStub, toolCall } from './gateway-stub.mjs';
export { stablePrefix, snapDiff } from './persona-context.mjs';
