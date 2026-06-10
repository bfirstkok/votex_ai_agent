import { spawn } from 'child_process';
import * as path from 'path';

import type { AgentRuntime } from './agentRuntime.js';
import type { AgentStateStore } from './agentStateStore.js';
import type { LoadedAssets, LoadedCharacterSprites } from './assetLoader.js';
import { readConfig, writeConfig } from './configPersistence.js';
import { readLayoutFromFile, writeLayoutToFile } from './layoutPersistence.js';
import { claudeProvider, getProvider } from './providers/index.js';
import type { AgentState } from './types.js';

type WsSend = (message: Record<string, unknown>) => void;

/** Async hook toggle side effect (install/uninstall + script copy). Provided by cli.ts. */
export type SetHooksEnabledSideEffect = (enabled: boolean) => Promise<void> | void;

/** Cached assets loaded at server startup. Sent to each WebSocket client on webviewReady. */
export interface AssetCache {
  characters: LoadedCharacterSprites | null;
  floorTiles: string[][][] | null;
  wallTiles: string[][][][] | null;
  furniture: LoadedAssets | null;
  defaultLayout: Record<string, unknown> | null;
}

export interface ClientMessageContext {
  store: AgentStateStore;
  runtime?: AgentRuntime;
  cache: AssetCache | null;
  /** Install/uninstall hooks side effect. Needs server url+token known only to cli.ts. */
  onSetHooksEnabled?: SetHooksEnabledSideEffect;
}

// ── Setting key constants (mirror adapters/vscode/constants.ts) ──
const KEY_SOUND_ENABLED = 'pixel-agents.soundEnabled';
const KEY_LAST_SEEN_VERSION = 'pixel-agents.lastSeenVersion';
const KEY_ALWAYS_SHOW_LABELS = 'pixel-agents.alwaysShowLabels';
const KEY_WATCH_ALL_SESSIONS = 'pixel-agents.watchAllSessions';
const KEY_HOOKS_ENABLED = 'pixel-agents.hooksEnabled';
const KEY_HOOKS_INFO_SHOWN = 'pixel-agents.hooksInfoShown';

/**
 * Handle incoming ClientMessage from a WebSocket client.
 *
 * In standalone mode, the server is the authority for all state: assets,
 * layout, settings, agents. Assets are loaded once at startup and cached
 * in memory. Each connecting client receives the full state on webviewReady.
 */
export function handleClientMessage(
  msg: Record<string, unknown>,
  send: WsSend,
  ctx: ClientMessageContext,
): void {
  const { store, runtime } = ctx;
  const adapter = store.getAdapter();

  switch (msg.type) {
    case 'webviewReady':
      handleWebviewReady(send, ctx);
      break;

    case 'saveLayout':
      if (msg.layout) {
        writeLayoutToFile(msg.layout as Record<string, unknown>);
      }
      break;

    case 'saveAgentSeats':
      if (msg.seats) {
        adapter?.saveSeats(
          msg.seats as Record<string, { palette?: number; hueShift?: number; seatId?: string }>,
        );
      }
      break;

    case 'launchAgent':
      handleStandaloneLaunchAgent(msg, ctx);
      break;

    case 'closeAgent':
      if (typeof msg.id === 'number') {
        runtime?.removeAgent(msg.id);
      }
      break;

    case 'focusAgent':
      if (typeof msg.id === 'number') {
        handleStandaloneFocusAgent(msg.id, ctx);
      }
      break;

    case 'setSoundEnabled':
      adapter?.setSetting(KEY_SOUND_ENABLED, msg.enabled);
      break;

    case 'setLastSeenVersion':
      adapter?.setSetting(KEY_LAST_SEEN_VERSION, msg.version as string);
      break;

    case 'setAlwaysShowLabels':
      adapter?.setSetting(KEY_ALWAYS_SHOW_LABELS, msg.enabled);
      break;

    case 'setWatchAllSessions': {
      const enabled = msg.enabled as boolean;
      adapter?.setSetting(KEY_WATCH_ALL_SESSIONS, enabled);
      if (runtime) runtime.watchAllSessions.current = enabled;
      break;
    }

    case 'setHooksEnabled': {
      const enabled = msg.enabled as boolean;
      adapter?.setSetting(KEY_HOOKS_ENABLED, enabled);
      if (runtime) runtime.hooksEnabled.current = enabled;
      void ctx.onSetHooksEnabled?.(enabled);
      break;
    }

    case 'setHooksInfoShown':
      adapter?.setSetting(KEY_HOOKS_INFO_SHOWN, true);
      break;

    case 'addExternalAssetDirectory': {
      const newPath = msg.path as string | undefined;
      if (!newPath) break;
      const cfg = readConfig();
      if (!cfg.externalAssetDirectories.includes(newPath)) {
        cfg.externalAssetDirectories.push(newPath);
        writeConfig(cfg);
      }
      send({ type: 'externalAssetDirectoriesUpdated', dirs: cfg.externalAssetDirectories });
      break;
    }

    case 'removeExternalAssetDirectory': {
      const removePath = msg.path as string | undefined;
      if (!removePath) break;
      const cfg = readConfig();
      cfg.externalAssetDirectories = cfg.externalAssetDirectories.filter((d) => d !== removePath);
      writeConfig(cfg);
      send({ type: 'externalAssetDirectoriesUpdated', dirs: cfg.externalAssetDirectories });
      break;
    }

    default:
      // focusAgent, exportLayout, importLayout
      // require IDE-specific handling (not yet implemented for standalone)
      break;
  }
}

