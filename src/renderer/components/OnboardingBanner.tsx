import React from 'react';
import { AlertCircle, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { useAppStore } from '../store/app-store';

export const OnboardingBanner: React.FC = () => {
  const { copilotStatus, launchCopilotLogin, reconnectCopilot } = useAppStore();

  if (copilotStatus.authenticated || copilotStatus.connecting) return null;

  return (
    <div className="mx-4 mt-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        {copilotStatus.loginInProgress ? (
          <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
        ) : (
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
        )}
        <div className="text-[13px] text-ink">
          <span className="font-medium">
            {copilotStatus.loginInProgress
              ? 'Autorizzazione GitHub nel browser in corso...'
              : copilotStatus.installed
                ? 'Accesso a GitHub Copilot richiesto.'
                : 'GitHub Copilot CLI non rilevato.'}
          </span>{' '}
          <span className="text-ink-secondary">
            {copilotStatus.loginInProgress
              ? 'Completa l’accesso nella scheda del browser appena aperta: l’app si connetterà automaticamente.'
              : copilotStatus.installed
                ? 'Autorizza direttamente dal browser con il tuo account GitHub.'
                : copilotStatus.error}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {copilotStatus.loginInProgress && copilotStatus.loginUrl && (
          <a
            href={copilotStatus.loginUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[12.5px] font-medium transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Riapri nel browser
          </a>
        )}
        {copilotStatus.installed && !copilotStatus.loginInProgress && (
          <button
            onClick={() => launchCopilotLogin()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-[12.5px] font-medium transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Accedi dal browser
          </button>
        )}
        <button
          onClick={() => reconnectCopilot()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-ink text-[12.5px] font-medium transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Verifica connessione
        </button>
      </div>
    </div>
  );
};
