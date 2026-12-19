import { useEffect, useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    const isAppleTouch = /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && 'ontouchend' in document);
    setIsIOS(isAppleTouch);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl font-bold transition-colors min-h-[40px] ${
          compact
            ? 'px-3.5 py-2 text-xs border border-[#f0dce4] bg-white text-[#84455e] hover:bg-[#fceaf0]'
            : 'px-4 py-2 text-sm bg-[#e7a1b9] text-white hover:bg-[#a65f7b]'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl font-bold transition-colors min-h-[40px] ${
          compact
            ? 'px-3.5 py-2 text-xs border border-[#f0dce4] bg-white text-[#84455e] hover:bg-[#fceaf0]'
            : 'px-4 py-2 text-sm border border-[#f0dce4] bg-white text-[#84455e] hover:bg-[#fceaf0]'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{isIOS ? 'Add to iPad' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#594650]/35 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="shelly-card w-full max-w-md p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              aria-label="Close guide"
              className="absolute right-4 top-4 w-9 h-9 rounded-xl flex items-center justify-center text-[#8c7380] hover:bg-[#fceaf0] hover:text-[#594650]"
            >
              <X className="w-4 h-4" />
            </button>
            <p className="text-xs font-bold tracking-wider uppercase text-[#a65f7b] mb-1">
              Shelly on Your Device
            </p>
            <h2 id="pwa-guide-title" className="shelly-display text-2xl font-semibold text-[#594650] mb-3">
              Install Shelly as an app
            </h2>
            <p className="text-sm text-[#8c7380] leading-relaxed mb-4">
              Your saved notes, flashcards, and study progress stay available offline. An internet connection is needed when uploading new files or generating fresh study materials with Shelly.
            </p>
            <ol className="space-y-3 text-sm text-[#594650] mb-5">
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-[#fceaf0] text-[#a65f7b] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  {isIOS ? (
                    <>
                      Tap the <Share className="inline w-4 h-4 text-[#a65f7b] -mt-0.5" /> <strong>Share</strong> button in Safari&apos;s toolbar.
                    </>
                  ) : (
                    <>Open your browser menu (or look for the install icon in the address bar).</>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-[#fceaf0] text-[#a65f7b] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Choose <strong>{isIOS ? 'Add to Home Screen' : 'Install Shelly'}</strong> and confirm.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#e7a1b9] text-white font-bold text-sm hover:bg-[#a65f7b] transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-[#e7c5d2] bg-[#fff3f6] px-4 py-2.5 text-xs font-bold text-[#84455e] shadow-md max-w-[92vw]"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-[#a65f7b]" />
      <span>Offline mode — saved notes and cards still work. Uploads and AI need internet.</span>
    </div>
  );
}
