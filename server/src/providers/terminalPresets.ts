import type { AgentEvent, HookProvider } from '../../../core/src/provider.js';

type LaunchOptions = {
  bypassPermissions?: boolean;
  modelId?: string;
};

type TerminalPresetConfig = {
  id: string;
  displayName: string;
  terminalNamePrefix: string;
  command: string;
  windowsCommand?: string;
  args?: string[];
  buildArgs?: (opts?: LaunchOptions) => string[];
};

function noopNormalizeHookEvent(): { sessionId: string; event: AgentEvent } | null {
  return null;
}

function createTerminalPreset(config: TerminalPresetConfig): HookProvider {
  return {
    kind: 'hook',
    id: config.id,
    displayName: config.displayName,
    protocolVersion: 1,
    normalizeHookEvent: noopNormalizeHookEvent,
    installHooks: () => Promise.resolve(),
    uninstallHooks: () => Promise.resolve(),
    areHooksInstalled: () => Promise.resolve(false),
    formatToolStatus: (toolName) => `Using ${toolName}`,
    permissionExemptTools: new Set(),
    subagentToolNames: new Set(),
    readingTools: new Set(),
    terminalNamePrefix: config.terminalNamePrefix,
    buildLaunchCommand: (_sessionId: string, _cwd: string, opts?: LaunchOptions) => ({
      command:
        process.platform === 'win32' && config.windowsCommand
          ? config.windowsCommand
          : config.command,
      args: config.buildArgs ? config.buildArgs(opts) : (config.args ?? []),
    }),
  };
}

function shellArg(value: string): string {
  if (!/[\s"]/u.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

export const terminalProviders = [
  createTerminalPreset({
    id: 'codex',
    displayName: 'Codex',
    terminalNamePrefix: 'Codex',
    command: 'codex',
    windowsCommand: 'codex.cmd',
    buildArgs: (opts) => (opts?.modelId ? ['--model', shellArg(opts.modelId)] : []),
  }),
  createTerminalPreset({
    id: 'openai',
    displayName: 'GPT / OpenAI',
    terminalNamePrefix: 'GPT',
    command: 'codex',
    windowsCommand: 'codex.cmd',
    buildArgs: (opts) => (opts?.modelId ? ['--model', shellArg(opts.modelId)] : []),
  }),
  createTerminalPreset({
    id: 'gemini',
    displayName: 'Gemini',
    terminalNamePrefix: 'Gemini',
    command: 'gemini',
    windowsCommand: 'gemini.cmd',
    buildArgs: (opts) => (opts?.modelId ? ['--model', shellArg(opts.modelId)] : []),
  }),
  createTerminalPreset({
    id: 'ollama',
    displayName: 'Ollama Local',
    terminalNamePrefix: 'Ollama',
    command: 'ollama',
    windowsCommand: '& "C:\\Users\\bfirs\\AppData\\Local\\Programs\\Ollama\\ollama.exe"',
    buildArgs: (opts) => ['run', opts?.modelId || 'gemma4'],
  }),
] as const;
