import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAppStore } from '../store/app-store';
import type { PermissionRequestEvent } from '@shared/types';

export const PermissionCard: React.FC<{ request: PermissionRequestEvent }> = ({ request }) => {
  const respondPermission = useAppStore((s) => s.respondPermission);

  const allowOnce =
    request.options.find((o) => o.kind === 'allow_once') || request.options[0];
  const allowAlways = request.options.find((o) => o.kind === 'allow_always');
  const rejectOpt =
    request.options.find((o) => o.kind === 'reject_once') ||
    request.options.find((o) => o.kind === 'reject_always');

  return (
    <div className="rounded-2xl border border-amber-500/40 bg-surface p-4 shadow-card space-y-3">
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-ink">
            Richiesta di autorizzazione: {request.toolTitle}
          </div>
          <p className="text-[12.5px] text-ink-secondary mt-0.5">
            Copilot CLI desidera eseguire questo strumento nella sessione corrente.
          </p>
          {request.description && (
            <pre className="mt-2 p-2.5 rounded-lg bg-surface-muted border border-border text-[11.5px] font-mono text-ink-secondary overflow-x-auto max-h-32">
              {request.description}
            </pre>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pl-7">
        {allowOnce && (
          <button
            onClick={() => respondPermission(request.requestId, allowOnce.optionId, false)}
            className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[12.5px] font-medium transition-colors"
          >
            Consenti una volta
          </button>
        )}
        <button
          onClick={() =>
            respondPermission(
              request.requestId,
              (allowAlways || allowOnce)?.optionId ?? null,
              true
            )
          }
          className="px-3.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[12.5px] font-medium transition-colors"
        >
          Consenti sempre in questa chat
        </button>
        <button
          onClick={() => respondPermission(request.requestId, rejectOpt?.optionId ?? null, false)}
          className="px-3.5 py-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 text-[12.5px] font-medium transition-colors"
        >
          Rifiuta
        </button>
      </div>
    </div>
  );
};
