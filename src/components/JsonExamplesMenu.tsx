import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Copy, Download, Eye, FileJson, X } from 'lucide-react';
import type { WorldSchema } from '../types/index.ts';
import {
  buildFullNpcExample,
  buildFullPlayerExample,
  buildFullWorldExample,
  downloadJsonExample,
} from '../services/fullJsonExamples.ts';

type ExampleKind = 'world' | 'npc' | 'player';

interface JsonExamplesMenuProps {
  world?: WorldSchema;
  defaultPreviewKind?: ExampleKind;
  onNotice?: (msg: string) => void;
  compact?: boolean;
}

const EXAMPLE_META: Record<ExampleKind, { label: string; shortLabel: string; filename: string }> = {
  world: {
    label: 'Полный пример мира',
    shortLabel: 'Мир',
    filename: 'world_full_example.json',
  },
  npc: {
    label: 'Полный пример NPC',
    shortLabel: 'NPC',
    filename: 'npc_full_example.json',
  },
  player: {
    label: 'Полный пример игрока',
    shortLabel: 'Игрок',
    filename: 'player_full_example.json',
  },
};

export function JsonExamplesMenu({
  world,
  defaultPreviewKind = 'world',
  onNotice,
  compact = false,
}: JsonExamplesMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewKind, setPreviewKind] = useState<ExampleKind>(defaultPreviewKind);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = () => setMenuOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const buildData = (kind: ExampleKind) => {
    if (kind === 'world') return buildFullWorldExample(world);
    if (kind === 'npc') return buildFullNpcExample(world);
    return buildFullPlayerExample(world);
  };

  const previewJson = useMemo(() => {
    if (!previewOpen) return '';
    return JSON.stringify(buildData(previewKind), null, 2);
  }, [previewOpen, previewKind, world]);

  const handleDownload = (kind: ExampleKind) => {
    setMenuOpen(false);
    const data = buildData(kind);
    const { filename, label } = EXAMPLE_META[kind];
    downloadJsonExample(data, filename);
    onNotice?.(`Скачан ${label} (${filename}).`);
  };

  const handleCopyPreview = async () => {
    try {
      await navigator.clipboard.writeText(previewJson);
      onNotice?.(`Скопирован ${EXAMPLE_META[previewKind].filename} в буфер обмена.`);
    } catch {
      onNotice?.('Не удалось скопировать JSON.');
    }
  };

  return (
    <>
      <div className="inline-flex flex-wrap items-center gap-1.5 relative">
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary whitespace-nowrap ${
              compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>Скачать пример JSON</span>
            <ChevronDown className="w-3 h-3 text-muted shrink-0" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-40 w-64 rounded-xl bg-elevated border border-hairline shadow-xl py-1.5 text-xs">
              {(['world', 'npc', 'player'] as ExampleKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => handleDownload(kind)}
                  className="w-full px-3.5 py-2 text-left hover:bg-theme-hover flex items-center justify-between gap-2 text-primary"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <FileJson className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span className="truncate">{EXAMPLE_META[kind].label}</span>
                  </span>
                  <span className="text-[10px] font-mono-data text-muted shrink-0">
                    {EXAMPLE_META[kind].shortLabel}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setPreviewKind(defaultPreviewKind);
            setPreviewOpen(true);
            setMenuOpen(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary whitespace-nowrap ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          <Eye className="w-3.5 h-3.5 shrink-0" />
          <span>Посмотреть JSON</span>
        </button>
      </div>

      {previewOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Превью полного примера JSON"
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-elevated border border-hairline shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-hairline flex flex-wrap items-center justify-between gap-2 bg-surface shrink-0">
              <div>
                <h3 className="font-display text-xl font-semibold text-primary">
                  Полный пример JSON
                </h3>
                <p className="text-[11px] text-muted">
                  Все поддерживаемые поля явно заполнены, включая <span className="font-mono-data">_schemaHint</span>, <span className="font-mono-data">AbilityEntry</span> и слоты ранений.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-theme-hover"
                aria-label="Закрыть превью JSON"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-2.5 border-b border-hairline flex flex-wrap items-center justify-between gap-2 bg-canvas shrink-0">
              <div className="inline-flex p-0.5 rounded-lg bg-elevated border border-hairline text-xs">
                {(['world', 'npc', 'player'] as ExampleKind[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setPreviewKind(kind)}
                    className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                      previewKind === kind
                        ? 'bg-accent font-medium'
                        : 'text-secondary hover:text-primary'
                    }`}
                  >
                    {EXAMPLE_META[kind].shortLabel}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyPreview()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Скопировать
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(previewKind)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-accent hover:opacity-90"
                >
                  <Download className="w-3.5 h-3.5" />
                  Скачать {EXAMPLE_META[previewKind].filename}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 sm:p-5 bg-canvas">
              <pre className="p-3.5 rounded-xl bg-surface border border-hairline text-[11px] text-secondary font-mono-data whitespace-pre overflow-x-auto leading-relaxed">
                {previewJson}
              </pre>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
