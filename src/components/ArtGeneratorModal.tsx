import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Image as ImageIcon,
  Loader2,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ApiSettings,
  Campaign,
  CharacterProfile,
  MediaAttachment,
  TurnEntry,
  WorldSchema,
} from '../types/index.ts';
import {
  buildCharacterVisualPrompt,
  buildSceneVisualPrompt,
  generateImageWithApi,
  isImageApiReady,
} from '../services/imageGenerator.ts';
import { saveGeneratedImage } from '../services/imageStorage.ts';

export type ArtMode = 'hero' | 'npc' | 'scene';

interface ArtGeneratorModalProps {
  campaign: Campaign;
  world?: WorldSchema;
  apiSettings: ApiSettings;
  initialMode?: ArtMode;
  initialTurnId?: string;
  initialTargetId?: string;
  initialPrompt?: string;
  initialNegativePrompt?: string;
  onAttach: (attachment: MediaAttachment, turnId: string | undefined) => void;
  onOpenApiSettings?: () => void;
  onNotice?: (msg: string) => void;
  onClose: () => void;
}

export function ArtGeneratorModal({
  campaign,
  world,
  apiSettings,
  initialMode = 'scene',
  initialTurnId,
  initialTargetId,
  initialPrompt,
  initialNegativePrompt,
  onAttach,
  onOpenApiSettings,
  onNotice,
  onClose,
}: ArtGeneratorModalProps) {
  const hero: CharacterProfile | undefined = useMemo(
    () => campaign.characters.find((c) => c.isPlayer) ?? campaign.characters[0],
    [campaign.characters],
  );
  const npcs: CharacterProfile[] = useMemo(
    () => campaign.characters.filter((c) => !c.isPlayer),
    [campaign.characters],
  );
  const targetTurn: TurnEntry | undefined = useMemo(() => {
    if (initialTurnId) {
      return campaign.turns.find((t) => t.id === initialTurnId);
    }
    return [...campaign.turns].reverse().find((t) => t.mode === 'narrator') ?? campaign.turns[campaign.turns.length - 1];
  }, [campaign.turns, initialTurnId]);

  const [mode, setMode] = useState<ArtMode>(initialMode);
  const [selectedNpcId, setSelectedNpcId] = useState<string>(
    initialTargetId && npcs.some((n) => n.id === initialTargetId)
      ? initialTargetId
      : npcs[0]?.id ?? '',
  );
  const [prompt, setPrompt] = useState<string>(initialPrompt ?? '');
  const [negativePrompt, setNegativePrompt] = useState<string>(initialNegativePrompt ?? '');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [dirtyPrompt, setDirtyPrompt] = useState(Boolean(initialPrompt));

  const apiReady = isImageApiReady(apiSettings);

  useEffect(() => {
    if (dirtyPrompt) return;
    if (mode === 'hero' && hero) {
      const built = buildCharacterVisualPrompt(hero, world);
      setPrompt(built.prompt);
      setNegativePrompt(built.negativePrompt);
      return;
    }
    if (mode === 'npc') {
      const npc = npcs.find((n) => n.id === selectedNpcId);
      if (npc) {
        const built = buildCharacterVisualPrompt(npc, world);
        setPrompt(built.prompt);
        setNegativePrompt(built.negativePrompt);
        return;
      }
    }
    const built = buildSceneVisualPrompt(campaign, world, targetTurn);
    setPrompt(built.prompt);
    setNegativePrompt(built.negativePrompt);
  }, [mode, selectedNpcId, hero, npcs, campaign, world, targetTurn, dirtyPrompt]);

  const handleRebuildPrompt = () => {
    setDirtyPrompt(false);
    setErrorMsg('');
  };

  const handleCopyPrompt = async () => {
    try {
      const full = negativePrompt.trim()
        ? `${prompt.trim()}\n\nNegative: ${negativePrompt.trim()}`
        : prompt.trim();
      await navigator.clipboard.writeText(full);
      onNotice?.('Промпт скопирован в буфер обмена.');
    } catch {
      onNotice?.('Не удалось скопировать промпт.');
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Введите описание (prompt) перед генерацией.');
      return;
    }
    setGenerating(true);
    setErrorMsg('');
    setNeedsSetup(false);
    try {
      const res = await generateImageWithApi(apiSettings, prompt, negativePrompt);
      if (!res.ok) {
        setErrorMsg(res.error);
        setNeedsSetup(Boolean(res.needsSetup));
        return;
      }
      const id = `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const indexedDbKey = `media_${campaign.id}_${id}`;
      await saveGeneratedImage(indexedDbKey, res.dataUrl);

      const npc = mode === 'npc' ? npcs.find((n) => n.id === selectedNpcId) : undefined;
      const targetId =
        mode === 'hero' ? hero?.id : mode === 'npc' ? npc?.id : targetTurn?.id;
      const targetName =
        mode === 'hero'
          ? hero?.name || 'Главный герой'
          : mode === 'npc'
            ? npc?.name || 'NPC'
            : `Сцена: ${campaign.locations.find((l) => l.id === campaign.currentLocationId)?.name ?? campaign.title}`;

      const attachment: MediaAttachment = {
        id,
        indexedDbKey,
        kind: mode,
        targetId,
        targetName,
        prompt: prompt.trim(),
        negativePrompt: negativePrompt.trim() || undefined,
        providerLabel: res.providerLabel,
        createdAt: new Date().toISOString(),
      };
      onAttach(attachment, targetTurn?.id);
      onNotice?.(`Арт «${targetName}» сохранён локально в IndexedDB.`);
      onClose();
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Генерация иллюстрации"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-canvas border border-hairline overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold text-primary flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-accent" />
              Сгенерировать арт
            </h2>
            <p className="text-[11px] text-muted mt-0.5">
              Поля с флагом <code>isSecret</code> строго исключены из визуального промпта.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-theme-hover"
            aria-label="Закрыть окно генерации"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* 3 modes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                { id: 'hero', label: 'Мой персонаж' },
                { id: 'npc', label: `Встреченный NPC (${npcs.length})` },
                { id: 'scene', label: 'Событие / Сцена' },
              ] as { id: ArtMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={opt.id === 'npc' && npcs.length === 0}
                onClick={() => {
                  setDirtyPrompt(false);
                  setMode(opt.id);
                }}
                className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors disabled:opacity-40 ${
                  mode === opt.id
                    ? 'border-[var(--accent)] bg-accent-soft text-accent'
                    : 'border-hairline bg-surface text-secondary hover:text-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {mode === 'npc' && npcs.length > 0 && (
            <label className="block space-y-1">
              <span className="text-muted">Выберите NPC</span>
              <select
                value={selectedNpcId}
                onChange={(e) => {
                  setDirtyPrompt(false);
                  setSelectedNpcId(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
              >
                {npcs.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name} {n.title ? `— ${n.title}` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          {!apiReady && (
            <div className="p-3.5 rounded-xl bg-warn-soft/40 border border-hairline space-y-2">
              <p className="text-primary font-medium">
                API генерации изображений ещё не настроен или выключен.
              </p>
              <p className="text-secondary leading-relaxed">
                Вы можете отредактировать и скопировать готовый промпт для внешнего генератора либо включить API в настройках.
              </p>
              <div className="flex flex-wrap gap-2">
                {onOpenApiSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenApiSettings();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent font-medium"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Открыть настройки API
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-primary"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Скопировать промпт
                </button>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-muted">Итоговый prompt (редактируемый)</span>
              <button
                type="button"
                onClick={handleRebuildPrompt}
                className="text-[11px] text-accent hover:underline"
              >
                Пересобрать автоматически
              </button>
            </div>
            <textarea
              rows={5}
              value={prompt}
              onChange={(e) => {
                setDirtyPrompt(true);
                setPrompt(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary leading-relaxed"
            />
          </div>

          <label className="block space-y-1">
            <span className="text-muted">Negative prompt (стиль мира)</span>
            <input
              value={negativePrompt}
              onChange={(e) => {
                setDirtyPrompt(true);
                setNegativePrompt(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg bg-surface border border-hairline text-primary"
            />
          </label>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-danger-soft text-danger space-y-2">
              <p>{errorMsg}</p>
              {needsSetup && onOpenApiSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenApiSettings();
                  }}
                  className="underline font-medium"
                >
                  Открыть настройки API
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-hairline bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
          >
            <Copy className="w-3.5 h-3.5" />
            Скопировать промпт
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs rounded-lg border border-hairline bg-elevated text-secondary hover:text-primary"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={generating || !apiReady}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium rounded-lg bg-accent disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Создать
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
