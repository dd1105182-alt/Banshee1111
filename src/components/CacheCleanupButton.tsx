import { useState } from 'react';
import { AlertTriangle, Download, Trash2, X } from 'lucide-react';

interface CacheCleanupButtonProps {
  unusedWorldsCount?: number;
  busy?: boolean;
  onExportJson: () => void;
  onConfirmClear: () => Promise<void> | void;
  fullWidth?: boolean;
}

export function CacheCleanupButton({
  unusedWorldsCount = 0,
  busy = false,
  onExportJson,
  onConfirmClear,
  fullWidth = false,
}: CacheCleanupButtonProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);

  const handleConfirm = async () => {
    setRunning(true);
    try {
      await onConfirmClear();
      setConfirmOpen(false);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        disabled={busy || running}
        className={`${fullWidth ? 'w-full justify-center' : ''} inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary transition-colors disabled:opacity-50 whitespace-nowrap shrink-0`}
      >
        <Trash2 className="w-3.5 h-3.5" />
        Очистить кэш старых миров
      </button>

      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cache-cleanup-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => !running && setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-surface border border-hairline p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-warning shrink-0" />
                <h3 id="cache-cleanup-title" className="text-sm font-semibold text-primary">
                  Очистить кэш старых миров?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={running}
                className="text-muted hover:text-primary p-1"
                aria-label="Закрыть предупреждение"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-secondary leading-relaxed">
              <p>
                <strong className="text-primary">Рекомендуем сначала сделать экспорт JSON-резерва.</strong>{' '}
                После очистки будут удалены:
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  пользовательские миры без привязанных кампаний (сейчас: {unusedWorldsCount});
                </li>
                <li>осиротевшие изображения и аватары из кэша IndexedDB;</li>
                <li>устаревшие копии данных из localStorage.</li>
              </ul>
              <p className="text-muted">
                Текущие кампании, их миры, встроенные миры и настройки API останутся нетронутыми.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-hairline">
              <button
                type="button"
                onClick={() => {
                  onExportJson();
                }}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary"
              >
                <Download className="w-3.5 h-3.5" />
                Сначала экспорт JSON
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={running}
                className="px-3 py-1.5 text-xs rounded-lg border border-hairline bg-surface text-secondary hover:text-primary"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--danger)] text-white hover:opacity-90 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {running ? 'Очистка…' : 'Очистить кэш'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
