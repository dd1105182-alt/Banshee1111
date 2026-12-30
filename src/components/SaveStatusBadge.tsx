import { AlertTriangle, Check, Database, Loader2 } from 'lucide-react';
import {
  formatByteSize,
  type SaveStatusSnapshot,
} from '../services/statePersistence.ts';

interface SaveStatusBadgeProps {
  snapshot: SaveStatusSnapshot;
  onClick?: () => void;
}

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function SaveStatusBadge({ snapshot, onClick }: SaveStatusBadgeProps) {
  const timeText = formatTimeShort(snapshot.lastSavedAt);
  const sizeText = snapshot.byteSize ? formatByteSize(snapshot.byteSize) : '';

  if (snapshot.status === 'loading') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] text-muted whitespace-nowrap shrink-0"
        title="Загрузка состояния из IndexedDB…"
      >
        <Loader2 className="w-3 h-3 animate-spin" />
        <span className="hidden sm:inline">Загрузка…</span>
      </span>
    );
  }

  if (snapshot.status === 'saving') {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] text-secondary whitespace-nowrap shrink-0"
        title="Сохранение изменений в IndexedDB…"
      >
        <Loader2 className="w-3 h-3 animate-spin text-accent" />
        <span className="hidden sm:inline">Сохранение…</span>
      </span>
    );
  }

  if (snapshot.status === 'memory_fallback' || snapshot.status === 'error') {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[var(--warning)]/60 bg-surface text-[11px] text-warning whitespace-nowrap shrink-0 hover:bg-theme-hover"
        title={snapshot.error ?? 'Активен резервный режим сохранения в памяти'}
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span className="hidden sm:inline">Только память</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-hairline bg-surface text-[11px] text-secondary whitespace-nowrap shrink-0 hover:bg-theme-hover"
      title={`Сохранено в IndexedDB${timeText ? ` в ${timeText}` : ''}${sizeText ? ` · ${sizeText} (без base64-изображений)` : ''}`}
    >
      <Check className="w-3 h-3 text-ok shrink-0" />
      <Database className="w-3 h-3 text-muted hidden sm:inline shrink-0" />
      <span className="hidden sm:inline">
        Сохранено{timeText ? ` · ${timeText}` : ''}
      </span>
    </button>
  );
}
