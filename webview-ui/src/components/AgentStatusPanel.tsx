import type { AgentRuntimeMeta } from '../hooks/useExtensionMessages.js';
import type { ToolActivity } from '../office/types.js';

interface AgentStatusPanelProps {
  agents: number[];
  selectedAgent: number | null;
  agentMeta: Record<number, AgentRuntimeMeta>;
  agentTools: Record<number, ToolActivity[]>;
  onSelectAgent: (id: number) => void;
  onCloseAgent: (id: number) => void;
}

function activityOf(
  agentId: number,
  agentTools: Record<number, ToolActivity[]>,
  meta?: AgentRuntimeMeta,
): string {
  const tools = agentTools[agentId] ?? [];
  const active = [...tools].reverse().find((tool) => !tool.done);
  if (active) return active.permissionWait ? 'Needs approval' : active.status;
  if (tools.length > 0) return 'Finishing turn';
  if (meta && meta.providerId !== 'claude') return 'Working in terminal';
  return 'Idle';
}

function formatUsedTokens(meta?: AgentRuntimeMeta): string {
  const used = (meta?.inputTokens ?? 0) + (meta?.outputTokens ?? 0);
  if (used <= 0) return '0';
  if (used >= 1000) return `${Math.round(used / 100) / 10}k`;
  return String(used);
}

export function AgentStatusPanel({
  agents,
  selectedAgent,
  agentMeta,
  agentTools,
  onSelectAgent,
  onCloseAgent,
}: AgentStatusPanelProps) {
  return (
    <div className="absolute top-10 right-10 z-20 pixel-panel p-6 w-230 max-w-[calc(100vw-32px)]">
      <div className="text-xs text-text-muted mb-4">Agents</div>
      {agents.length === 0 ? (
        <div className="text-sm text-text-muted">No agents running</div>
      ) : (
        <div className="flex flex-col gap-4">
          {agents.map((id) => {
            const meta = agentMeta[id];
            const isSelected = selectedAgent === id;
            return (
              <div
                key={id}
                className={`w-full text-left bg-transparent border-2 p-5 rounded-none ${
                  isSelected ? 'border-accent bg-btn-bg' : 'border-border hover:bg-btn-bg'
                }`}
              >
                <div className="flex items-center justify-between gap-6">
                  <button
                    onClick={() => onSelectAgent(id)}
                    className="min-w-0 flex-1 text-left bg-transparent border-none p-0 cursor-pointer"
                  >
                    <span className="text-sm text-text">#{id}</span>
                  </button>
                  <span className="text-xs text-accent overflow-hidden text-ellipsis whitespace-nowrap">
                    {meta?.providerName ?? 'Unknown'}
                  </span>
                  <button
                    onClick={() => onCloseAgent(id)}
                    className="text-xs text-text-muted hover:text-warning bg-transparent border-none cursor-pointer px-4"
                    title="Remove agent"
                  >
                    X
                  </button>
                </div>
                <button
                  onClick={() => onSelectAgent(id)}
                  className="w-full text-left bg-transparent border-none p-0 cursor-pointer"
                >
                  <div className="text-xs text-text-muted overflow-hidden text-ellipsis whitespace-nowrap mt-2">
                    {meta?.modelName ?? meta?.modelId ?? 'Default model'}
                  </div>
                  <div className="text-xs text-text-muted overflow-hidden text-ellipsis whitespace-nowrap mt-2">
                    {activityOf(id, agentTools, meta)}
                  </div>
                  <div className="flex items-center justify-between text-2xs text-text-muted mt-3">
                    <span>Used {formatUsedTokens(meta)}</span>
                    <span>Left ∞</span>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
