import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  IcoSearch,
  IcoMessage,
  IcoHash,
  IcoUsers,
  IcoHome,
  IcoUser,
  IcoPhone,
  IcoVideo,
  IcoImage,
  IcoShield,
  IcoLogOut,
  IcoBell,
  IcoPlus,
  IcoLock,
  IcoClock,
  IcoX,
} from './Icons';

export default function CommandPalette({
  open,
  onClose,
  friends = [],
  rooms = [],
  groups = [],
  isAdmin = false,
  inConversation = false,
  activeChat = null,
  onGoTab,
  onOpenDm,
  onOpenRoom,
  onOpenGroup,
  onOpenCalls,
  onOpenCapsules,
  onOpenNotifications,
  onOpenTheme,
  onOpenNewRoom,
  onOpenNewGroup,
  onToggleViewOnce,
  onVoiceCall,
  onVideoCall,
  onOpenSafetyNumber,
  onOpenAdmin,
  onLogout,
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const items = useMemo(() => {
    const list = [];

    // Contextual conversation actions
    if (inConversation && activeChat) {
      list.push({
        id: 'act-voice',
        group: 'Current chat',
        label: 'Start voice call',
        sub: activeChat.type === 'dm' ? `Call @${activeChat.peer}` : 'Call friends in this room',
        Icon: IcoPhone,
        run: () => onVoiceCall?.(),
      });
      list.push({
        id: 'act-video',
        group: 'Current chat',
        label: 'Start video call',
        sub: activeChat.type === 'dm' ? `Video call @${activeChat.peer}` : 'Video call friends in this room',
        Icon: IcoVideo,
        run: () => onVideoCall?.(),
      });
      list.push({
        id: 'act-vo',
        group: 'Current chat',
        label: 'Toggle view once mode',
        sub: 'Next message, photo, video, or voice note expires after one view',
        Icon: IcoLock,
        run: () => onToggleViewOnce?.(),
      });
      if (activeChat.type === 'dm') {
        list.push({
          id: 'act-safety',
          group: 'Current chat',
          label: 'Verify safety number',
          sub: `Inspect SHA-256 fingerprint with @${activeChat.peer}`,
          Icon: IcoShield,
          run: () => onOpenSafetyNumber?.(),
        });
      }
    }

    // Quick Actions
    list.push(
      {
        id: 'act-theme',
        group: 'Quick actions',
        label: 'Chat theme & wallpaper',
        sub: 'Customise colours, patterns, or upload a custom image',
        Icon: IcoImage,
        run: () => onOpenTheme?.(),
      },
      {
        id: 'act-new-room',
        group: 'Quick actions',
        label: 'Create chatroom',
        sub: 'Open a public or code-gated private room',
        Icon: IcoPlus,
        run: () => onOpenNewRoom?.(),
      },
      {
        id: 'act-new-group',
        group: 'Quick actions',
        label: 'Create group chat',
        sub: 'Start a multi-friend conversation',
        Icon: IcoUsers,
        run: () => onOpenNewGroup?.(),
      },
      {
        id: 'act-notifs',
        group: 'Quick actions',
        label: 'Open notifications',
        sub: 'View likes, comments, friend requests, and login alerts',
        Icon: IcoBell,
        run: () => onOpenNotifications?.(),
      },
    );

    // Navigation
    list.push(
      { id: 'nav-home', group: 'Navigate', label: 'Home Feed', sub: 'Posts & highlights', Icon: IcoHome, run: () => onGoTab?.('home') },
      { id: 'nav-msgs', group: 'Navigate', label: 'Messages', sub: 'Direct messages & threads', Icon: IcoMessage, run: () => onGoTab?.('messages') },
      { id: 'nav-calls', group: 'Navigate', label: 'Call History', sub: 'Recent voice & video calls', Icon: IcoPhone, run: () => onOpenCalls?.() },
      { id: 'nav-capsules', group: 'Navigate', label: 'KRCC Capsules', sub: 'Time-lock notes & mutual reveal pacts', Icon: IcoClock, run: () => onOpenCapsules?.() },
      { id: 'nav-rooms', group: 'Navigate', label: 'Chatrooms', sub: 'Public & private encrypted rooms', Icon: IcoHash, run: () => onGoTab?.('rooms') },
      { id: 'nav-search', group: 'Navigate', label: 'Search People', sub: 'Find verified members', Icon: IcoSearch, run: () => onGoTab?.('search') },
      { id: 'nav-profile', group: 'Navigate', label: 'Profile & Settings', sub: 'Posts, 2FA, sessions & privacy', Icon: IcoUser, run: () => onGoTab?.('profile') },
    );

    if (isAdmin) {
      list.push({
        id: 'nav-admin',
        group: 'Navigate',
        label: 'Admin Control Centre',
        sub: 'Users, moderation & audit logs',
        Icon: IcoShield,
        run: () => onOpenAdmin?.(),
      });
    }

    // Friends / DMs
    for (const f of friends) {
      list.push({
        id: `dm-${f.username}`,
        group: 'Friends',
        label: f.name || f.username,
        sub: `@${f.username}${f.online ? ' · Online' : ''}`,
        Icon: IcoMessage,
        dot: Boolean(f.online),
        run: () => onOpenDm?.(f),
      });
    }

    // Rooms
    for (const r of rooms) {
      list.push({
        id: `room-${r.name}`,
        group: 'Rooms',
        label: `#${r.name}`,
        sub: r.isPrivate ? 'Private encrypted room' : 'Public chatroom',
        Icon: r.isPrivate ? IcoLock : IcoHash,
        run: () => onOpenRoom?.(r.name),
      });
    }

    // Group chats
    for (const g of groups) {
      list.push({
        id: `grp-${g.id}`,
        group: 'Groups',
        label: g.name,
        sub: `${(g.members || []).length} members`,
        Icon: IcoUsers,
        run: () => onOpenGroup?.(g),
      });
    }

    list.push({
      id: 'act-logout',
      group: 'Account',
      label: 'Log out',
      sub: 'Sign out from this browser',
      Icon: IcoLogOut,
      danger: true,
      run: () => onLogout?.(),
    });

    return list;
  }, [
    activeChat,
    friends,
    groups,
    inConversation,
    isAdmin,
    onGoTab,
    onLogout,
    onOpenAdmin,
    onOpenCalls,
    onOpenCapsules,
    onOpenDm,
    onOpenGroup,
    onOpenNewGroup,
    onOpenNewRoom,
    onOpenNotifications,
    onOpenRoom,
    onOpenSafetyNumber,
    onOpenTheme,
    onToggleViewOnce,
    onVideoCall,
    onVoiceCall,
    rooms,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items.filter((item) => {
      const hay = `${item.label} ${item.sub || ''} ${item.group}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const runItem = (item) => {
    if (!item) return;
    onClose();
    setTimeout(() => item.run(), 0);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[activeIndex]);
    }
  };

  let lastGroup = '';

  return (
    <div className="cmdk-backdrop" onClick={onClose}>
      <div className="cmdk-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Quick command palette">
        <div className="cmdk-input-row">
          <IcoSearch size={17} />
          <input
            ref={inputRef}
            className="cmdk-input"
            placeholder="Jump to a friend, room, capsule, or action…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button type="button" className="cmdk-esc" onClick={onClose} aria-label="Close command palette">
            <IcoX size={14} />
          </button>
        </div>

        <div className="cmdk-list" ref={listRef}>
          {filtered.length === 0 ? (
            <div className="cmdk-empty">No matching friends, rooms, or commands.</div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const Icon = item.Icon;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && <div className="cmdk-group-label">{item.group}</div>}
                  <button
                    type="button"
                    data-idx={idx}
                    className={`cmdk-item ${idx === activeIndex ? 'active' : ''} ${item.danger ? 'danger' : ''}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => runItem(item)}
                  >
                    <span className="cmdk-item-ico">
                      <Icon size={15} />
                      {item.dot && <span className="cmdk-online-dot" />}
                    </span>
                    <span className="cmdk-item-text">
                      <span className="cmdk-item-label">{item.label}</span>
                      {item.sub && <span className="cmdk-item-sub">{item.sub}</span>}
                    </span>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="cmdk-footer">
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
