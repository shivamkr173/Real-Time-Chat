import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch } from './api';
import socket from './socket';

export const DEFAULT_BRANDING = {
  appName: 'KRCC Chat',
  shortName: 'KRCC',
  tagline: 'Private Real-Time Messaging',
  logoUrl: '',
  primaryColor: '#2dd4bf',
  accentColor: '#14b8a6',
  supportEmail: '',
};

export const BrandingContext = createContext({
  branding: DEFAULT_BRANDING,
  setBranding: () => {},
  refreshBranding: () => {},
});

function hexToRgb(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return '45, 212, 191';
  return `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}`;
}

export function applyBrandingToDom(b) {
  if (typeof document === 'undefined' || !b) return;
  const root = document.documentElement;
  const primary = /^#[0-9a-fA-F]{6}$/.test(b.primaryColor || '') ? b.primaryColor : DEFAULT_BRANDING.primaryColor;
  const accent = /^#[0-9a-fA-F]{6}$/.test(b.accentColor || '') ? b.accentColor : DEFAULT_BRANDING.accentColor;
  root.style.setProperty('--brand-primary', primary);
  root.style.setProperty('--brand-accent', accent);
  root.style.setProperty('--brand-primary-rgb', hexToRgb(primary));
  root.style.setProperty('--accent', primary);
  root.style.setProperty('--cyan', primary);
  if (b.appName) {
    document.title = b.tagline ? `${b.appName} — ${b.tagline}` : b.appName;
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && primary) {
    themeMeta.setAttribute('content', '#0e1014');
  }
}

export function BrandingProvider({ children }) {
  const [branding, setBrandingState] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem('krcc_branding') || 'null');
      if (cached && cached.appName) return { ...DEFAULT_BRANDING, ...cached };
    } catch {}
    return DEFAULT_BRANDING;
  });

  const applyAndSave = useCallback((next) => {
    const merged = { ...DEFAULT_BRANDING, ...(next || {}) };
    setBrandingState(merged);
    applyBrandingToDom(merged);
    try { localStorage.setItem('krcc_branding', JSON.stringify(merged)); } catch {}
  }, []);

  const refreshBranding = useCallback(() => {
    apiFetch('/api/branding')
      .then((res) => { if (res?.branding) applyAndSave(res.branding); })
      .catch(() => {});
  }, [applyAndSave]);

  useEffect(() => {
    applyBrandingToDom(DEFAULT_BRANDING);
    try {
      const cached = JSON.parse(localStorage.getItem('krcc_branding') || 'null');
      if (cached && cached.appName) applyBrandingToDom({ ...DEFAULT_BRANDING, ...cached });
    } catch {}
    refreshBranding();
    const off = socket.on('BRANDING_UPDATE', (d) => {
      if (d?.branding) applyAndSave(d.branding);
    });
    return () => off();
  }, [applyAndSave, refreshBranding]);

  return (
    <BrandingContext.Provider value={{ branding, setBranding: applyAndSave, refreshBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
