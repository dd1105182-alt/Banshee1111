import { useState } from 'react';
import { Check, Code2, Loader2, RotateCcw, Send, X } from 'lucide-react';
import type { ApiSettings, Campaign } from '../types/index.ts';
import {
  approvePendingBatch,
  rejectPendingBatch,
  rollbackLastGmMutation,
} from '../services/mutationEngine.ts';
import { runGmChatReply } from '../services/pipeline.ts';

interface GmChatViewProps {
  campaign: Campaign;
  apiSettings: ApiSettings;
  onUpdateApiSettings: (next: ApiSettings) => void;
  onUpdateCampaign: (next: Campaign) => void;
  onBackToTable: () => void;
}

const QUICK_PROMPTS = [
  'Напомни, кто сейчас находится в сцене и чего хочет.',
  'Добавь в план сцен более неспешный темп и больше деталей быта.',
  'Какие тайны этого мира ещё не раскрыты?',
];

export function GmChatView({
  campaign,
  apiSettings,
  onUpdateApiSettings,
  onUpdateCampaign,
  onBackToTable,
}: GmChatViewProps) {
  const [input, setInput] = useState('');
  const [includeTurns, setIncludeTurns] = useState(true);
  const [sending, setSending] = useState(false);
  const [rawOpenId, setRawOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pendingBatches = campaign.gmPendingBatches ?? [];

  const activeGmProfile =
    apiSettings.useCustomGmProfile
      ? apiSettings.profiles.find((p) => p.id === apiSettings.gmProfileId)
      : apiSettings.profiles.find((p) => p.id === apiSettings.activeProfileId);

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    const userMsg = {
      id: `gmu_${Date.now()}`,
      role: 'user' as const,
      text,
      timestamp: new Date().toISOString(),
      includedTurns: includeTurns,
    };

    const withUser: Campaign = {
      ...campaign,
      gmChat: [...campaign.gmChat, userMsg],
    };
    onUpdateCampaign(withUser);
    if (!overrideText) setInput('');
    setNotice(null);
    setSending(true);

    try {
      const reply = await runGmChatReply(withUser, apiSettings, text, includeTurns);
      onUpdateCampaign({
        ...reply.updatedCampaign,
        gmChat: [
          ...reply.updatedCampaign.gmChat,
          {
            id: `gma_${Date.now()}`,
            role: 'assistant',
            text: reply.mutationNotice ? `${reply.text}\n\n[${reply.mutationNotice}]` : reply.text,
            timestamp: new Date().toISOString(),
            rawResponse: reply.rawResponse,
          },
        ],
      });
      if (reply.mutationNotice) {
        setNotice(reply.mutationNotice);
      }
    } finally {
      setSending(false);
    }
  };

  const handleRollback = () => {
    const res = rollbackLastGmMutation(campaign);
    if (res.ok) {
      onUpdateCampaign(res.updated);
    }
    setNotice(res.message);
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 h-full flex flex-col gap-6 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-hairline pb-4 shrink-0">
        <div className="space-y-1.5">
          <h1 className="font-display text-3xl font-semibold text-primary">Чат с Ведущим</h1>
          <p className="text-xs text-secondary">
            Разговор вне сцены: вопросы по миру, правка памяти и поручения. Активна:{' '}
            <span className="font-mono-data text-primary">{activeGmProfile?.modelId ?? 'заглушка'}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-muted" htmlFor="gm-inline-profile">
              Профиль модели:
            </label>
            <select
              id="gm-inline-profile"
              value={apiSettings.useCustomGmProfile ? apiSettings.gmProfileId : '__same__'}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__same__') {
                  onUpdateApiSettings({ ...apiSettings, useCustomGmProfile: false });
                } else {
                  onUpdateApiSettings({
                    ...apiSettings,
                    useCustomGmProfile: true,
                    gmProfileId: val,
                  });
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-surface border border-hairline text-primary text-xs focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="__same__">Та же, что в игре (по умолчанию)</option>
              {apiSettings.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.modelId}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          {campaign.gmLastSnapshot && (
            <button
              type="button"
              onClick={handleRollback}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Откатить правки
            </button>
          )}
          <button
            type="button"
            onClick={onBackToTable}
            className="px-4 py-1.5 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-primary whitespace-nowrap"
          >
            К столу
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-lg bg-accent-soft border border-hairline text-xs text-primary flex items-center justify-between gap-2 shrink-0">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-muted hover:text-primary shrink-0"
            aria-label="Скрыть уведомление"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-4 pr-1">
        {campaign.gmChat.map((msg) => (
          <div
            key={msg.id}
            className={`p-4 rounded-xl border ${
              msg.role === 'user'
                ? 'bg-elevated border-hairline ml-8'
                : 'bg-surface border-hairline mr-8'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-medium text-muted">
                {msg.role === 'user' ? 'Вы' : 'Ведущий'}
                {msg.includedTurns ? ' · с контекстом ходов' : ''}
              </span>
              {msg.rawResponse && (
                <button
                  type="button"
                  onClick={() => setRawOpenId((id) => (id === msg.id ? null : msg.id))}
                  className="text-muted hover:text-primary p-1"
                  title="Сырой ответ"
                >
                  <Code2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">{msg.text}</p>
            {rawOpenId === msg.id && msg.rawResponse && (
              <pre className="mt-3 p-3 rounded-lg bg-canvas text-xs font-mono-data text-secondary overflow-x-auto">
                {msg.rawResponse}
              </pre>
            )}
          </div>
        ))}
        {sending && (
          <div className="inline-flex items-center gap-2 text-xs text-secondary px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
            Ведущий готовит ответ…
          </div>
        )}
      </div>

      {pendingBatches.length > 0 && (
        <div className="space-y-2 max-h-44 overflow-y-auto shrink-0">
          {pendingBatches.map((batch) => (
            <div
              key={batch.id}
              className="p-3 rounded-xl bg-surface border border-[var(--accent)] space-y-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-primary">
                    Ожидают подтверждения ({batch.operations.length}) · {batch.reason}
                  </p>
                  <p className="text-[11px] text-muted">
                    {batch.source === 'gm-chat' ? 'Чат с Ведущим' : `Ход ${batch.turnNumber}`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCampaign(approvePendingBatch(campaign, batch.id));
                      setNotice(`Применено операций: ${batch.operations.length}.`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent text-xs font-medium"
                  >
                    <Check className="w-3 h-3" />
                    Применить
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCampaign(rejectPendingBatch(campaign, batch.id));
                      setNotice('Пакет правок Ведущего отклонён.');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-hairline bg-elevated hover:bg-theme-hover text-secondary hover:text-primary"
                  >
                    <X className="w-3 h-3" />
                    Отклонить
                  </button>
                </div>
              </div>
              <ul className="space-y-0.5 text-[11px] text-secondary">
                {batch.operations.slice(0, 5).map((op) => (
                  <li key={op.id} className="truncate">
                    <span className="font-mono-data text-accent">{op.type}</span> · {op.target}: {op.summary}
                  </li>
                ))}
                {batch.operations.length > 5 && (
                  <li className="text-muted">…и ещё {batch.operations.length - 5}</li>
                )}
              </ul>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3 border-t border-hairline pt-4 shrink-0">
        <div className="flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void handleSend(q)}
              className="px-3 py-1.5 text-xs rounded-lg border border-hairline bg-surface hover:bg-theme-hover text-secondary hover:text-primary transition-colors text-left"
            >
              {q}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={includeTurns}
            onChange={(e) => setIncludeTurns(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          Отправлять ходы (прикрепить последние 5 реплик кампании)
        </label>

        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Вопрос по миру, правка памяти или поручение…"
            className="flex-1 px-3.5 py-2.5 text-sm rounded-xl bg-surface border border-hairline text-primary focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-xl bg-accent disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            Отправить
          </button>
        </div>
      </div>
    </div>
  );
}
