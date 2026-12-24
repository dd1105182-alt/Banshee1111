import { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, Upload } from 'lucide-react';
import { compressAvatarFile } from '../../services/avatar.ts';
import { SafePortrait } from './AvatarFallback.tsx';

interface AvatarUploaderProps {
  src: string;
  name: string;
  sizeClass?: string;
  roundedClass?: string;
  onChange: (dataUrl: string) => void;
  compact?: boolean;
}

export function AvatarUploader({
  src,
  name,
  sizeClass = 'w-20 h-20',
  roundedClass = 'rounded-xl',
  onChange,
  compact = false,
}: AvatarUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLoading(true);
    setError('');
    try {
      const { dataUrl } = await compressAvatarFile(file);
      onChange(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить фото.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={compact ? 'flex items-center gap-3.5' : 'flex flex-col items-center gap-3'}>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={loading}
        aria-label="Загрузить фото персонажа"
        title="Нажмите, чтобы загрузить фото (PNG, JPEG, WebP)"
        className={`relative group ${sizeClass} ${roundedClass} overflow-hidden shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]`}
      >
        <SafePortrait
          src={src}
          alt={name || 'Аватар персонажа'}
          name={name || 'Герой'}
          className={`${sizeClass} ${roundedClass}`}
        />
        <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[#f4efe6]">
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Camera className="w-5 h-5" />
          )}
        </span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => void handleFile(e)}
        className="hidden"
      />

      <div className={compact ? 'space-y-1.5 min-w-0' : 'flex flex-col items-center gap-1.5'}>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            Загрузить фото
          </button>
          {Boolean(src) && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setError('');
                onChange('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg border border-hairline bg-surface hover:bg-danger-soft text-muted hover:text-danger transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Убрать
            </button>
          )}
        </div>
        <p className="text-[11px] text-muted">PNG, JPEG или WebP · автосжатие 256×256</p>
        {error && <p className="text-[11px] text-danger">{error}</p>}
      </div>
    </div>
  );
}
