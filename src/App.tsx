import { useEffect, useState } from 'react';
import { Icon } from './components/Icons';
import { SettingsPanel } from './components/SettingsPanel';
import { QuickRecorder } from './components/QuickRecorder';

export default function App() {
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  const [shortcut, setShortcut] = useState('');

  useEffect(() => {
    if (!api?.getSettings) return;
    let active = true;
    api
      .getSettings()
      .then((next) => {
        if (active && next?.shortcutLabel) setShortcut(next.shortcutLabel);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  return (
    <div className="app-page">
      <header className="app-top">
        <span className="app-brand">
          <span
            className="app-mark"
            role="button"
            tabIndex={0}
            aria-label="OpenWisper"
            onClick={() => window.dispatchEvent(new Event('openwisper:logoTap'))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                window.dispatchEvent(new Event('openwisper:logoTap'));
              }
            }}
          >
            <Icon name="audio" size={16} />
          </span>
          OpenWisper
        </span>
        {api?.isDesktop && shortcut && <span className="app-shortcut">{shortcut}</span>}
      </header>
      <SettingsPanel />
      {!api?.isDesktop && <QuickRecorder />}
    </div>
  );
}
