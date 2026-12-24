import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { CharacterProfile, WoundStage } from '../../types/index.ts';
import { getCharacterAvatar } from '../../services/avatar.ts';
import { SafePortrait } from './AvatarFallback.tsx';

export const WOUND_LABELS: Record<WoundStage, string> = {
  healthy: 'Здоров',
  scratch: 'Царапина',
  wound: 'Ранение',
  severe: 'Тяжёлое',
};

interface NarrativeTextProps {
  text: string;
  characters: CharacterProfile[];
  highlightNames: boolean;
  showPortraits: boolean;
  onInspectCharacter?: (character: CharacterProfile) => void;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function NarrativeText({
  text,
  characters,
  highlightNames,
  showPortraits,
  onInspectCharacter,
}: NarrativeTextProps) {
  const [hoveredChar, setHoveredChar] = useState<CharacterProfile | null>(null);
  const [pinnedCharId, setPinnedCharId] = useState<string | null>(null);

  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);

  const renderParagraph = (paragraph: string, pIndex: number): ReactNode => {
    if (!highlightNames || characters.length === 0) {
      return paragraph.split('\n').map((line, lIdx) => (
        <span key={`${pIndex}_${lIdx}`}>
          {lIdx > 0 && <br />}
          {line}
        </span>
      ));
    }

    const sortedChars = [...characters]
      .filter((c) => c.name.trim().length >= 3)
      .sort((a, b) => b.name.length - a.name.length);

    if (sortedChars.length === 0) return paragraph;

    const pattern = new RegExp(`(${sortedChars.map((c) => escapeRegex(c.name)).join('|')})`, 'g');
    const parts = paragraph.split(pattern);

    return parts.map((part, idx) => {
      const matched = sortedChars.find((c) => c.name === part);
      if (!matched) {
        return <span key={`${pIndex}_${idx}`}>{part}</span>;
      }

      return (
        <button
          key={`${pIndex}_${idx}`}
          type="button"
          onClick={() => {
            if (pinnedCharId === matched.id) {
              setPinnedCharId(null);
              setHoveredChar(null);
            } else {
              setPinnedCharId(matched.id);
              setHoveredChar(matched);
            }
            onInspectCharacter?.(matched);
          }}
          onMouseEnter={() => {
            if (!pinnedCharId) setHoveredChar(matched);
          }}
          onMouseLeave={() => {
            if (!pinnedCharId) setHoveredChar(null);
          }}
          onFocus={() => {
            if (!pinnedCharId) setHoveredChar(matched);
          }}
          className={`inline text-left ${matched.isPlayer ? 'char-mention-player' : 'char-mention-npc'}`}
        >
          {part}
        </button>
      );
    });
  };

  return (
    <div className="relative space-y-4">
      {paragraphs.map((paragraph, idx) => (
        <p key={idx} className="leading-[1.72] text-primary">
          {renderParagraph(paragraph, idx)}
        </p>
      ))}

      {hoveredChar && (
        <div
          className="mt-3 p-4 rounded-xl bg-elevated border border-strong flex items-start gap-3.5 max-w-md"
          role="dialog"
          aria-label={`Карточка персонажа ${hoveredChar.name}`}
        >
          {showPortraits && (
            <SafePortrait
              src={getCharacterAvatar(hoveredChar)}
              alt={hoveredChar.name}
              name={hoveredChar.name}
              className="w-12 h-12"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary truncate">{hoveredChar.name}</p>
                <p className="text-xs text-muted">
                  {hoveredChar.isPlayer ? 'Игрок' : 'Персонаж мира'}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {WOUND_LABELS[hoveredChar.wound]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPinnedCharId(null);
                  setHoveredChar(null);
                }}
                className="p-1 rounded-md text-muted hover:text-primary hover:bg-theme-hover transition-colors"
                aria-label="Закрыть карточку"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-secondary leading-relaxed">{hoveredChar.title}</p>
            {hoveredChar.relationship && (
              <p className="mt-1 text-xs text-accent">{hoveredChar.relationship}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
