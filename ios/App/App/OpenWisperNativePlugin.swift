import Foundation
import UIKit
import AVFoundation
import Capacitor

// Settings and clipboard history for the iOS app, the same shape as
// OverlayStore and OpenWisperBridge on Android.
enum OpenWisperStore {
    private static let defaults = UserDefaults.standard
    private static let historyLimit = 500
    private static let defaultBubbleSize = 52
    private static let defaultOpacity = 0.92
    private static let defaultTextModel = "qwen/qwen3.8-27b"
    private static let atriumVoiceLangs = [
        "en-CA", "en-US", "en-GB", "fr-CA", "fr-FR", "es-ES", "de-DE", "hi-IN", "ar-SA", "zh-CN"
    ]

    private static func matches(_ value: String, _ pattern: String) -> Bool {
        return value.range(of: pattern, options: .regularExpression) != nil
    }

    private static func number(_ value: Any?) -> Double? {
        if let value = value as? NSNumber { return value.doubleValue }
        if let value = value as? Double { return value }
        if let value = value as? Int { return Double(value) }
        return nil
    }

    private static func boolValue(_ value: Any?) -> Bool? {
        if let value = value as? NSNumber { return value.boolValue }
        if let value = value as? Bool { return value }
        return nil
    }

    static func bubbleSize() -> Int {
        let value = defaults.object(forKey: "openwisper.bubbleSize") as? Int ?? defaultBubbleSize
        return max(44, min(72, value))
    }

    static func bubbleOpacity() -> Double {
        let value = defaults.object(forKey: "openwisper.bubbleOpacity") as? Double ?? defaultOpacity
        return max(0.4, min(1.0, value))
    }

    static func autoUpdate() -> Bool {
        if defaults.object(forKey: "openwisper.autoUpdate") == nil { return true }
        return defaults.bool(forKey: "openwisper.autoUpdate")
    }

    static func groqApiKey() -> String {
        return defaults.string(forKey: "openwisper.groqApiKey") ?? ""
    }

    static func language() -> String {
        let value = defaults.string(forKey: "openwisper.language") ?? ""
        return matches(value, "^[a-z]{2,3}$") ? value : ""
    }

    static func mode() -> String {
        let value = defaults.string(forKey: "openwisper.mode") ?? "polish"
        return ["write", "translate", "polish"].contains(value) ? value : "polish"
    }

    static func targetLanguage() -> String {
        let value = defaults.string(forKey: "openwisper.targetLanguage") ?? "en"
        return matches(value, "^([a-z]{2,3}|hinglish)$") ? value : "en"
    }

    static func hindiScript() -> Bool {
        return defaults.bool(forKey: "openwisper.hindiScript")
    }

    static func spellings() -> String {
        let value = defaults.string(forKey: "openwisper.spellings") ?? ""
        return value.count > 4000 ? String(value.prefix(4000)) : value
    }

    static func speechModel() -> String {
        let value = defaults.string(forKey: "openwisper.speechModel") ?? "whisper-large-v3-turbo"
        return ["whisper-large-v3", "whisper-large-v3-turbo"].contains(value)
            ? value
            : "whisper-large-v3-turbo"
    }

    static func textModel() -> String {
        let value = defaults.string(forKey: "openwisper.textModel") ?? defaultTextModel
        return matches(value, "^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$") ? value : defaultTextModel
    }

    static func chatModel() -> String {
        let value = defaults.string(forKey: "openwisper.chatModel") ?? defaultTextModel
        return matches(value, "^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$") ? value : defaultTextModel
    }

    static func atriumUnlocked() -> Bool {
        return defaults.bool(forKey: "openwisper.atriumUnlocked")
    }

    static func atriumEnabled() -> Bool {
        return defaults.bool(forKey: "openwisper.atriumEnabled")
    }

