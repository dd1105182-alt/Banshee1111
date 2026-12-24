import { useEffect, useState } from 'react';
import { User } from 'lucide-react';

interface SafePortraitProps {
  src: string;
  alt: string;
  name: string;
  className?: string;
}

export function SafePortrait({ src, alt, name, className = 'w-12 h-12' }: SafePortraitProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const isTiny = /\bw-[456]\b/.test(className);
  const initial = name.trim().slice(0, 1).toUpperCase();
  const initials = isTiny
    ? initial
    : name
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0] ?? '')
        .join('')
        .toUpperCase();

  if (!src || failed) {
    return (
      <div
        className={`${className} rounded-lg bg-elevated border border-hairline flex items-center justify-center text-secondary shrink-0 select-none`}
        aria-label={alt}
      >
        {initials ? (
          <span className={isTiny ? 'text-[10px] font-semibold leading-none' : 'font-display text-lg font-semibold'}>
            {initials}
          </span>
        ) : (
          <User className={isTiny ? 'w-3 h-3' : 'w-5 h-5'} />
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} rounded-lg object-cover border border-hairline shrink-0`}
    />
  );
}

interface SafeBackdropProps {
  src: string;
  alt: string;
  className?: string;
}

export function SafeBackdrop({ src, alt, className = 'w-full h-full' }: SafeBackdropProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-neutral-900 via-neutral-800 to-stone-900`}
        aria-label={alt}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover`}
    />
  );
}
