import React from 'react';
import { AppLogo } from './AppLogo';
import { Composer } from './Composer';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Buongiorno';
  if (hour < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

export const EmptyState: React.FC = () => {
  return (
    <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-4 sm:px-6 pb-16 pt-8">
      <div className="w-full max-w-3xl flex flex-col items-center">
        <AppLogo size={46} className="mb-4 shadow-md rounded-[12px]" />

        <h1 className="font-serif text-[32px] font-normal tracking-tight text-ink text-center mb-2">
          {getGreeting()}, come posso aiutarti oggi?
        </h1>
        <p className="text-[14.5px] text-ink-muted text-center mb-7 max-w-lg">
          Chatta con GitHub Copilot CLI, scegli il modello migliore e genera documenti Word, Excel, PowerPoint, PDF o qualsiasi altro file.
        </p>

        {/* Centered Hero Composer */}
        <div className="w-full">
          <Composer embedded />
        </div>
      </div>
    </div>
  );
};
