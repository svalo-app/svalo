import Capacitor
import UIKit

/// The one screen of the app: Capacitor's web view with Svalo's pages in it, and the parts of the phone that the pages may use.
final class SvaloViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        for plugin in [RestAlarmPlugin(), PhonePlugin(), SignInPlugin()] as [CAPPlugin] {
            bridge?.registerPluginInstance(plugin)
        }
        // Every screen of the pages has its own step in the history, so a swipe from the edge goes back as in any other app.
        webView?.allowsBackForwardNavigationGestures = true
        Backup.leaveOutWebStorage()
        NotificationCenter.default.addObserver(
            self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    /// The pages write the second copy of the records when the app is left. iOS would stop them in the middle of it, so it is asked for a few seconds more.
    @objc private func left() {
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        task = UIApplication.shared.beginBackgroundTask(withName: "second copy", expirationHandler: end)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: end)
    }
}
