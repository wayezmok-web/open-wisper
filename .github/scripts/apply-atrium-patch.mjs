import fs from 'node:fs';

function patch(path, replacements) {
  let text = fs.readFileSync(path, 'utf8');
  for (const [before, after] of replacements) {
    if (!text.includes(before)) throw new Error(`Missing patch target in ${path}: ${before.slice(0, 80)}`);
    text = text.replace(before, after);
  }
  fs.writeFileSync(path, text);
}

patch('src/overlay/Overlay.tsx', [
  [
    "  askAtrium,\n  getSpeechVoices,",
    "  askAtrium,\n  extractAtriumCommand,\n  getSpeechVoices,",
  ],
  [
    "    const atriumAtStart = normalizeAtriumPrefs(settings);\n    if (atriumAtStart.atriumUnlocked && atriumAtStart.atriumEnabled) {\n      setBusyText('Asking Atrium…');\n      try {\n        const answer = await askAtrium(cleaned, atriumAtStart, groqKey, wispr.chatModel);",
    "    const atriumAtStart = normalizeAtriumPrefs(settings);\n    const atriumCommand = extractAtriumCommand(cleaned);\n    if (atriumAtStart.atriumUnlocked && atriumAtStart.atriumEnabled && atriumCommand) {\n      setBusyText('Asking Atrium…');\n      try {\n        const answer = await askAtrium(atriumCommand, atriumAtStart, groqKey, wispr.chatModel);",
  ],
]);

patch('src/components/QuickRecorder.tsx', [
  [
    "import { addHistory } from '../lib/history';",
    "import { addHistory } from '../lib/history';\nimport {\n  askAtrium,\n  extractAtriumCommand,\n  normalizeAtriumPrefs,\n  readLocalAtriumPrefs,\n  speakAtrium,\n} from '../lib/atrium';",
  ],
  [
    "      if (!cleaned) {\n        fail(lastError || 'No speech was found.');\n        return;\n      }\n    }\n\n    let styled: string;",
    "      if (!cleaned) {\n        fail(lastError || 'No speech was found.');\n        return;\n      }\n    }\n\n    const atrium = normalizeAtriumPrefs(readLocalAtriumPrefs());\n    const atriumCommand = extractAtriumCommand(cleaned);\n    if (atrium.atriumUnlocked && atrium.atriumEnabled && atriumCommand) {\n      setBusyText('Asking Atrium…');\n      try {\n        const answer = await askAtrium(atriumCommand, atrium, groqKey, speechConfig.wispr.chatModel);\n        if (runId !== runIdRef.current) return;\n        if (atrium.atriumSpeak) speakAtrium(answer.reply, atrium);\n        void addHistory(api, answer.reply);\n        await deliverToClipboard(answer.reply, runId);\n        return;\n      } catch (atriumError) {\n        if (runId === runIdRef.current) {\n          fail(atriumError instanceof Error ? atriumError.message : 'Atrium did not answer.');\n        }\n        return;\n      }\n    }\n\n    let styled: string;",
  ],
]);

patch('src/components/SettingsPanel.tsx', [
  [
    "                <label className=\"settings-check\">\n                  <input\n                    type=\"checkbox\"\n                    checked={atrium.atriumEnabled}\n                    onChange={(event) => void changeAtrium({ atriumEnabled: event.target.checked })}\n                  />\n                  <span>\n                    Use Atrium\n                    <small>Ask Atrium in AI chat and let the bubble talk to Atrium.</small>\n                  </span>\n                </label>",
    "                <p className=\"settings-note\">\n                  Atrium is always linked. Dictation stays local until you start with “Atrium” or\n                  “Jarvis”, then the command goes to Atrium.\n                </p>",
  ],
  [
    "                  {atrium.atriumAccessCode && (\n                    <button\n                      type=\"button\"\n                      className=\"btn\"\n                      onClick={() =>\n                        void changeAtrium({\n                          atriumAccessCode: '',\n                          atriumUnlocked: false,\n                          atriumEnabled: false,\n                        })\n                      }\n                      disabled={atriumBusy}\n                    >\n                      Remove code\n                    </button>\n                  )}\n",
    "",
  ],
]);

fs.rmSync('.github/workflows/atrium-patch.yml');
console.log('ATRIUM wake-word patch applied.');
