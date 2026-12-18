import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { useAppStore } from '../store/app-store';
import { EmptyState } from './EmptyState';
import { MessageBubble } from './MessageBubble';
import { PermissionCard } from './PermissionCard';
import { ElicitationCard } from './ElicitationCard';

const BOTTOM_THRESHOLD_PX = 12;

export const ChatView: React.FC = () => {
  const {
    messages,
    activeChatId,
    streamingByChat,
    pendingPermissions,
    pendingElicitations
  } = useAppStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const autoScrollEnabledRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollRef = useRef(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const isStreaming = Boolean(activeChatId && streamingByChat[activeChatId]);

  const chatPermissions = pendingPermissions.filter((p) => !activeChatId || p.chatId === activeChatId);
  const chatElicitations = pendingElicitations.filter((e) => !activeChatId || e.chatId === activeChatId);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = containerRef.current;
    if (!el) return;
    const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
    if (Math.abs(el.scrollTop - targetTop) <= 1) {
      lastScrollTopRef.current = el.scrollTop;
      return;
    }
    programmaticScrollRef.current = true;
    if (smooth) {
      el.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      el.scrollTop = targetTop;
      lastScrollTopRef.current = el.scrollTop;
      requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });
    }
  }, []);

  // Re-engage autoscroll when switching chats
  useEffect(() => {
    autoScrollEnabledRef.current = true;
    setShowScrollToBottom(false);
    scrollToBottom(false);
  }, [activeChatId, scrollToBottom]);

  // Follow new content only while autoscroll is engaged
  useEffect(() => {
    if (!autoScrollEnabledRef.current) return;
    scrollToBottom(false);
  }, [messages, chatPermissions.length, chatElicitations.length, scrollToBottom]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY < 0) {
      const el = containerRef.current;
      if (el && el.scrollHeight > el.clientHeight) {
        programmaticScrollRef.current = false;
        autoScrollEnabledRef.current = false;
        setShowScrollToBottom(true);
      }
    }
  }, []);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    const currentTop = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const isAtBottom = distanceFromBottom <= BOTTOM_THRESHOLD_PX;

    if (programmaticScrollRef.current) {
      lastScrollTopRef.current = currentTop;
      if (isAtBottom) {
        programmaticScrollRef.current = false;
      }
      return;
    }

    // Break autoscroll only when the user scrolls upward
    if (currentTop < lastScrollTopRef.current - 2 && !isAtBottom) {
      autoScrollEnabledRef.current = false;
      setShowScrollToBottom(true);
    } else if (isAtBottom) {
      // Resume autoscroll once the user scrolls all the way back to the bottom
      autoScrollEnabledRef.current = true;
      setShowScrollToBottom(false);
    }

    lastScrollTopRef.current = currentTop;
  }, []);

  const handleJumpToBottom = useCallback(() => {
    autoScrollEnabledRef.current = true;
    setShowScrollToBottom(false);
    scrollToBottom(true);
  }, [scrollToBottom]);

  if (messages.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-6"
      >
        <div className="max-w-3xl mx-auto space-y-6 pb-4">
          {messages.map((msg, idx) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isStreaming={isStreaming && idx === messages.length - 1 && msg.role === 'assistant'}
            />
          ))}

          {chatPermissions.map((req) => (
            <PermissionCard key={req.requestId} request={req} />
          ))}

          {chatElicitations.map((req) => (
            <ElicitationCard key={req.requestId} request={req} />
          ))}
        </div>
      </div>

      {showScrollToBottom && (
        <button
          type="button"
          onClick={handleJumpToBottom}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface/95 hover:bg-surface-hover border border-border shadow-md text-[12px] font-medium text-ink-secondary hover:text-ink transition-colors backdrop-blur-sm"
          title="Torna in fondo e riprendi lo scorrimento automatico"
        >
          <ArrowDown className="w-3.5 h-3.5" />
          <span>Torna in fondo</span>
        </button>
      )}
    </div>
  );
};
