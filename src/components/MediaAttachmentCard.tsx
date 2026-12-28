import { useEffect, useState } from 'react';
import { Download, Pencil, RefreshCw, UserCheck } from 'lucide-react';
import type { MediaAttachment } from '../types/index.ts';
import { loadGeneratedImage } from '../services/imageStorage.ts';

interface MediaAttachmentCardProps {
  attachment: MediaAttachment;
  onRegenerate: (attachment: MediaAttachment) => void;
  onEditPrompt: (attachment: MediaAttachment) => void;
  onSetAvatar?: (attachment: MediaAttachment, dataUrl: string) => void;
}

export function MediaAttachmentCard({
  attachment,
  onRegenerate,
  onEditPrompt,
  onSetAvatar,
}: MediaAttachmentCardProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!attachment.indexedDbKey) {
      setDataUrl(attachment.url ?? null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void loadGeneratedImage(attachment.indexedDbKey).then((val) => {
      if (!active) return;
      setDataUrl(val ?? attachment.url ?? null);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [attachment.indexedDbKey, attachment.url]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    const safeName = (attachment.targetName || 'banshee-art')
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    link.download = `${safeName || 'art'}-${attachment.id.slice(-6)}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const canAvatar = Boolean(
    dataUrl && onSetAvatar && (attachment.kind === 'hero' || attachment.kind === 'npc'),
  );

  return (
    <div className="mt-3 rounded-xl border border-hairline bg-surface overflow-hidden max-w-md">
      {loading ? (
        <div className="h-44 flex items-center justify-center text-xs text-muted bg-elevated">
          Загрузка иллюстрации из IndexedDB…
        </div>
      ) : dataUrl ? (
        <img
          src={dataUrl}
          alt={attachment.targetName || 'Сгенерированный арт'}
          className="w-full max-h-96 object-cover bg-elevated"
        />
      ) : (
        <div className="p-4 text-xs text-muted bg-elevated">
          Изображение не найдено в локальном IndexedDB (возможно, сохранение перенесено с другого устройства).
        </div>
      )}

      <div className="p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] text-secondary">
          <span className="truncate font-medium text-primary">
            {attachment.targetName ||
              (attachment.kind === 'hero'
                ? 'Главный герой'
                : attachment.kind === 'npc'
                  ? 'NPC'
                  : 'Сцена')}
          </span>
          {attachment.providerLabel && (
            <span className="text-[10px] text-muted shrink-0">{attachment.providerLabel}</span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => onRegenerate(attachment)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
          >
            <RefreshCw className="w-3 h-3" />
            Перегенерировать
          </button>
          <button
            type="button"
            onClick={() => onEditPrompt(attachment)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary"
          >
            <Pencil className="w-3 h-3" />
            Изменить промпт
          </button>
          <button
            type="button"
            disabled={!dataUrl}
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-40"
          >
            <Download className="w-3 h-3" />
            Скачать
          </button>
          {canAvatar && dataUrl && onSetAvatar && (
            <button
              type="button"
              onClick={() => onSetAvatar(attachment, dataUrl)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--accent)] bg-accent-soft text-accent font-medium"
            >
              <UserCheck className="w-3 h-3" />
              Сделать аватаром
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
