import React, { useEffect } from 'react';
import { useAppStore } from './store/app-store';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OnboardingBanner } from './components/OnboardingBanner';
import { ChatView } from './components/ChatView';
import { Composer } from './components/Composer';
import { ArtifactPanel } from './components/ArtifactPanel';
import { SettingsModal } from './components/SettingsModal';

export const App: React.FC = () => {
  const init = useAppStore((s) => s.init);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const hasMessages = useAppStore((s) => s.messages.length > 0);

  useEffect(() => {
    init();
  }, [init]);

  // Global keyboard shortcuts (Ctrl+N, Ctrl+B, Ctrl+K, Ctrl+Shift+D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'n' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        useAppStore.getState().startNewChat();
      } else if (key === 'b' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        const st = useAppStore.getState();
        st.setSidebarOpen(!st.sidebarOpen);
      } else if (key === 'k' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        const st = useAppStore.getState();
        if (!st.sidebarOpen) st.setSidebarOpen(true);
        setTimeout(() => window.dispatchEvent(new CustomEvent('copilot-focus-search')), 20);
      } else if (key === 'd' && e.shiftKey && !e.altKey) {
        e.preventDefault();
        useAppStore.getState().toggleArtifactPanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-screen w-screen flex bg-canvas text-ink overflow-hidden">
      {sidebarOpen && <Sidebar />}

      <div className="flex-1 min-w-0 flex flex-col h-full">
        <TopBar />
        <OnboardingBanner />
        <ChatView />
        {hasMessages && <Composer />}
      </div>

      <ArtifactPanel />
      <SettingsModal />
    </div>
  );
};

export default App;