function handleStandaloneLaunchAgent(
  msg: Record<string, unknown>,
  ctx: ClientMessageContext,
): void {
  const { store, runtime } = ctx;
  const provider = getProvider(typeof msg.providerId === 'string' ? msg.providerId : undefined);
  const modelId = typeof msg.modelId === 'string' ? msg.modelId : undefined;
  const preferredPalette = typeof msg.characterPalette === 'number' ? msg.characterPalette : undefined;
  const cwd =
    typeof msg.folderPath === 'string' && msg.folderPath.length > 0 ? msg.folderPath : process.cwd();
  const sessionId = cryptoRandomId();
  const launch = provider.buildLaunchCommand?.(sessionId, cwd, {
    bypassPermissions: msg.bypassPermissions === true,
    modelId,
  });
  if (!launch) {
    store.broadcast({
      type: 'agentToolStart',
      id: 0,
      toolId: 'standalone-launch-error',
      status: `${provider.displayName} cannot be launched in standalone mode`,
      toolName: provider.displayName,
    });
    return;
  }

  const sessionDirs = provider.getSessionDirs?.(cwd);
  const projectDir = sessionDirs?.[0] ?? cwd;
  const transcriptFile =
    sessionDirs && provider.sessionFilePattern ? path.join(projectDir, `${sessionId}.jsonl`) : '';

  const id = store.nextAgentId.current++;
  const terminalTitle = `Pixel Agents - ${provider.displayName} #${id}`;
  const agent: AgentState = {
    id,
    sessionId,
    terminalRef: undefined,
    isExternal: false,
    projectDir,
    jsonlFile: transcriptFile,
    fileOffset: 0,
    lineBuffer: '',
    activeToolIds: new Set(),
    activeToolStatuses: new Map(),
    activeToolNames: new Map(),
    activeSubagentToolIds: new Map(),
    activeSubagentToolNames: new Map(),
    backgroundAgentToolIds: new Set(),
    isWaiting: false,
    permissionSent: false,
    hadToolsInTurn: false,
    lastDataAt: 0,
    linesProcessed: 0,
    seenUnknownRecordTypes: new Set(),
    hookDelivered: false,
    hooksOnly: !transcriptFile || undefined,
    providerId: provider.id,
    modelId,
    preferredPalette,
    terminalTitle,
    inputTokens: 0,
    outputTokens: 0,
  };

  store.set(id, agent);
  store.persist();
  runtime?.registerAgent(sessionId, id);

  launchStandaloneTerminal(terminalTitle, launch.command, launch.args, cwd);

  store.broadcast({
    type: 'agentToolStart',
    id,
    toolId: `standalone-${provider.id}-${sessionId}`,
    status: `${provider.displayName} terminal`,
    toolName: provider.displayName,
  });
}

function handleStandaloneFocusAgent(agentId: number, ctx: ClientMessageContext): void {
  const agent = ctx.store.get(agentId);
  if (!agent?.terminalTitle) return;
  focusStandaloneTerminal(agent.terminalTitle);
}

