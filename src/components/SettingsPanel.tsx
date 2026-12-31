import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { clearHistory, loadHistory, onLocalHistoryChange } from '../lib/history';
import { APP_VERSION, checkForUpdates, openUpdatePage } from '../lib/updates';
import {
  GROQ_CONSOLE_URL,
  cleanGroqKey,
  readLocalGroqKey,
  verifyGroqKey,
  writeLocalGroqKey,
} from '../lib/groq';

const AUTO_KEY = 'openwisper.autoUpdate.v1';

function readAuto(): boolean {
  try {
    const stored = window.localStorage.getItem(AUTO_KEY);
    return stored === null ? true : stored === '1';
  } catch {
    return true;
  }
}

function writeAuto(next: boolean): void {
  try {
    window.localStorage.setItem(AUTO_KEY, next ? '1' : '0');
  } catch {
    // Local storage is optional.
  }
}

export function SettingsPanel() {
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  const [desktop, setDesktop] = useState<DesktopSettings | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [autoUpdate, setAutoUpdate] = useState<boolean>(readAuto);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bubbleState, setBubbleState] = useState<BubbleState | null>(null);
  const [bubbleBusy, setBubbleBusy] = useState(false);
  const [browserKey, setBrowserKey] = useState<string>(readLocalGroqKey);
  const [keyDraft, setKeyDraft] = useState<string | null>(null);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [keySaving, setKeySaving] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const historyCountRef = useRef(-1);
  const autoCheckedRef = useRef(false);

  async function refreshHistory(): Promise<void> {
    const list = await loadHistory(api);
    historyCountRef.current = list.length;
    setHistory(list);
  }

  async function refreshBubble(): Promise<void> {
    if (!api?.getBubbleState) return;
    try {
      setBubbleState(await api.getBubbleState());
    } catch {
      // Keep the last known state.
    }
  }

  const usingSettingsApi = Boolean(api?.getSettings);
  const savedKey = cleanGroqKey(usingSettingsApi ? desktop?.groqApiKey ?? '' : browserKey);
  const keyInput = keyDraft ?? savedKey;

  async function saveKey(): Promise<void> {
    const cleaned = cleanGroqKey(keyDraft ?? savedKey);
    if (!cleaned) {
      setKeyStatus({ ok: false, message: 'Paste your Groq API key first. Get a free key from console.groq.com/keys.' });
      return;
    }
    setKeySaving(true);
    try {
      if (usingSettingsApi) {
        const next = await api?.setSettings?.({ groqApiKey: cleaned });
        if (next) applySettings(next);
      } else {
        writeLocalGroqKey(cleaned);
        setBrowserKey(cleaned);
      }
      setKeyDraft(null);
      const result = await verifyGroqKey(cleaned);
      setKeyStatus({ ok: result.ok, message: result.message });
    } catch {
      setKeyStatus({ ok: false, message: 'The key could not be saved. Try again.' });
    } finally {
      setKeySaving(false);
    }
  }

  async function removeKey(): Promise<void> {
    setKeySaving(true);
    try {
      if (usingSettingsApi) {
        const next = await api?.setSettings?.({ groqApiKey: '' });
        if (next) applySettings(next);
      } else {
        writeLocalGroqKey('');
        setBrowserKey('');
      }
      setKeyDraft(null);
      setKeyStatus({ ok: true, message: 'Key removed. Speech now uses the local small model.' });
    } finally {
      setKeySaving(false);
    }
  }

  function openKeyPage(): void {
    if (api?.openExternal) {
      api.openExternal(GROQ_CONSOLE_URL);
      return;
    }
    window.open(GROQ_CONSOLE_URL, '_blank', 'noopener');
  }

  async function runCheck(): Promise<void> {
    setChecking(true);
    try {
      setUpdate(await checkForUpdates(api));
    } finally {
      setChecking(false);
    }
  }

  function applySettings(next: DesktopSettings): void {
    setDesktop(next);
    setAutoUpdate(next.autoUpdate);
    if (next.updateAvailable) {
      setUpdate({
        ok: true,
        current: next.version,
        latest: next.latestVersion,
        updateAvailable: true,
        url: next.updateUrl,
      });
    }
    if (next.historyCount !== historyCountRef.current) {
      void refreshHistory();
    }
  }

  useEffect(() => {
    let active = true;
    if (api?.getSettings) {
      api
        .getSettings()
        .then((next) => {
          if (active && next) applySettings(next);
        })
        .catch(() => undefined);
    }
    const offSettings = api?.onSettings?.((next) => {
      if (next) applySettings(next);
      void refreshBubble();
    });
    void refreshHistory();
    void refreshBubble();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshBubble();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const offLocalHistory = onLocalHistoryChange(() => {
      void refreshHistory();
    });

    return () => {
      active = false;
      offSettings?.();
      offLocalHistory();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveAuto = desktop ? desktop.autoUpdate : autoUpdate;
  useEffect(() => {
    // The desktop app checks at start-up. The browser page checks here instead.
    if (autoCheckedRef.current || !effectiveAuto || api?.isDesktop) return;
    autoCheckedRef.current = true;
    void runCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveAuto]);

  async function changeSetting(patch: { bubbleSize?: number; bubbleOpacity?: number }): Promise<void> {
    setDesktop((previous) => (previous ? { ...previous, ...patch } : previous));
    if (!api?.setSettings) return;
    try {
      const next = await api.setSettings(patch);
      if (next) applySettings(next);
    } catch {
      // Keep the visible value; the next settings event will correct it.
    }
  }

  async function toggleAuto(next: boolean): Promise<void> {
    setAutoUpdate(next);
    writeAuto(next);
    if (api?.setSettings) {
      try {
        const saved = await api.setSettings({ autoUpdate: next });
        if (saved) applySettings(saved);
      } catch {
        // The browser copy is already saved.
      }
    }
    if (next) void runCheck();
  }

  async function startBubble(): Promise<void> {
    if (!api?.startBubble) return;
    setBubbleBusy(true);
    try {
      setBubbleState(await api.startBubble());
      window.setTimeout(() => {
        void refreshBubble();
      }, 700);
    } catch {
      // Keep the last state.
    } finally {
      setBubbleBusy(false);
    }
  }

  function allowBackground(): void {
    api?.requestBatteryExemption?.();
  }

  async function stopBubble(): Promise<void> {
    if (!api?.stopBubble) return;
    setBubbleBusy(true);
    try {
      setBubbleState(await api.stopBubble());
    } catch {
      // Keep the last state.
    } finally {
      setBubbleBusy(false);
    }
  }

  async function clearAll(): Promise<void> {
    await clearHistory(api);
    await refreshHistory();
  }

  async function copyItem(item: HistoryItem): Promise<void> {
    try {
      if (api?.copyText) {
        const copied = await api.copyText(item.text);
        if (!copied) return;
      } else {
        await navigator.clipboard.writeText(item.text);
      }
      setCopiedId(item.id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId(null);
      }, 1400);
    } catch {
      // The text stays visible in the list.
    }
  }

  return (
    <section className="app-panel" aria-label="Settings and clipboard">
      <div className="app-settings">
        <div className="settings-head">
          <span className="app-section-title">Settings</span>
          <span className="settings-version">v{desktop?.version || APP_VERSION}</span>
        </div>

        <div className="settings-groq">
          <span className="settings-row">
            <span>Groq speech</span>
            <span className="settings-value">{savedKey ? 'On' : 'Off (local model)'}</span>
          </span>
          <input
            type="password"
            className="settings-key-input"
            value={keyInput}
            onChange={(event) => {
              setKeyDraft(event.target.value);
              setKeyStatus(null);
            }}
            placeholder="Paste your Groq API key (gsk_...)"
            aria-label="Groq API key"
            autoComplete="off"
            spellCheck={false}
          />
          <div className="settings-key-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void saveKey()}
              disabled={keySaving}
            >
              {keySaving ? 'Checking…' : 'Save key'}
            </button>
            {savedKey && (
              <button type="button" className="btn" onClick={() => void removeKey()} disabled={keySaving}>
                Remove key
              </button>
            )}
            <button type="button" className="settings-link" onClick={openKeyPage}>
              Get a free key
            </button>
          </div>
          <p className={`settings-note${keyStatus && !keyStatus.ok ? ' is-error' : ''}`}>
            {keyStatus
              ? keyStatus.message
              : savedKey
                ? 'Groq is on. Your speech goes to Groq with your key.'
                : 'Add a free Groq key to use Groq speech like Wispr. Without a key, speech uses the local small model on this device.'}
          </p>
        </div>

        {bubbleState && (
          <div className="settings-bubble">
            <span className="settings-row">
              <span>Floating bubble</span>
              <span className="settings-value">
                {!bubbleState.overlay ? 'Permission needed' : bubbleState.running ? 'On' : 'Off'}
              </span>
            </span>
            {!bubbleState.overlay ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startBubble()}
                disabled={bubbleBusy}
              >
                Allow display over other apps
              </button>
            ) : bubbleState.running ? (
              <button type="button" className="btn" onClick={() => void stopBubble()} disabled={bubbleBusy}>
                Hide floating bubble
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void startBubble()} disabled={bubbleBusy}>
                Show floating bubble
              </button>
            )}
            {bubbleState.running && bubbleState.battery === false && (
              <button type="button" className="btn" onClick={allowBackground}>
                Allow background use
              </button>
            )}
            <p className="settings-note">
              {!bubbleState.overlay
                ? 'Allow display over other apps for OpenWisper. Android then asks for the microphone.'
                : !bubbleState.mic
                  ? 'Allow the microphone so the bubble can record your voice.'
                  : bubbleState.running
                    ? 'The bubble floats over other apps and starts again when you open this app. Drag it anywhere. Tap it to talk. Tap the gear or hold it for settings.'
                    : 'Tap Show floating bubble. It then stays over other apps when you close this app.'}
            </p>
            {bubbleState.running && bubbleState.battery === false && (
              <p className="settings-note">
                If the bubble disappears after you close this app, tap Allow background use. Also
                allow battery use without limits for OpenWisper in your phone settings.
              </p>
            )}
          </div>
        )}

        {desktop && (
          <>
            <label className="settings-field">
              <span className="settings-row">
                <span>Size</span>
                <span className="settings-value">{desktop.bubbleSize} px</span>
              </span>
              <input
                type="range"
                min={44}
                max={72}
                step={2}
                value={desktop.bubbleSize}
                onChange={(event) => void changeSetting({ bubbleSize: Number(event.target.value) })}
                aria-label="Bubble size"
              />
            </label>
            <label className="settings-field">
              <span className="settings-row">
                <span>Opacity</span>
                <span className="settings-value">{Math.round(desktop.bubbleOpacity * 100)}%</span>
              </span>
              <input
                type="range"
                min={40}
                max={100}
                step={1}
                value={Math.round(desktop.bubbleOpacity * 100)}
                onChange={(event) =>
                  void changeSetting({ bubbleOpacity: Number(event.target.value) / 100 })
                }
                aria-label="Bubble opacity"
              />
            </label>
          </>
        )}

        <div className="settings-update">
          <button type="button" className="btn" onClick={() => void runCheck()} disabled={checking}>
            <Icon name="download" size={15} />
            {checking ? 'Checking…' : 'Update'}
          </button>
          <label className="settings-auto">
            <input
              type="checkbox"
              checked={autoUpdate}
              onChange={(event) => void toggleAuto(event.target.checked)}
            />
            Auto-update
          </label>
        </div>

        {update && (
          <p className={`settings-note${update.ok ? '' : ' is-error'}`}>
            {update.ok
              ? update.updateAvailable
                ? `Version ${update.latest} is available.`
                : `Up to date (v${update.current}).`
              : update.error}
            {update.ok && update.updateAvailable && (
              <button
                type="button"
                className="settings-link"
                onClick={() => void openUpdatePage(api, update.url)}
              >
                Download
              </button>
            )}
          </p>
        )}

        {(api?.turnOff || api?.quitApp) && (
          <div className="settings-turn-off">
            <button
              type="button"
              className="btn btn-turn-off"
              onClick={() => {
                if (api?.turnOff) api.turnOff();
                else api?.quitApp?.();
              }}
            >
              <Icon name="power" size={15} />
              Turn off OpenWisper
            </button>
            <p className="settings-note">Stops the floating bubble and closes the app.</p>
          </div>
        )}
      </div>

      <div className="app-history settings-history">
        <div className="settings-history-head">
          <span className="app-section-title">
            Clipboard{history.length > 0 ? ` (${history.length})` : ''}
          </span>
          <button
            type="button"
            className="settings-link"
            onClick={() => void clearAll()}
            disabled={history.length === 0}
          >
            Clear
          </button>
        </div>
        <div className="settings-history-list" aria-live="polite">
          {history.length === 0 ? (
            <p className="settings-empty">No texts yet.</p>
          ) : (
            history.map((item) => (
              <div className="settings-history-item" key={item.id}>
                <p>{item.text}</p>
                <button
                  type="button"
                  className="settings-copy"
                  onClick={() => void copyItem(item)}
                  aria-label="Copy text"
                  title="Copy"
                >
                  <Icon name={copiedId === item.id ? 'check' : 'copy'} size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
