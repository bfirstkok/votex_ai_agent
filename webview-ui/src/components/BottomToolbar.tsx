import { useEffect, useRef, useState } from 'react';

import type { WorkspaceFolder } from '../hooks/useExtensionMessages.js';
import { transport } from '../transport/index.js';
import { Button } from './ui/Button.js';
import { Dropdown, DropdownItem } from './ui/Dropdown.js';

const AGENT_PROVIDERS = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'openai', label: 'GPT / OpenAI' },
  { id: 'gemini', label: 'Gemini' },
  { id: 'ollama', label: 'Ollama Local' },
];

const MODEL_OPTIONS: Record<string, Array<{ id: string; label: string }>> = {
  claude: [
    { id: '', label: 'Default' },
    { id: 'sonnet', label: 'Sonnet' },
    { id: 'opus', label: 'Opus' },
    { id: 'fable', label: 'Fable' },
  ],
  codex: [
    { id: '', label: 'Default' },
    { id: 'gpt-5.5 medium', label: 'GPT-5.5 Medium' },
    { id: 'gpt-5.5 high', label: 'GPT-5.5 High' },
    { id: 'gpt-5.5 low', label: 'GPT-5.5 Low' },
  ],
  openai: [
    { id: '', label: 'Default' },
    { id: 'gpt-5.5 medium', label: 'GPT-5.5 Medium' },
    { id: 'gpt-5.5 high', label: 'GPT-5.5 High' },
    { id: 'gpt-5.5 low', label: 'GPT-5.5 Low' },
  ],
  gemini: [
    { id: '', label: 'Default' },
    { id: 'gemini-3-pro', label: 'Gemini 3 Pro' },
    { id: 'gemini-3-flash', label: 'Gemini 3 Flash' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  ],
  ollama: [
    { id: 'minimax-m3:cloud', label: 'MiniMax M3 Cloud' },
    { id: 'kimi-k2.6:cloud', label: 'Kimi K2.6 Cloud' },
    { id: 'glm-5.1:cloud', label: 'GLM 5.1 Cloud' },
    { id: 'qwen3.5:cloud', label: 'Qwen 3.5 Cloud' },
    { id: 'nemotron-3-super:cloud', label: 'Nemotron 3 Super Cloud' },
    { id: 'gemma4:31b-cloud', label: 'Gemma 4 31B Cloud' },
    { id: 'gemma4', label: 'Gemma 4' },
  ],
};

const CHARACTER_OPTIONS: Array<{ palette?: number; label: string }> = [
  { label: 'Random employee' },
  { palette: 0, label: 'Employee 1' },
  { palette: 1, label: 'Employee 2' },
  { palette: 2, label: 'Employee 3' },
  { palette: 3, label: 'Employee 4' },
  { palette: 4, label: 'Employee 5' },
  { palette: 5, label: 'Employee 6' },
];

interface BottomToolbarProps {
  isEditMode: boolean;
  onToggleEditMode: () => void;
  isSettingsOpen: boolean;
  onToggleSettings: () => void;
  workspaceFolders: WorkspaceFolder[];
}

export function BottomToolbar({
  isEditMode,
  onToggleEditMode,
  isSettingsOpen,
  onToggleSettings,
  workspaceFolders,
}: BottomToolbarProps) {
  const [isProviderPickerOpen, setIsProviderPickerOpen] = useState(false);
  const [isModelPickerOpen, setIsModelPickerOpen] = useState(false);
  const [isCharacterPickerOpen, setIsCharacterPickerOpen] = useState(false);
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState(false);
  const folderPickerRef = useRef<HTMLDivElement>(null);
  const pendingBypassRef = useRef(false);
  const pendingProviderRef = useRef('claude');
  const pendingModelRef = useRef<string | undefined>(undefined);
  const pendingCharacterPaletteRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!isProviderPickerOpen && !isModelPickerOpen && !isCharacterPickerOpen && !isFolderPickerOpen) {
      return;
    }
    const handleClick = (e: MouseEvent) => {
      if (folderPickerRef.current && !folderPickerRef.current.contains(e.target as Node)) {
        setIsProviderPickerOpen(false);
        setIsModelPickerOpen(false);
        setIsCharacterPickerOpen(false);
        setIsFolderPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isProviderPickerOpen, isModelPickerOpen, isCharacterPickerOpen, isFolderPickerOpen]);

  const hasMultipleFolders = workspaceFolders.length > 1;

  const handleAgentClick = () => {
    setIsModelPickerOpen(false);
    setIsCharacterPickerOpen(false);
    setIsFolderPickerOpen(false);
    setIsProviderPickerOpen((v) => !v);
  };

  const handleProviderSelect = (providerId: string, bypassPermissions = false) => {
    setIsProviderPickerOpen(false);
    pendingProviderRef.current = providerId;
    pendingBypassRef.current = bypassPermissions;
    pendingModelRef.current = undefined;
    pendingCharacterPaletteRef.current = undefined;
    setIsModelPickerOpen(true);
  };

  const handleModelSelect = (modelId: string) => {
    setIsModelPickerOpen(false);
    pendingModelRef.current = modelId || undefined;
    setIsCharacterPickerOpen(true);
  };

  const resetPendingLaunch = () => {
    pendingProviderRef.current = 'claude';
    pendingBypassRef.current = false;
    pendingModelRef.current = undefined;
    pendingCharacterPaletteRef.current = undefined;
  };

  const handleCharacterSelect = (palette?: number) => {
    setIsCharacterPickerOpen(false);
    pendingCharacterPaletteRef.current = palette;
    if (hasMultipleFolders) {
      setIsFolderPickerOpen(true);
      return;
    }
    const providerId = pendingProviderRef.current;
    const bypassPermissions = pendingBypassRef.current;
    const modelId = pendingModelRef.current;
    const characterPalette = pendingCharacterPaletteRef.current;
    resetPendingLaunch();
    transport.send({ type: 'launchAgent', providerId, bypassPermissions, modelId, characterPalette });
  };

  const handleFolderSelect = (folder: WorkspaceFolder) => {
    setIsFolderPickerOpen(false);
    const providerId = pendingProviderRef.current;
    const bypassPermissions = pendingBypassRef.current;
    const modelId = pendingModelRef.current;
    const characterPalette = pendingCharacterPaletteRef.current;
    resetPendingLaunch();
    transport.send({
      type: 'launchAgent',
      folderPath: folder.path,
      providerId,
      bypassPermissions,
      modelId,
      characterPalette,
    });
  };

  return (
    <div className="absolute bottom-10 left-10 z-20 flex items-center gap-4 pixel-panel p-4">
      <div ref={folderPickerRef} className="relative">
        <Button
          variant="accent"
          onClick={handleAgentClick}
          className={
            isProviderPickerOpen || isModelPickerOpen || isFolderPickerOpen
            || isCharacterPickerOpen
              ? 'bg-accent-bright'
              : 'bg-accent hover:bg-accent-bright'
          }
        >
          + Agent
        </Button>
        <Dropdown isOpen={isProviderPickerOpen} className="min-w-144">
          {AGENT_PROVIDERS.map((provider) => (
            <DropdownItem
              key={provider.id}
              onClick={() => handleProviderSelect(provider.id)}
              className="text-base"
            >
              {provider.label}
            </DropdownItem>
          ))}
          <DropdownItem onClick={() => handleProviderSelect('claude', true)} className="text-base">
            Claude Code skip permissions <span className="text-2xs text-warning">!</span>
          </DropdownItem>
        </Dropdown>
        <Dropdown isOpen={isModelPickerOpen} className="min-w-150">
          {(MODEL_OPTIONS[pendingProviderRef.current] ?? MODEL_OPTIONS.claude).map((model) => (
            <DropdownItem
              key={model.id || 'default'}
              onClick={() => handleModelSelect(model.id)}
              className="text-base"
            >
              {model.label}
            </DropdownItem>
          ))}
        </Dropdown>
        <Dropdown isOpen={isCharacterPickerOpen} className="min-w-150">
          {CHARACTER_OPTIONS.map((character) => (
            <DropdownItem
              key={character.palette ?? 'random'}
              onClick={() => handleCharacterSelect(character.palette)}
              className="text-base"
            >
              {character.label}
            </DropdownItem>
          ))}
        </Dropdown>
        <Dropdown isOpen={isFolderPickerOpen} className="min-w-128">
          {workspaceFolders.map((folder) => (
            <DropdownItem
              key={folder.path}
              onClick={() => handleFolderSelect(folder)}
              className="text-base"
            >
              {folder.name}
            </DropdownItem>
          ))}
        </Dropdown>
      </div>
      <Button
        variant={isEditMode ? 'active' : 'default'}
        onClick={onToggleEditMode}
        title="Edit office layout"
      >
        Layout
      </Button>
      <Button
        variant={isSettingsOpen ? 'active' : 'default'}
        onClick={onToggleSettings}
        title="Settings"
      >
        Settings
      </Button>
    </div>
  );
}
