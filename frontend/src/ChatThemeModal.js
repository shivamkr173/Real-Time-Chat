import React, { useRef, useState } from 'react';
import { IcoX, IcoImage, IcoTrash, IcoCheck } from './Icons';

export const CHAT_THEMES = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    description: 'Classic dark slate',
    background: '#0e1014',
    accent: '#10b981',
    preview: 'linear-gradient(145deg, #0e1014 0%, #151921 100%)',
  },
  {
    id: 'emerald',
    name: 'Midnight Emerald',
    description: 'Deep forest emerald glow',
    background:
      'radial-gradient(circle at 18% 12%, rgba(16, 185, 129, 0.22), transparent 52%), radial-gradient(circle at 86% 88%, rgba(5, 150, 105, 0.16), transparent 50%), #091210',
    accent: '#34d399',
    preview: 'linear-gradient(145deg, #082019 0%, #091210 55%, #0c2c22 100%)',
  },
  {
    id: 'ocean',
    name: 'Deep Ocean',
    description: 'Calm sapphire depths',
    background:
      'radial-gradient(circle at 20% 20%, rgba(14, 165, 233, 0.20), transparent 55%), radial-gradient(circle at 80% 80%, rgba(37, 99, 235, 0.18), transparent 52%), #080f1a',
    accent: '#38bdf8',
    preview: 'linear-gradient(145deg, #0a1f38 0%, #080f1a 55%, #0c2544 100%)',
  },
  {
    id: 'aurora',
    name: 'Aurora Dusk',
    description: 'Teal and violet twilight',
    background:
      'radial-gradient(circle at 12% 18%, rgba(99, 102, 241, 0.22), transparent 50%), radial-gradient(circle at 84% 76%, rgba(20, 184, 166, 0.18), transparent 50%), #0d0c18',
    accent: '#818cf8',
    preview: 'linear-gradient(145deg, #1b1736 0%, #0d0c18 55%, #0f2c2a 100%)',
  },
  {
    id: 'graphite',
    name: 'Warm Graphite',
    description: 'Soft charcoal with amber tint',
    background:
      'radial-gradient(circle at 85% 15%, rgba(245, 158, 11, 0.14), transparent 50%), radial-gradient(circle at 15% 85%, rgba(120, 113, 108, 0.16), transparent 50%), #141312',
    accent: '#f59e0b',
    preview: 'linear-gradient(145deg, #211d18 0%, #141312 60%, #2a241d 100%)',
  },
  {
    id: 'starlight',
    name: 'Starlight Grid',
    description: 'Subtle geometric dot matrix',
    background:
      'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px), linear-gradient(180deg, #0d1118 0%, #0a0d12 100%)',
    backgroundSize: '22px 22px, 100% 100%',
    accent: '#2dd4bf',
    preview:
      'radial-gradient(rgba(148, 163, 184, 0.35) 1px, transparent 1px), linear-gradient(145deg, #111827 0%, #0b0f17 100%)',
  },
];

export function loadChatThemePrefs() {
  try {
    const themeId = localStorage.getItem('krcc_chat_theme') || 'obsidian';
    const wallpaperImg = localStorage.getItem('krcc_chat_wallpaper_img') || '';
    const rawDim = Number(localStorage.getItem('krcc_chat_wallpaper_dim'));
    const dim = Number.isFinite(rawDim) && rawDim >= 0.15 && rawDim <= 0.9 ? rawDim : 0.55;
    return { themeId, wallpaperImg, dim };
  } catch {
    return { themeId: 'obsidian', wallpaperImg: '', dim: 0.55 };
  }
}

