// PWA installation + Web Push subscription helpers
import { apiFetch } from './api';

let deferredInstallPrompt = null;
const installListeners = new Set();

function notifyInstallListeners() {
  const ready = Boolean(deferredInstallPrompt);
  installListeners.forEach((cb) => {
    try { cb(ready); } catch {}
  });
}

export function initPwa() {
  if (typeof window === 'undefined') return;
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    notifyInstallListeners();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyInstallListeners();
  });
}

export function canPromptInstall() {
  return Boolean(deferredInstallPrompt);
}

export function onInstallAvailability(cb) {
  installListeners.add(cb);
  return () => installListeners.delete(cb);
}

export async function promptInstallApp() {
  if (!deferredInstallPrompt) return { outcome: 'unavailable' };
  deferredInstallPrompt.prompt();
  const res = await deferredInstallPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferredInstallPrompt = null;
  notifyInstallListeners();
  return res;
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true;
}

export function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getCurrentPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeWebPush(token) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('This browser does not support Web Push notifications. On iPhone, add this app to your Home Screen first.');
  }
  const cfg = await apiFetch('/api/push/config');
  if (!cfg?.enabled || !cfg?.publicKey) {
    throw new Error('Web Push is not enabled on the server yet. Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Render environment variables.');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Notification permission was declined in your browser.');
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.publicKey),
    });
  }
  await apiFetch('/api/push/subscribe', {
    method: 'POST',
    token,
    body: { subscription: sub.toJSON() },
  });
  return sub;
}

export async function unsubscribeWebPush(token) {
  const sub = await getCurrentPushSubscription();
  const endpoint = sub?.endpoint || null;
  if (sub) {
    await sub.unsubscribe().catch(() => {});
  }
  await apiFetch('/api/push/unsubscribe', {
    method: 'POST',
    token,
    body: { endpoint },
  }).catch(() => {});
  return true;
}
