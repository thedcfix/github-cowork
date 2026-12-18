import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { useAppStore } from '../store/app-store';
import type { ElicitationRequestEvent } from '@shared/types';

export const ElicitationCard: React.FC<{ request: ElicitationRequestEvent }> = ({ request }) => {
  const respondElicitation = useAppStore((s) => s.respondElicitation);
  const props = request.requestedSchema?.properties || {};
  const entries = Object.entries(props);

  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const initial: Record<string, unknown> = {};
    for (const [k, def] of entries) {
      if (def.default !== undefined) initial[k] = def.default;
      else if (def.type === 'boolean') initial[k] = false;
      else if (def.oneOf?.[0]) initial[k] = def.oneOf[0].const;
      else if (def.enum?.[0]) initial[k] = def.enum[0];
      else initial[k] = '';
    }
    return initial;
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    respondElicitation(request.requestId, 'accept', values);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-accent/40 bg-surface p-4 shadow-card space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <HelpCircle className="w-5 h-5 text-accent shrink-0 mt-0.5" />
        <div className="text-[14px] font-medium text-ink">{request.message}</div>
      </div>

      <div className="space-y-3 pl-7">
        {entries.map(([key, def]) => (
          <div key={key} className="space-y-1">
            <label className="block text-[12.5px] font-medium text-ink">
              {def.title || key}
            </label>
            {def.description && <p className="text-[11.5px] text-ink-muted">{def.description}</p>}

            {def.oneOf ? (
              <select
                value={String(values[key] ?? '')}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-border bg-canvas text-[13px] text-ink"
              >
                {def.oneOf.map((opt) => (
                  <option key={opt.const} value={opt.const}>
                    {opt.title}
                  </option>
                ))}
              </select>
            ) : def.enum ? (
              <select
                value={String(values[key] ?? '')}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-border bg-canvas text-[13px] text-ink"
              >
                {def.enum.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : def.type === 'boolean' ? (
              <input
                type="checkbox"
                checked={Boolean(values[key])}
                onChange={(e) => setValues({ ...values, [key]: e.target.checked })}
                className="rounded border-border text-accent"
              />
            ) : (
              <input
                type="text"
                value={String(values[key] ?? '')}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-border bg-canvas text-[13px] text-ink"
              />
            )}
          </div>
        ))}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[12.5px] font-medium"
          >
            Invia risposta
          </button>
          <button
            type="button"
            onClick={() => respondElicitation(request.requestId, 'decline')}
            className="px-3.5 py-1.5 rounded-lg border border-border text-ink-secondary hover:bg-surface-hover text-[12.5px]"
          >
            Salta
          </button>
        </div>
      </div>
    </form>
  );
};
