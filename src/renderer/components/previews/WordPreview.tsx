import React from 'react';

export const WordPreview: React.FC<{ html: string }> = ({ html }) => {
  return (
    <div className="h-full overflow-y-auto p-4 bg-surface-muted/60">
      <div
        className="word-paper max-w-[740px] mx-auto"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
};
