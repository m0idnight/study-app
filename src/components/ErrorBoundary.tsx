import { Component, type ReactNode } from 'react';
import { ShellyShellSvg } from './ShellyPrimitives';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Shelly ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#fff9fa]">
          <div className="shelly-card max-w-md w-full p-8 text-center space-y-4">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-[#fceaf0] flex items-center justify-center">
              <ShellyShellSvg className="w-11 h-11" />
            </div>
            <h1 className="shelly-display text-2xl font-semibold text-[#594650]">
              Shelly needs a quick refresh
            </h1>
            <p className="text-sm text-[#8c7380] leading-relaxed">
              Something interrupted this page. Your saved study sets are safe.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-6 rounded-xl bg-[#a65f7b] text-white text-sm font-bold hover:bg-[#84455e]"
            >
              Reload Shelly
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
