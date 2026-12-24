import type { CharacterProfile } from '../types/index.ts';

export const ALLOWED_AVATAR_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const AVATAR_OUTPUT_SIZE = 256;
export const AVATAR_OUTPUT_QUALITY = 0.8;

export function isSafeAvatarUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/')) {
    return false;
  }
  return (
    lower.startsWith('data:image/webp') ||
    lower.startsWith('data:image/jpeg') ||
    lower.startsWith('data:image/jpg') ||
    lower.startsWith('data:image/png') ||
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('/')
  );
}

export function getCharacterAvatar(
  character: Pick<CharacterProfile, 'avatarUrl' | 'portraitUrl'> | null | undefined,
): string {
  if (!character) return '';
  const custom = character.avatarUrl?.trim();
  if (custom && isSafeAvatarUrl(custom)) return custom;
  const legacy = character.portraitUrl?.trim();
  if (legacy && isSafeAvatarUrl(legacy)) return legacy;
  return '';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Не удалось прочитать файл изображения.'));
      }
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось декодировать изображение.'));
    img.src = src;
  });
}

export async function compressAvatarFile(
  file: File,
  size: number = AVATAR_OUTPUT_SIZE,
  quality: number = AVATAR_OUTPUT_QUALITY,
): Promise<{ dataUrl: string; sizeKb: number }> {
  const mime = file.type.toLowerCase();
  if (!ALLOWED_AVATAR_MIME_TYPES.includes(mime as (typeof ALLOWED_AVATAR_MIME_TYPES)[number])) {
    throw new Error('Поддерживаются только форматы PNG, JPEG и WebP.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) {
    throw new Error('Некорректный размер изображения.');
  }

  const side = Math.min(naturalW, naturalH);
  const sx = Math.floor((naturalW - side) / 2);
  const sy = Math.floor((naturalH - side) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Не удалось инициализировать Canvas для сжатия.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  const base64Len = dataUrl.split(',')[1]?.length ?? 0;
  const approxBytes = Math.round((base64Len * 3) / 4);
  const sizeKb = Math.max(1, Math.round(approxBytes / 1024));

  return { dataUrl, sizeKb };
}