export function getChatBackgroundStyle(prefs) {
  const { themeId, wallpaperImg, dim } = prefs || {};
  if (wallpaperImg) {
    const alpha = Math.max(0.15, Math.min(0.9, Number(dim) || 0.55));
    return {
      backgroundImage: `linear-gradient(rgba(8, 10, 14, ${alpha}), rgba(8, 10, 14, ${alpha})), url("${wallpaperImg}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    };
  }
  const preset = CHAT_THEMES.find((t) => t.id === themeId) || CHAT_THEMES[0];
  return {
    background: preset.background,
    ...(preset.backgroundSize ? { backgroundSize: preset.backgroundSize } : {}),
  };
}

export default function ChatThemeModal({ prefs, onSave, onClose, showToast }) {
  const fileRef = useRef(null);
  const [error, setError] = useState('');
  const currentThemeId = prefs?.themeId || 'obsidian';
  const wallpaperImg = prefs?.wallpaperImg || '';
  const dim = Number.isFinite(Number(prefs?.dim)) ? Number(prefs.dim) : 0.55;

  const updatePrefs = (patch) => {
    const next = { themeId: currentThemeId, wallpaperImg, dim, ...patch };
    try {
      localStorage.setItem('krcc_chat_theme', next.themeId || 'obsidian');
      if (next.wallpaperImg) {
        localStorage.setItem('krcc_chat_wallpaper_img', next.wallpaperImg);
      } else {
        localStorage.removeItem('krcc_chat_wallpaper_img');
      }
      localStorage.setItem('krcc_chat_wallpaper_dim', String(next.dim));
      setError('');
      onSave(next);
    } catch {
      setError('This wallpaper image is too large to save in your browser storage. Please choose a smaller image.');
    }
  };

  const handleUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Image is too large. Please pick a wallpaper under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl) {
        updatePrefs({ wallpaperImg: dataUrl });
        showToast?.('Custom chat wallpaper applied');
      }
    };
    reader.onerror = () => setError('Could not read the selected image.');
    reader.readAsDataURL(file);
  };

  const handleReset = () => {
    updatePrefs({ themeId: 'obsidian', wallpaperImg: '', dim: 0.55 });
    showToast?.('Chat theme reset to Obsidian');
  };

  return (
    <div className="ct-backdrop" onClick={onClose}>
      <div className="ct-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chat theme and wallpaper">
        <div className="ct-header">
          <div>
            <h3>Chat Theme &amp; Wallpaper</h3>
            <p>Customise how your chats and rooms look on this device.</p>
          </div>
          <button type="button" className="ct-close" onClick={onClose} aria-label="Close theme picker">
            <IcoX size={16} />
          </button>
        </div>

        <div className="ct-preview" style={getChatBackgroundStyle({ themeId: currentThemeId, wallpaperImg, dim })}>
          <div className="ct-bubble other">Hey — loving the new wallpaper!</div>
          <div
            className="ct-bubble me"
            style={{
              background: (CHAT_THEMES.find((t) => t.id === currentThemeId)?.accent || '#10b981'),
            }}
          >
            Matches my mood perfectly.
          </div>
        </div>

        <div className="ct-section-label">Preset themes</div>
        <div className="ct-grid">
          {CHAT_THEMES.map((theme) => {
            const active = !wallpaperImg && currentThemeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                className={`ct-swatch ${active ? 'active' : ''}`}
                onClick={() => {
                  updatePrefs({ themeId: theme.id, wallpaperImg: '' });
                  showToast?.(`Theme set to ${theme.name}`);
                }}
              >
                <span className="ct-swatch-bg" style={{ background: theme.preview, backgroundSize: theme.id === 'starlight' ? '14px 14px, 100% 100%' : undefined }}>
                  {active && (
                    <span className="ct-swatch-check">
                      <IcoCheck size={13} />
                    </span>
                  )}
                </span>
                <span className="ct-swatch-name">{theme.name}</span>
              </button>
            );
          })}
        </div>

        <div className="ct-section-label">Custom wallpaper</div>
        <div className="ct-upload-row">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleUpload}
          />
          <button type="button" className="ct-upload-btn" onClick={() => fileRef.current?.click()}>
            <IcoImage size={15} />
            <span>{wallpaperImg ? 'Change wallpaper image' : 'Upload wallpaper image'}</span>
          </button>
          {wallpaperImg && (
            <button
              type="button"
              className="ct-remove-btn"
              onClick={() => {
                updatePrefs({ wallpaperImg: '' });
                showToast?.('Custom wallpaper removed');
              }}
              title="Remove custom wallpaper"
            >
              <IcoTrash size={14} />
              <span>Remove</span>
            </button>
          )}
        </div>

        {wallpaperImg && (
          <div className="ct-dim-row">
            <label htmlFor="ct-dim-slider">
              Wallpaper dim overlay <span>{Math.round(dim * 100)}%</span>
            </label>
            <input
              id="ct-dim-slider"
              type="range"
              min="0.15"
              max="0.9"
              step="0.05"
              value={dim}
              onChange={(e) => updatePrefs({ dim: Number(e.target.value) })}
            />
          </div>
        )}

        {error && <div className="ct-error">{error}</div>}

        <div className="ct-footer">
          <button type="button" className="ct-reset-btn" onClick={handleReset}>
            Reset default
          </button>
          <button type="button" className="ct-done-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
