import {
  Check,
  Coins,
  Crosshair,
  Droplet,
  Flame,
  Heart,
  Loader2,
  Shield,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { GmBalanceReview } from '../../types/index.ts';
import { CUSTOM_PARAM_STATUS_META } from '../../services/worldParamReview.ts';

export function ResourceGlyph({
  iconId,
  className = 'w-3.5 h-3.5',
}: {
  iconId?: string;
  className?: string;
}) {
  switch (iconId) {
    case 'heart':
      return <Heart className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'droplet':
      return <Droplet className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'crosshair':
      return <Crosshair className={className} />;
    case 'coins':
      return <Coins className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return null;
  }
}

interface GmReviewControlProps {
  review?: GmBalanceReview;
  reviewing: boolean;
  disabled?: boolean;
  onReview: () => void;
  onAcceptSuggestion?: () => void;
}

export function GmReviewControl({
  review,
  reviewing,
  disabled,
  onReview,
  onAcceptSuggestion,
}: GmReviewControlProps) {
  const status = review?.status ?? 'unverified';
  const meta = CUSTOM_PARAM_STATUS_META[status];
  const hasSuggestion =
    review?.status === 'adjusted' &&
    Boolean(
      review.suggestedName ||
        review.suggestedDescription ||
        review.suggestedModifier !== undefined ||
        review.suggestedCost !== undefined,
    );

  return (
    <div className="p-3 rounded-xl bg-surface border border-hairline space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={disabled || reviewing}
          onClick={onReview}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary disabled:opacity-50"
        >
          {reviewing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-accent" />
          )}
          {reviewing ? 'Проверяем…' : 'Проверить у Ведущего'}
        </button>

        {review && (
          <span className={`px-2 py-0.5 text-[10px] font-medium rounded border ${meta.badgeClass}`}>
            {meta.label}
          </span>
        )}
      </div>

      {review?.reason && (
        <p className="text-[11px] text-secondary leading-relaxed">
          <strong className="text-primary font-medium">Комментарий:</strong> {review.reason}
        </p>
      )}

      {hasSuggestion && review && (
        <div className="p-2.5 rounded-lg bg-warn-soft/50 border border-[var(--warn)]/40 space-y-1.5 text-[11px]">
          <p className="font-semibold text-warn">Предложение Ведущего для баланса</p>
          {review.suggestedName && (
            <p className="text-primary">
              <span className="text-muted">Название:</span> {review.suggestedName}
            </p>
          )}
          {review.suggestedDescription && (
            <p className="text-secondary">
              <span className="text-muted">Описание:</span> {review.suggestedDescription}
            </p>
          )}
          {review.suggestedCost !== undefined && (
            <p className="text-accent">
              <span className="text-muted">Цена / лимит:</span> {review.suggestedCost || 'без цены'}
            </p>
          )}
          {review.suggestedModifier !== undefined && (
            <p className="text-accent">
              <span className="text-muted">Модификатор:</span>{' '}
              {review.suggestedModifier || 'без модификатора'}
            </p>
          )}
          {onAcceptSuggestion && (
            <button
              type="button"
              onClick={onAcceptSuggestion}
              className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-accent text-xs font-medium"
            >
              <Check className="w-3 h-3" />
              Принять правку Ведущего
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function GmReviewBadge({ review }: { review?: GmBalanceReview }) {
  if (!review) return null;
  const meta = CUSTOM_PARAM_STATUS_META[review.status];
  return (
    <span
      title={review.reason}
      className={`px-1.5 py-0.5 text-[10px] rounded border whitespace-nowrap shrink-0 ${meta.badgeClass}`}
    >
      {meta.label}
    </span>
  );
}
