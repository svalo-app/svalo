import AVFoundation
import AudioToolbox
import Capacitor
import UIKit
import UserNotifications

/// Rings when a rest is over. While Svalo is on the screen the page says when, by `ring`.
/// Otherwise iOS does it with a notification: it stops the page a few seconds after the app is left.
@objc(RestAlarmPlugin)
final class RestAlarmPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RestAlarmPlugin"
    let jsName = "RestAlarm"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "awake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ring", returnType: CAPPluginReturnPromise)
    ]
    private static let id = "rest"
    private static let sound = "rest-over.wav"
    private let center = UNUserNotificationCenter.current()
    private var player: AVAudioPlayer?
    /// Grows with every `set` and `clear`. The question for permission can stay open longer than the rest it was asked for. Main thread only.
    private var turn = 0

    override func load() {
        // On the screen again: the message about the rest has done its work.
        NotificationCenter.default.addObserver(
            self, selector: #selector(seen), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func seen() {
        center.removeDeliveredNotifications(withIdentifiers: [Self.id])
    }

    /// ms: how long from now. Replaces the alarm before. name: what the page calls the rest, over: what it says at the end.
    @objc func set(_ call: CAPPluginCall) {
        guard let ms = call.getDouble("ms"), ms >= 0 else {
            call.reject("ms is missing")
            return
        }
        let end = Date().addingTimeInterval(ms / 1000)
        let over = call.getString("over", "")
        let name = call.getString("name", "")
        DispatchQueue.main.async {
            self.turn += 1
            let mine = self.turn
            // Asked at the first rest, where it is plain what for. iOS asks only once, later it only answers.
            self.center.requestAuthorization(options: [.alert, .sound]) { allowed, _ in
                DispatchQueue.main.async {
                    guard allowed, mine == self.turn else { return }
                    self.plan(at: end, title: over.isEmpty ? name : over)
                }
            }
        }
        call.resolve()
    }

    private func plan(at end: Date, title: String) {
        let left = end.timeIntervalSinceNow
        guard left > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = title.isEmpty ? "Svalo" : title
        content.sound = UNNotificationSound(named: UNNotificationSoundName(Self.sound))
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)
        // The same id takes the place of the one before, so it never rings twice.
        center.add(UNNotificationRequest(identifier: Self.id, content: content, trigger: trigger)) { error in
            if let error { CAPLog.print("RestAlarm:", error.localizedDescription) }
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.turn += 1
            self.center.removePendingNotificationRequests(withIdentifiers: [Self.id])
        }
        call.resolve()
    }

    /// on: the screen does not go dark by itself.
    @objc func awake(_ call: CAPPluginCall) {
        let on = call.getBool("on", false)
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = on }
        call.resolve()
    }

    /// The sound and the vibration while the app is on the screen. Music of other apps goes on, a little quieter for that second.
    /// It sounds with the silent switch on too, as music does: headphones would be mute otherwise. The app has its own switch for it.
    @objc func ring(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            guard let file = Bundle.main.url(forResource: Self.sound, withExtension: nil) else { return }
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, options: [.mixWithOthers, .duckOthers])
                try session.setActive(true)
                let player = try AVAudioPlayer(contentsOf: file)
                player.delegate = self
                self.player = player
                player.play()
            } catch {
                CAPLog.print("RestAlarm:", error.localizedDescription) // it vibrated at least
            }
        }
        call.resolve()
    }
}

extension RestAlarmPlugin: AVAudioPlayerDelegate {
    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        guard player === self.player else { return } // the next one rings already
        self.player = nil
        // Lets the music be as loud as before.
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
