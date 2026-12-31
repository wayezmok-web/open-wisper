import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { clearHistory, loadHistory, onLocalHistoryChange } from '../lib/history';
import { APP_VERSION, checkForUpdates, openUpdatePage } from '../lib/updates';
import {
  GROQ_CONSOLE_URL,
  cleanGroqKey,
  fetchGroqModels,
  readLocalGroqKey,
  verifyGroqKey,
  writeLocalGroqKey,
} from '../lib/groq';
import { LANGUAGES, normalizeLanguage, readLocalLanguage, writeLocalLanguage } from '../lib/languages';
import {
  SPEECH_MODELS,
  TARGET_LANGUAGES,
  TEXT_MODELS,
  WISPR_MODES,
  askAssistant,
  normalizeWisprPrefs,
  readLocalWisprPrefs,
  targetLanguageName,
  writeLocalWisprPrefs,
} from '../lib/wispr';
import type { WisprPrefs } from '../lib/wispr';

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
  const [accountOpen, setAccountOpen] = useState(false);
  const [browserLanguage, setBrowserLanguage] = useState<string>(readLocalLanguage);
  const [localWispr, setLocalWispr] = useState<WisprPrefs>(readLocalWisprPrefs);
  const [showKey, setShowKey] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatAnswer, setChatAnswer] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatCopied, setChatCopied] = useState(false);
  const [modelStatus, setModelStatus] = useState('');
  const [modelBusy, setModelBusy] = useState(false);
  const [page, setPage] = useState<'simple' | 'pro'>('simple');
  const copyTimerRef = useRef<number | null>(null);
  const chatTimerRef = useRef<number | null>(null);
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
  const language = normalizeLanguage(usingSettingsApi ? desktop?.language : browserLanguage);
  const wispr = normalizeWisprPrefs(
    usingSettingsApi && desktop
      ? {
          mode: desktop.mode as WisprPrefs['mode'],
          targetLanguage: desktop.targetLanguage,
          hindiScript: desktop.hindiScript,
          spellings: desktop.spellings,
          speechModel: desktop.speechModel,
          textModel: desktop.textModel,
          chatModel: desktop.chatModel,
        }
      : localWispr,
  );

  async function changeWispr(patch: Partial<WisprPrefs>): Promise<void> {
    if (usingSettingsApi && api?.setSettings) {
      setDesktop((previous) => (previous ? { ...previous, ...patch } : previous));
      try {
        const next = await api.setSettings(patch);
        if (next) applySettings(next);
      } catch {
        // The next settings event will correct the value.
      }
      return;
    }
    setLocalWispr(writeLocalWisprPrefs(patch));
  }

  async function refreshModels(): Promise<void> {
    if (!savedKey) {
      setModelStatus('Add a Groq API key first to see the live models.');
      return;
    }
    setModelBusy(true);
    setModelStatus('');
    try {
      const ids = await fetchGroqModels(savedKey);
      const speechCount = ids.filter((id) => /whisper|transcribe|stt/i.test(id)).length;
      const textCount = ids.length - speechCount;
      setModelStatus(`Groq lists ${ids.length} live models (${speechCount} speech, ${textCount} text). Missing picks fall back to the other free models.`);
    } catch (error) {
      setModelStatus(error instanceof Error ? error.message : 'Could not refresh the Groq model list.');
    } finally {
      setModelBusy(false);
    }
  }

  async function askChat(): Promise<void> {
    const question = chatInput.trim();
    if (!question) {
      setChatError('Type a question first.');
      return;
    }
    if (!savedKey) {
      setChatError('AI chat needs a Groq API key. Add one above first.');
      return;
    }
    setChatBusy(true);
    setChatError('');
    setChatAnswer('');
    setChatCopied(false);
    try {
      setChatAnswer(await askAssistant(savedKey, wispr.chatModel, question));
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'AI chat failed. Try again.');
    } finally {
      setChatBusy(false);
    }
  }

  async function copyChat(): Promise<void> {
    if (!chatAnswer) return;
    try {
      if (api?.copyText) {
        await api.copyText(chatAnswer);
      } else {
        await navigator.clipboard.writeText(chatAnswer);
      }
      setChatCopied(true);
      if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
      chatTimerRef.current = window.setTimeout(() => {
        chatTimerRef.current = null;
        setChatCopied(false);
      }, 1400);
    } catch {
      setChatError('Could not copy the reply. Select it and copy by hand.');
    }
  }

  async function changeLanguage(code: string): Promise<void> {
    const clean = normalizeLanguage(code);
    if (usingSettingsApi && api?.setSettings) {
      setDesktop((previous) => (previous ? { ...previous, language: clean } : previous));
      try {
        const next = await api.setSettings({ language: clean });
        if (next) applySettings(next);
      } catch {
        // The next settings event will correct the value.
      }
      return;
    }
    writeLocalLanguage(clean);
    setBrowserLanguage(clean);
  }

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
      if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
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
    <>
    <section className="app-panel" aria-label="Settings and clipboard">
      <div className="app-settings">
        <div className="settings-head">
          <span className="app-section-title">Settings</span>
          <span className="settings-version">v{desktop?.version || APP_VERSION}</span>
        </div>

        <div className="style-tabs" role="tablist" aria-label="Settings pages">
          <button
            type="button"
            role="tab"
            className={`style-tab${page === 'simple' ? ' is-active' : ''}`}
            aria-selected={page === 'simple'}
            onClick={() => setPage('simple')}
          >
            Simple
          </button>
          <button
            type="button"
            role="tab"
            className={`style-tab${page === 'pro' ? ' is-active' : ''}`}
            aria-selected={page === 'pro'}
            onClick={() => setPage('pro')}
          >
            Professional
          </button>
        </div>

        {page === 'simple' && (
          <>
            <div className="settings-groq">
              <span className="settings-row">
                <span>Groq speech</span>
                <span className="settings-value">{savedKey ? 'On' : 'Off (local model)'}</span>
              </span>
              <input
                type={showKey ? 'text' : 'password'}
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
                  <button type="button" className="btn" onClick={() => setShowKey((value) => !value)}>
                    {showKey ? 'Hide' : 'Show'}
                  </button>
                )}
                {savedKey && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (api?.copyText) void api.copyText(savedKey);
                      else void navigator.clipboard?.writeText(savedKey);
                    }}
                  >
                    Copy
                  </button>
                )}
                {savedKey && (
                  <button type="button" className="btn" onClick={() => void removeKey()} disabled={keySaving}>
                    Remove key
                  </button>
                )}
                <button type="button" className="btn" onClick={() => setAccountOpen(true)}>
                  Make a free account
                </button>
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

            <label className="settings-field">
              <span className="settings-row">
                <span>Language</span>
                <span className="settings-value">
                  {LANGUAGES.find((item) => item.code === language)?.label ?? 'Auto detect'}
                </span>
              </span>
              <select
                className="settings-select"
                value={language}
                onChange={(event) => void changeLanguage(event.target.value)}
                aria-label="Speech language"
              >
                {LANGUAGES.map((item) => (
                  <option key={item.code || 'auto'} value={item.code}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="settings-wispr">
              <span className="settings-row">
                <span>Dictation mode</span>
                <span className="settings-value">
                  {WISPR_MODES.find((item) => item.id === wispr.mode)?.label ?? 'Polish'}
                </span>
              </span>
              <div className="seg" role="group" aria-label="Dictation mode">
                {WISPR_MODES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`seg-btn${wispr.mode === item.id ? ' is-active' : ''}`}
                    onClick={() => void changeWispr({ mode: item.id })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="settings-note">
                {WISPR_MODES.find((item) => item.id === wispr.mode)?.hint}
              </p>

              {wispr.mode === 'translate' && (
                <label className="settings-field">
                  <span className="settings-row">
                    <span>Translate to</span>
                    <span className="settings-value">{targetLanguageName(wispr.targetLanguage)}</span>
                  </span>
                  <select
                    className="settings-select"
                    value={wispr.targetLanguage}
                    onChange={(event) => void changeWispr({ targetLanguage: event.target.value })}
                    aria-label="Translate to language"
                  >
                    {TARGET_LANGUAGES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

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
          </>
        )}

        {page === 'pro' && (
          <>
            <div className="settings-wispr">
              <label className="settings-field">
                <span className="settings-row">
                  <span>Speech engine</span>
                  <span className="settings-value">
                    {SPEECH_MODELS.find((item) => item.id === wispr.speechModel)?.label ?? wispr.speechModel}
                  </span>
                </span>
                <select
                  className="settings-select"
                  value={wispr.speechModel}
                  onChange={(event) => void changeWispr({ speechModel: event.target.value })}
                  aria-label="Speech engine"
                >
                  {SPEECH_MODELS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} — {item.note}
                    </option>
                  ))}
                </select>
              </label>

              <label className="settings-field">
                <span className="settings-row">
                  <span>Polish &amp; translate model</span>
                  <span className="settings-value">
                    {TEXT_MODELS.find((item) => item.id === wispr.textModel)?.label ?? wispr.textModel}
                  </span>
                </span>
                <select
                  className="settings-select"
                  value={wispr.textModel}
                  onChange={(event) => void changeWispr({ textModel: event.target.value })}
                  aria-label="Polish and translate model"
                >
                  {(TEXT_MODELS.some((item) => item.id === wispr.textModel)
                    ? TEXT_MODELS
                    : [{ id: wispr.textModel, label: wispr.textModel, note: 'Saved model' }, ...TEXT_MODELS]
                  ).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} — {item.note}
                    </option>
                  ))}
                </select>
              </label>

              <label className="settings-field">
                <span className="settings-row">
                  <span>AI chat model</span>
                  <span className="settings-value">
                    {TEXT_MODELS.find((item) => item.id === wispr.chatModel)?.label ?? wispr.chatModel}
                  </span>
                </span>
                <select
                  className="settings-select"
                  value={wispr.chatModel}
                  onChange={(event) => void changeWispr({ chatModel: event.target.value })}
                  aria-label="AI chat model"
                >
                  {(TEXT_MODELS.some((item) => item.id === wispr.chatModel)
                    ? TEXT_MODELS
                    : [{ id: wispr.chatModel, label: wispr.chatModel, note: 'Saved model' }, ...TEXT_MODELS]
                  ).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label} — {item.note}
                    </option>
                  ))}
                </select>
              </label>

              <button type="button" className="btn" onClick={() => void refreshModels()} disabled={modelBusy}>
                {modelBusy ? 'Refreshing…' : 'Refresh live Groq models'}
              </button>
              {modelStatus && <p className="settings-note">{modelStatus}</p>}

              <label className="settings-field">
                <span className="settings-row">
                  <span>Spellings</span>
                  <span className="settings-value">heard = correct</span>
                </span>
                <textarea
                  className="settings-spellings"
                  rows={3}
                  value={wispr.spellings}
                  spellCheck={false}
                  placeholder={'ssblity = accessibility\\nnotication = notification\\nget hub = GitHub'}
                  onChange={(event) => void changeWispr({ spellings: event.target.value })}
                  aria-label="Custom spellings"
                />
              </label>
              <p className="settings-note">
                One per line: the word Whisper hears, then =, then the correct word. Applied to every
                dictation.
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
                {bubbleState.running && api?.openFieldWatcherSettings && !bubbleState.fieldWatch && (
                  <div className="settings-key-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        api.openFieldWatcherSettings?.();
                        window.setTimeout(() => void refreshBubble(), 900);
                      }}
                    >
                      Turn on text field detection
                    </button>
                    {api?.openAppInfo && (
                      <button type="button" className="btn" onClick={() => api.openAppInfo?.()}>
                        Open app info
                      </button>
                    )}
                  </div>
                )}
                <p className="settings-note">
                  {!bubbleState.overlay
                    ? 'Allow display over other apps for OpenWisper. Android then asks for the microphone.'
                    : !bubbleState.mic
                      ? 'Allow the microphone so the bubble can record your voice.'
                      : bubbleState.running
                        ? bubbleState.fieldWatch
                          ? 'The bubble shows only while the keyboard is open over a text field, like Wispr Flow. It disappears completely when no text field has focus or the keyboard closes. It also types your dictation into that field. Drag it anywhere. Tap it to talk. Tap the gear or hold it for settings.'
                          : 'The bubble stays hidden until text field detection is on. Turn on text field detection, then open a text field so the keyboard opens. The bubble then appears above the keyboard and types into the field.'
                        : 'Tap Show floating bubble. It then stays over other apps when you close this app.'}
                </p>
                {bubbleState.running && api?.openFieldWatcherSettings && (
                  <p className="settings-note">
                    {bubbleState.fieldWatch
                      ? 'Text field detection is on. The bubble follows the open text field and types into it, including browser and Google search boxes. Open OpenWisper in Android Settings > Accessibility to turn it off.'
                      : 'Text field detection is off. Tap the button above and allow OpenWisper text field detection. Android then lets the bubble see the open text field and type into it.'}
                  </p>
                )}
                {bubbleState.running && api?.openFieldWatcherSettings && !bubbleState.fieldWatch && (
                  <p className="settings-note">
                    Android 13 or newer can say Restricted setting and keep the switch greyed out. Tap
                    Open app info, tap the three dots at the top right, tap Allow restricted settings,
                    then go back and turn on OpenWisper text field detection.
                  </p>
                )}
                {bubbleState.running && bubbleState.battery === false && (
                  <p className="settings-note">
                    If the bubble disappears after you close this app, tap Allow background use. Also
                    allow battery use without limits for OpenWisper in your phone settings.
                  </p>
                )}
              </div>
            )}

            {desktop && api?.platform !== 'ios' && (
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
          </>
        )}
      </div>

      {page === 'pro' && (
        <>
          <div className="app-settings settings-chat">
            <span className="app-section-title">AI chat</span>
            <p className="settings-note">
              Ask a question or ask for a message. Uses your Groq key and the AI chat model above.
            </p>
            <textarea
              className="settings-spellings chat-input"
              rows={3}
              value={chatInput}
              placeholder="Ask anything…"
              onChange={(event) => {
                setChatInput(event.target.value);
                setChatError('');
              }}
              aria-label="Ask AI chat"
            />
            <div className="settings-key-actions">
              <button type="button" className="btn btn-primary" onClick={() => void askChat()} disabled={chatBusy}>
                {chatBusy ? 'Thinking…' : 'Ask'}
              </button>
              {chatAnswer && (
                <button type="button" className="btn" onClick={() => void copyChat()}>
                  {chatCopied ? 'Copied' : 'Copy reply'}
                </button>
              )}
            </div>
            {chatError && <p className="settings-note is-error">{chatError}</p>}
            {chatAnswer && <div className="chat-answer">{chatAnswer}</div>}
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
        </>
      )}
    </section>

    {accountOpen && (
      <div className="account-screen" role="dialog" aria-modal="true" aria-label="Make a Groq account">
        <div className="account-card">
          <header className="account-head">
            <button type="button" className="settings-link" onClick={() => setAccountOpen(false)}>
              Back
            </button>
            <span className="app-section-title">Make a Groq account</span>
            <span />
          </header>
          <ol className="account-steps">
            <li>
              <strong>1. Open the Groq console</strong>
              <p>Press the button below. Groq opens in your browser.</p>
            </li>
            <li>
              <strong>2. Make a free account</strong>
              <p>Sign in with Google, GitHub or email. Then open API Keys and press Create API Key.</p>
            </li>
            <li>
              <strong>3. Copy the key</strong>
              <p>Press Copy. The key starts with gsk_ and shows only once.</p>
            </li>
            <li>
              <strong>4. Paste it here</strong>
              <p>Paste the key in the field below and press Save key.</p>
            </li>
          </ol>
          <button type="button" className="btn btn-primary account-open" onClick={openKeyPage}>
            <Icon name="arrow-right" size={15} />
            Open Groq console
          </button>
          <label className="settings-field">
            <span>Groq API key</span>
            <input
              type="password"
              className="settings-key-input"
              value={keyDraft ?? savedKey}
              onChange={(event) => {
                setKeyDraft(event.target.value);
                setKeyStatus(null);
              }}
              placeholder="Paste your Groq API key (gsk_...)"
              aria-label="Paste Groq API key"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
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
            <button type="button" className="settings-link" onClick={() => setAccountOpen(false)}>
              Back to settings
            </button>
          </div>
          <p className={`settings-note${keyStatus && !keyStatus.ok ? ' is-error' : ''}`}>
            {keyStatus
              ? keyStatus.message
              : savedKey
                ? 'A key is saved. Paste a new key to replace it.'
                : 'Your key stays on this device. OpenWisper sends it only to Groq.'}
          </p>
        </div>
      </div>
    )}
    </>
  );
}
