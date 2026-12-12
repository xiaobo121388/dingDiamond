import Foundation
import UIKit
import AVFoundation
import WebKit
import Capacitor

@objc(DingNativePlugin)
public class DingNativePlugin: CAPPlugin, CAPBridgedPlugin, AVSpeechSynthesizerDelegate {
    public let identifier = "DingNativePlugin"
    public let jsName = "DingNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopSpeaking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openNeteaseLogin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setKeepAlive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setIdleTimerDisabled", returnType: CAPPluginReturnPromise)
    ]

    private let synthesizer = AVSpeechSynthesizer()
    private var pendingSpeakCall: CAPPluginCall?

    public override func load() {
        synthesizer.delegate = self
    }

    @objc func speak(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let rateInput = call.getFloat("rate") ?? 1.05
        let volumeInput = call.getFloat("volume") ?? 1.0

        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            call.resolve()
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers, .mixWithOthers])
                try session.setActive(true)
            } catch {
                // Proceed even if audio session category fails
            }

            if self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
            }

            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = AVSpeechSynthesisVoice(language: "zh-CN")
            let mappedRate = AVSpeechUtteranceDefaultSpeechRate * max(0.7, min(1.5, rateInput))
            utterance.rate = max(AVSpeechUtteranceMinimumSpeechRate, min(AVSpeechUtteranceMaximumSpeechRate, mappedRate))
            utterance.volume = max(0.1, min(1.0, volumeInput))

            self.pendingSpeakCall?.resolve()
            self.pendingSpeakCall = call
            self.synthesizer.speak(utterance)
        }
    }

    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        pendingSpeakCall?.resolve()
        pendingSpeakCall = nil
    }

    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        pendingSpeakCall?.resolve()
        pendingSpeakCall = nil
    }

    @objc func stopSpeaking(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.synthesizer.stopSpeaking(at: .immediate)
            call.resolve()
        }
    }

    @objc func openNeteaseLogin(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let rootVC = self.bridge?.viewController else {
                call.reject("无法获取当前视图控制器")
                return
            }

            let loginVC = NeteaseLoginViewController { cookie in
                if let cookie = cookie, !cookie.isEmpty {
                    call.resolve(["cookie": cookie])
                } else {
                    call.reject("已取消登录")
                }
            }
            let nav = UINavigationController(rootViewController: loginVC)
            nav.modalPresentationStyle = .pageSheet
            rootVC.present(nav, animated: true)
        }
    }

    @objc func setKeepAlive(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = enabled
            call.resolve()
        }
    }

    @objc func setIdleTimerDisabled(_ call: CAPPluginCall) {
        let disabled = call.getBool("disabled") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = disabled
            call.resolve()
        }
    }
}

private final class NeteaseLoginViewController: UIViewController, WKNavigationDelegate {
    private let onComplete: (String?) -> Void
    private var webView: WKWebView!
    private var timer: Timer?
    private var initialCookie: String?
    private var pollTicks = 0
    private var completed = false

    init(onComplete: @escaping (String?) -> Void) {
        self.onComplete = onComplete
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "登录网易开发者平台"
        view.backgroundColor = .systemBackground

        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: "取消",
            style: .plain,
            target: self,
            action: #selector(handleCancel)
        )

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        view.addSubview(webView)

        readSessionCookie { [weak self] existing in
            self?.initialCookie = existing
        }

        if let url = URL(string: "https://mcdev.webapp.163.com/#/login/") {
            webView.load(URLRequest(url: url))
        }

        timer = Timer.scheduledTimer(withTimeInterval: 0.8, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            self.pollTicks += 1
            self.checkCookies()
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        timer?.invalidate()
        timer = nil
        if isBeingDismissed && !completed {
            completed = true
            onComplete(nil)
        }
    }

    @objc private func handleCancel() {
        finish(with: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        checkCookies()
    }

    private func readSessionCookie(_ completion: @escaping (String?) -> Void) {
        webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
            let match = cookies.first { cookie in
                cookie.name == "NTES_SESS" &&
                !cookie.value.isEmpty &&
                cookie.domain.contains("163.com")
            }
            completion(match?.value)
        }
    }

    private func checkCookies() {
        guard !completed else { return }
        readSessionCookie { [weak self] found in
            guard let self = self, let found = found, !found.isEmpty, !self.completed else { return }
            let urlStr = self.webView.url?.absoluteString ?? ""
            let leftLogin = !urlStr.contains("#/login")
            let changed = self.initialCookie != found
            if changed || (leftLogin && self.pollTicks >= 2) {
                self.finish(with: found)
            }
        }
    }

    private func finish(with cookie: String?) {
        guard !completed else { return }
        completed = true
        timer?.invalidate()
        timer = nil
        dismiss(animated: true) { [onComplete] in
            onComplete(cookie)
        }
    }
}
