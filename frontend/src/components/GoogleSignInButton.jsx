import React, { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

export function GoogleSignInButton({ mode = 'signin', onSuccess, onError }) {
  const { authConfig, fetchAuthConfig, loginWithGoogle } = useAuthStore();
  const btnContainerRef = useRef(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [showConfigNotice, setShowConfigNotice] = useState(false);

  const clientId = authConfig?.googleClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID;

  useEffect(() => {
    fetchAuthConfig();
  }, [fetchAuthConfig]);

  useEffect(() => {
    if (!clientId) return;

    function renderGoogleButton() {
      if (!window.google?.accounts?.id || !btnContainerRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response) => {
          try {
            const user = await loginWithGoogle(response.credential);
            onSuccess?.(user);
          } catch (err) {
            onError?.(err.response?.data?.error || 'Google Sign-In failed.');
          }
        },
      });
      btnContainerRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(btnContainerRef.current, {
        theme: 'outline',
        size: 'large',
        width: btnContainerRef.current.offsetWidth || 360,
        text: mode === 'signup' ? 'signup_with' : 'signin_with',
        shape: 'rectangular',
      });
      setGsiReady(true);
    }

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return;
    }

    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      existingScript.addEventListener('load', renderGoogleButton);
      return () => existingScript.removeEventListener('load', renderGoogleButton);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
  }, [clientId, mode, loginWithGoogle, onSuccess, onError]);

  if (clientId) {
    return (
      <div className="w-full">
        <div ref={btnContainerRef} className="w-full flex justify-center min-h-[42px]" />
        {!gsiReady && (
          <div className="w-full py-2.5 px-4 rounded-lg border border-slate-200 bg-white text-slate-600 text-sm font-medium flex items-center justify-center gap-2.5">
            <GoogleLogo />
            <span>{mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setShowConfigNotice(true)}
        className="w-full py-2.5 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center justify-center gap-2.5 shadow-sm transition"
      >
        <GoogleLogo />
        <span>{mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}</span>
      </button>
      {showConfigNotice && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Google OAuth Client ID is not configured yet. Set{' '}
          <code className="font-mono">GOOGLE_CLIENT_ID</code> in your server environment variables
          to activate Google Sign-In.
        </p>
      )}
    </div>
  );
}