    static func atriumGatewayUrl() -> String {
        let value = (defaults.string(forKey: "openwisper.atriumGatewayUrl") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard value.hasPrefix("https://") || value.hasPrefix("http://") else { return "" }
        var clean = value
        while clean.hasSuffix("/") { clean.removeLast() }
        return clean.count > 300 ? String(clean.prefix(300)) : clean
    }

    static func atriumEmail() -> String {
        let value = (defaults.string(forKey: "openwisper.atriumEmail") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return value.count > 200 ? String(value.prefix(200)) : value
    }

    static func atriumAccessCode() -> String {
        let value = (defaults.string(forKey: "openwisper.atriumAccessCode") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return value.count > 200 ? String(value.prefix(200)) : value
    }

    static func atriumRefreshToken() -> String {
        let value = (defaults.string(forKey: "openwisper.atriumRefreshToken") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return value.count > 4000 ? String(value.prefix(4000)) : value
    }

    static func atriumSpeak() -> Bool {
        if defaults.object(forKey: "openwisper.atriumSpeak") == nil { return true }
        return defaults.bool(forKey: "openwisper.atriumSpeak")
    }

    static func atriumVoiceLang() -> String {
        let value = defaults.string(forKey: "openwisper.atriumVoiceLang") ?? "en-CA"
        return atriumVoiceLangs.contains(value) ? value : "en-CA"
    }

    static func atriumVoiceName() -> String {
        let value = (defaults.string(forKey: "openwisper.atriumVoiceName") ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return value.count > 200 ? String(value.prefix(200)) : value
    }

    static func atriumVoiceVolume() -> Double {
        let value = defaults.object(forKey: "openwisper.atriumVoiceVolume") as? Double ?? 0.9
        return max(0, min(1, value))
    }

    static func atriumVoiceRate() -> Double {
        let value = defaults.object(forKey: "openwisper.atriumVoiceRate") as? Double ?? 1
        return max(0.5, min(2, value))
    }

    static func atriumVoicePitch() -> Double {
        let value = defaults.object(forKey: "openwisper.atriumVoicePitch") as? Double ?? 1
        return max(0, min(2, value))
    }

    static func history() -> [[String: Any]] {
        guard let raw = defaults.string(forKey: "openwisper.history"),
              let data = raw.data(using: .utf8) else {
            return []
        }
        guard let object = try? JSONSerialization.jsonObject(with: data),
              let parsed = object as? [[String: Any]] else {
            return []
        }
        var clean: [[String: Any]] = []
        for item in parsed {
            let text = item["text"] as? String ?? ""
            if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { continue }
            clean.append(item)
            if clean.count >= historyLimit { break }
        }
        return clean
    }

    private static func saveHistory(_ items: [[String: Any]]) {
        if let data = try? JSONSerialization.data(withJSONObject: items),
           let raw = String(data: data, encoding: .utf8) {
            defaults.set(raw, forKey: "openwisper.history")
        }
    }

    static func addHistory(_ text: String) -> [String: Any]? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.isEmpty { return nil }
        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        let id = "\(stamp)-\(UUID().uuidString.prefix(6))"
        let item: [String: Any] = ["id": id, "text": value, "at": stamp]
        var items = history()
        items.insert(item, at: 0)
        if items.count > historyLimit { items = Array(items.prefix(historyLimit)) }
        saveHistory(items)
        return item
    }

    static func updateHistory(_ id: String, _ text: String) -> Bool {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if id.isEmpty || value.isEmpty { return false }
        var items = history()
        var changed = false
        for index in 0..<items.count {
            if items[index]["id"] as? String == id {
                items[index]["text"] = value
                changed = true
            }
        }
        if changed { saveHistory(items) }
        return changed
    }

    static func clearHistory() {
        saveHistory([])
    }

    static func settingsDictionary() -> [String: Any] {
        return [
            "bubbleSize": bubbleSize(),
            "bubbleOpacity": bubbleOpacity(),
            "autoUpdate": autoUpdate(),
            "groqApiKey": groqApiKey(),
            "language": language(),
            "mode": mode(),
            "targetLanguage": targetLanguage(),
            "hindiScript": hindiScript(),
            "spellings": spellings(),
            "speechModel": speechModel(),
            "textModel": textModel(),
            "chatModel": chatModel(),
            "atriumUnlocked": atriumUnlocked(),
            "atriumEnabled": atriumEnabled(),
            "atriumGatewayUrl": atriumGatewayUrl(),
            "atriumEmail": atriumEmail(),
            "atriumAccessCode": atriumAccessCode(),
            "atriumRefreshToken": atriumRefreshToken(),
            "atriumSpeak": atriumSpeak(),
            "atriumVoiceLang": atriumVoiceLang(),
            "atriumVoiceName": atriumVoiceName(),
            "atriumVoiceVolume": atriumVoiceVolume(),
            "atriumVoiceRate": atriumVoiceRate(),
            "atriumVoicePitch": atriumVoicePitch(),
            "historyCount": history().count
        ]
    }

    static func applySettings(_ patch: [String: Any]) {
        if let value = number(patch["bubbleSize"]) {
            defaults.set(max(44, min(72, Int(value))), forKey: "openwisper.bubbleSize")
        }
        if let value = number(patch["bubbleOpacity"]) {
            defaults.set(max(0.4, min(1.0, value)), forKey: "openwisper.bubbleOpacity")
        }
        if let value = boolValue(patch["autoUpdate"]) {
            defaults.set(value, forKey: "openwisper.autoUpdate")
        }
        if let raw = patch["groqApiKey"] as? String {
            var key = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if key.count > 300 { key = String(key.prefix(300)) }
            defaults.set(key, forKey: "openwisper.groqApiKey")
        }
        if let raw = patch["language"] as? String {
            var lang = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if !matches(lang, "^[a-z]{2,3}$") { lang = "" }
            defaults.set(lang, forKey: "openwisper.language")
        }
        if let raw = patch["mode"] as? String {
            var mode = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if mode != "write" && mode != "translate" { mode = "polish" }
            defaults.set(mode, forKey: "openwisper.mode")
        }
        if let raw = patch["targetLanguage"] as? String {
            var target = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if !matches(target, "^([a-z]{2,3}|hinglish)$") { target = "en" }
            defaults.set(target, forKey: "openwisper.targetLanguage")
        }
        if let value = boolValue(patch["hindiScript"]) {
            defaults.set(value, forKey: "openwisper.hindiScript")
        }
        if let raw = patch["spellings"] as? String {
            let value = raw.count > 4000 ? String(raw.prefix(4000)) : raw
            defaults.set(value, forKey: "openwisper.spellings")
        }
        if let raw = patch["speechModel"] as? String {
            let model = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            let allowed = ["whisper-large-v3", "whisper-large-v3-turbo"]
            defaults.set(allowed.contains(model) ? model : "whisper-large-v3-turbo", forKey: "openwisper.speechModel")
        }
        if let raw = patch["textModel"] as? String {
            let model = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            let ok = matches(model, "^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$")
            defaults.set(ok ? model : defaultTextModel, forKey: "openwisper.textModel")
        }
        if let raw = patch["chatModel"] as? String {
            let model = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            let ok = matches(model, "^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$")
            defaults.set(ok ? model : defaultTextModel, forKey: "openwisper.chatModel")
        }
        if let value = boolValue(patch["atriumUnlocked"]) {
            defaults.set(value, forKey: "openwisper.atriumUnlocked")
        }
        if let value = boolValue(patch["atriumEnabled"]) {
            defaults.set(value, forKey: "openwisper.atriumEnabled")
        }
        if let raw = patch["atriumGatewayUrl"] as? String {
            var url = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if !url.hasPrefix("https://") && !url.hasPrefix("http://") { url = "" }
            while url.hasSuffix("/") { url.removeLast() }
            if url.count > 300 { url = String(url.prefix(300)) }
            defaults.set(url, forKey: "openwisper.atriumGatewayUrl")
        }
        if let raw = patch["atriumEmail"] as? String {
            var email = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if email.count > 200 { email = String(email.prefix(200)) }
            defaults.set(email, forKey: "openwisper.atriumEmail")
        }
        if let raw = patch["atriumAccessCode"] as? String {
            var code = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if code.count > 200 { code = String(code.prefix(200)) }
            defaults.set(code, forKey: "openwisper.atriumAccessCode")
        }
        if let raw = patch["atriumRefreshToken"] as? String {
            var token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if token.count > 4000 { token = String(token.prefix(4000)) }
            defaults.set(token, forKey: "openwisper.atriumRefreshToken")
        }
        if let value = boolValue(patch["atriumSpeak"]) {
            defaults.set(value, forKey: "openwisper.atriumSpeak")
        }
        if let raw = patch["atriumVoiceLang"] as? String {
            let lang = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            defaults.set(atriumVoiceLangs.contains(lang) ? lang : "en-CA", forKey: "openwisper.atriumVoiceLang")
        }
        if let raw = patch["atriumVoiceName"] as? String {
            var name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if name.count > 200 { name = String(name.prefix(200)) }
            defaults.set(name, forKey: "openwisper.atriumVoiceName")
        }
        if let value = number(patch["atriumVoiceVolume"]) {
            defaults.set(max(0, min(1, value)), forKey: "openwisper.atriumVoiceVolume")
        }
        if let value = number(patch["atriumVoiceRate"]) {
            defaults.set(max(0.5, min(2, value)), forKey: "openwisper.atriumVoiceRate")
        }
        if let value = number(patch["atriumVoicePitch"]) {
            defaults.set(max(0, min(2, value)), forKey: "openwisper.atriumVoicePitch")
        }
    }
}

// Records the microphone as 16-bit PCM at 16 kHz for speech transcription,
// like NativeRecorder on Android.
final class OpenWisperRecorder {
    static let shared = OpenWisperRecorder()

    var onLevel: ((Float) -> Void)?

    private var recorder: AVAudioRecorder?
    private var fileURL: URL?
    private var meterTimer: Timer?
    private var levelValue: Float = 0

    private func recordPermission(_ session: AVAudioSession) -> AVAudioSession.RecordPermission {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return .granted
            case .denied: return .denied
            default: return .undetermined
            }
        }
        return session.recordPermission
    }

    func start() -> (ok: Bool, reason: String) {
        if recorder != nil { return (true, "") }
        let session = AVAudioSession.sharedInstance()
        if recordPermission(session) != .granted {
            return (false, "permission")
        }
        do {
            try session.setCategory(.record, mode: .default, options: [])
            try session.setActive(true)
            let url = FileManager.default.temporaryDirectory
                .appendingPathComponent("openwisper-\(UUID().uuidString).wav")
            let settings: [String: Any] = [
                AVFormatIDKey: Int(kAudioFormatLinearPCM),
                AVSampleRateKey: 16000.0,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false
            ]
            let created = try AVAudioRecorder(url: url, settings: settings)
            created.isMeteringEnabled = true
            created.prepareToRecord()
            if !created.record() {
                try? FileManager.default.removeItem(at: url)
                return (false, "unavailable")
            }
            recorder = created
            fileURL = url
            levelValue = 0
            meterTimer?.invalidate()
            meterTimer = Timer.scheduledTimer(withTimeInterval: 0.08, repeats: true) { [weak self] _ in
                self?.meterTick()
            }
            return (true, "")
        } catch {
            return (false, "unavailable")
        }
    }

    private func meterTick() {
        guard let active = recorder else { return }
        active.updateMeters()
        let db = active.averagePower(forChannel: 0)
        let magnitude = db <= -60 ? 0.0 : pow(10.0, Double(db) / 20.0)
        levelValue = levelValue * 0.65 + Float(magnitude) * 0.35
        onLevel?(levelValue)
    }

    func stop() -> [String: Any] {
        guard let active = recorder else {
            return ["ok": false, "message": "No recording is running."]
        }
        active.stop()
        stopMeter()
        recorder = nil
        let url = fileURL
        fileURL = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        guard let url = url else {
            return ["ok": false, "message": "No audio was captured."]
        }
        defer { try? FileManager.default.removeItem(at: url) }
        guard let data = try? Data(contentsOf: url), let pcm = pcmFromWav(data), !pcm.isEmpty else {
            return ["ok": false, "message": "No audio was captured."]
        }
        var peak: Float = 0
        if pcm.count >= 2 {
            pcm.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
                let count = pcm.count / 2
                for index in 0..<count {
                    let low = UInt16(raw[index * 2])
                    let high = UInt16(raw[index * 2 + 1]) << 8
                    let value = Int16(bitPattern: low | high)
                    let magnitude = abs(Float(value)) / 32768.0
                    if magnitude > peak { peak = magnitude }
                }
            }
        }
        return [
            "ok": true,
            "base64": pcm.base64EncodedString(),
            "sampleRate": 16000,
            "bytes": pcm.count,
            "peak": Double(peak),
            "message": ""
        ]
    }

    func cancel() {
        recorder?.stop()
        recorder = nil
        stopMeter()
        if let url = fileURL {
            try? FileManager.default.removeItem(at: url)
        }
        fileURL = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func stopMeter() {
        meterTimer?.invalidate()
        meterTimer = nil
        levelValue = 0
        onLevel?(0)
    }

    private func pcmFromWav(_ data: Data) -> Data? {
        guard data.count > 44 else { return nil }
        let bytes = [UInt8](data)
        if String(bytes: bytes[0..<4], encoding: .ascii) != "RIFF" { return nil }
        var offset = 12
        while offset + 8 <= bytes.count {
            let id = String(bytes: bytes[offset..<(offset + 4)], encoding: .ascii) ?? ""
            let size = Int(
                UInt32(bytes[offset + 4])
                    | (UInt32(bytes[offset + 5]) << 8)
                    | (UInt32(bytes[offset + 6]) << 16)
                    | (UInt32(bytes[offset + 7]) << 24)
            )
            let start = offset + 8
            if id == "data" {
                let end = min(bytes.count, start + size)
                if end <= start { return Data() }
                return Data(bytes[start..<end])
            }
            offset = start + size + (size % 2)
        }
        return nil
    }
}

final class OpenWisperSpeech {
    static let shared = OpenWisperSpeech()
    private let synth = AVSpeechSynthesizer()

    private init() {}

    func speak(text: String, lang: String, voiceName: String, volume: Double, rate: Double, pitch: Double) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { return }
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        let utterance = AVSpeechUtterance(string: clean)
        if !voiceName.isEmpty,
           let voice = AVSpeechSynthesisVoice.speechVoices().first(where: { $0.name == voiceName }) {
            utterance.voice = voice
        } else {
            utterance.voice = AVSpeechSynthesisVoice(language: lang) ?? AVSpeechSynthesisVoice(language: "en-CA")
        }
        utterance.volume = Float(max(0, min(1, volume)))
        utterance.rate = Float(max(0.1, min(0.9, Double(AVSpeechUtteranceDefaultSpeechRate) * rate)))
        utterance.pitchMultiplier = Float(max(0.5, min(2, pitch)))
        synth.speak(utterance)
    }

    func stop() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }
}