function focusStandaloneTerminal(title: string): void {
  if (process.platform !== 'win32') return;
  const command = [
    '$shell = New-Object -ComObject WScript.Shell',
    `$null = $shell.AppActivate(${quotePowerShell(title)})`,
  ].join('; ');
  const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', command], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

function launchStandaloneTerminal(
  title: string,
  command: string,
  args: string[],
  cwd: string,
): void {
  const commandLine = [command, ...args].join(' ');

  if (process.platform === 'win32') {
    const psCommand = `$host.UI.RawUI.WindowTitle = ${quotePowerShell(title)}; Set-Location -LiteralPath ${quotePowerShell(cwd)}; ${commandLine}`;
    const child = spawn(
      'cmd.exe',
      ['/c', 'start', title, 'powershell.exe', '-NoExit', '-Command', psCommand],
      {
        cwd,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      },
    );
    child.unref();
    return;
  }

  const child = spawn(command, args, { cwd, detached: true, stdio: 'ignore' });
  child.unref();
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function cryptoRandomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function handleWebviewReady(send: WsSend, ctx: ClientMessageContext): void {
  const { store, runtime, cache } = ctx;
  const adapter = store.getAdapter();

  // 1. Provider capabilities (must arrive before any agent messages)
  send({
    type: 'providerCapabilities',
    readingTools: [...claudeProvider.readingTools],
    subagentToolNames: [...claudeProvider.subagentToolNames],
  });

  // 2. Assets (from server cache, loaded at startup via pngjs)
  if (cache) {
    if (cache.characters) {
      send({ type: 'characterSpritesLoaded', characters: cache.characters.characters });
    }
    if (cache.floorTiles) {
      send({ type: 'floorTilesLoaded', sprites: cache.floorTiles });
    }
    if (cache.wallTiles) {
      send({ type: 'wallTilesLoaded', sets: cache.wallTiles });
    }
    if (cache.furniture) {
      send({
        type: 'furnitureAssetsLoaded',
        catalog: cache.furniture.catalog,
        sprites: Object.fromEntries(cache.furniture.sprites),
      });
    }
  }

  // 3. Layout (saved file, or bundled default)
  const savedLayout = readLayoutFromFile();
  send({ type: 'layoutLoaded', layout: savedLayout ?? cache?.defaultLayout ?? null });

  // 4. Settings (from adapter, with sensible defaults when adapter is absent)
  const cfg = readConfig();
  const watchAllSessions = adapter?.getSetting(KEY_WATCH_ALL_SESSIONS, false) ?? false;
  const hooksEnabled = adapter?.getSetting(KEY_HOOKS_ENABLED, true) ?? true;
  send({
    type: 'settingsLoaded',
    soundEnabled: adapter?.getSetting(KEY_SOUND_ENABLED, true) ?? true,
    lastSeenVersion: adapter?.getSetting(KEY_LAST_SEEN_VERSION, '') ?? '',
    extensionVersion: process.env.PIXEL_AGENTS_VERSION ?? '',
    watchAllSessions,
    alwaysShowLabels: adapter?.getSetting(KEY_ALWAYS_SHOW_LABELS, false) ?? false,
    hooksEnabled,
    hooksInfoShown: adapter?.getSetting(KEY_HOOKS_INFO_SHOWN, false) ?? false,
    externalAssetDirectories: cfg.externalAssetDirectories,
  });

  // Sync runtime refs with the persisted settings so scanners behave correctly
  // from the first tick after a server restart.
  if (runtime) {
    runtime.watchAllSessions.current = watchAllSessions;
    runtime.hooksEnabled.current = hooksEnabled;
  }

  // 5. Restore persisted external agents (standalone only; VS Code handles its own restore)
  runtime?.restoreExternalAgents();

  // 6. Existing agents (either just restored, or from VS Code adapter if present)
  const agentIds: number[] = [];
  const folderNames: Record<number, string> = {};
  const externalAgents: Record<number, boolean> = {};
  const providerIds: Record<number, string> = {};
  const modelIds: Record<number, string> = {};
  for (const [id, agent] of store) {
    agentIds.push(id);
    if (agent.folderName) {
      folderNames[id] = agent.folderName;
    }
    if (agent.isExternal) {
      externalAgents[id] = true;
    }
    providerIds[id] = agent.providerId ?? 'claude';
    if (agent.modelId) {
      modelIds[id] = agent.modelId;
    }
  }
  const seats = adapter?.loadSeats() ?? {};
  send({
    type: 'existingAgents',
    agents: agentIds,
    agentMeta: seats,
    folderNames,
    externalAgents,
    providerIds,
    modelIds,
  });
}