@objc(OpenWisperNativePlugin)
public class OpenWisperNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OpenWisperNativePlugin"
    public let jsName = "OpenWisperNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearHistory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copyText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestMicPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startNativeRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopNativeRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelNativeRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speakText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopSpeaking", returnType: CAPPluginReturnPromise)
    ]

    private func notifyChanged() {
        if Thread.isMainThread {
            notifyListeners("settingsChanged", data: [:])
        } else {
            DispatchQueue.main.async { [weak self] in
                self?.notifyListeners("settingsChanged", data: [:])
            }
        }
    }

    @objc func getSettings(_ call: CAPPluginCall) {
        call.resolve(OpenWisperStore.settingsDictionary())
    }

    @objc func setSettings(_ call: CAPPluginCall) {
        OpenWisperStore.applySettings(call.options as? [String: Any] ?? [:])
        notifyChanged()
        call.resolve(OpenWisperStore.settingsDictionary())
    }

    @objc func getHistory(_ call: CAPPluginCall) {
        call.resolve(["items": OpenWisperStore.history()])
    }

    @objc func addHistory(_ call: CAPPluginCall) {
        let item = OpenWisperStore.addHistory(call.getString("text") ?? "")
        if item != nil { notifyChanged() }
        call.resolve(item ?? [:])
    }

    @objc func updateHistory(_ call: CAPPluginCall) {
        let changed = OpenWisperStore.updateHistory(
            call.getString("id") ?? "",
            call.getString("text") ?? ""
        )
        if changed { notifyChanged() }
        call.resolve(["ok": changed])
    }

    @objc func clearHistory(_ call: CAPPluginCall) {
        OpenWisperStore.clearHistory()
        notifyChanged()
        call.resolve(["ok": true])
    }

    @objc func copyText(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            UIPasteboard.general.string = text
            call.resolve(["ok": true])
        }
    }

    @objc func openUrl(_ call: CAPPluginCall) {
        let raw = call.getString("url") ?? ""
        guard let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http" else {
            call.resolve(["ok": false])
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { opened in
                call.resolve(["ok": opened])
            }
        }
    }

    @objc func requestMicPermission(_ call: CAPPluginCall) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { granted in
                DispatchQueue.main.async { call.resolve(["ok": granted]) }
            }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                DispatchQueue.main.async { call.resolve(["ok": granted]) }
            }
        }
    }

    @objc func startNativeRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let recorder = OpenWisperRecorder.shared
            recorder.onLevel = { [weak self] level in
                if Thread.isMainThread {
                    self?.notifyListeners("recorderLevel", data: ["level": level])
                } else {
                    DispatchQueue.main.async {
                        self?.notifyListeners("recorderLevel", data: ["level": level])
                    }
                }
            }
            let result = recorder.start()
            call.resolve(["ok": result.ok, "reason": result.reason])
        }
    }

    @objc func stopNativeRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(OpenWisperRecorder.shared.stop())
        }
    }

    @objc func cancelNativeRecording(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            OpenWisperRecorder.shared.cancel()
            call.resolve()
        }
    }

    @objc func speakText(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let lang = call.getString("lang") ?? "en-CA"
        let voiceName = call.getString("voiceName") ?? ""
        let volume = (call.options["volume"] as? NSNumber)?.doubleValue ?? 0.9
        let rate = (call.options["rate"] as? NSNumber)?.doubleValue ?? 1
        let pitch = (call.options["pitch"] as? NSNumber)?.doubleValue ?? 1
        DispatchQueue.main.async {
            OpenWisperSpeech.shared.speak(
                text: text,
                lang: lang,
                voiceName: voiceName,
                volume: volume,
                rate: rate,
                pitch: pitch
            )
            call.resolve(["ok": true])
        }
    }

    @objc func stopSpeaking(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            OpenWisperSpeech.shared.stop()
            call.resolve(["ok": true])
        }
    }
}
