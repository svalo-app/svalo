import AuthenticationServices
import Capacitor
import UIKit

/// Shows a page where somebody signs in, in Safari's own window over the app, with the passkeys and passwords of this iPhone.
/// The window closes by itself when the page goes to the address `back`, and the app gets that address.
@objc(SignInPlugin)
final class SignInPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SignInPlugin"
    let jsName = "SignIn"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]
    /// Kept as long as the window is open. Main thread only.
    private var session: ASWebAuthenticationSession?

    /// Answers with `url`, the address the page came back with; with nothing when the person closed the window;
    /// or with `outside` when Safari itself was opened instead, and the address comes as a link that opens the app.
    @objc func open(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url", "")), url.scheme == "https",
              let back = URL(string: call.getString("back", "")), back.scheme == "https", let host = back.host else {
            call.reject("url and back must be https addresses")
            return
        }
        DispatchQueue.main.async {
            self.session?.cancel()
            let path = back.path.isEmpty ? "/" : back.path
            let session = ASWebAuthenticationSession(url: url, callback: .https(host: host, path: path)) { answer, error in
                DispatchQueue.main.async {
                    if let answer {
                        call.resolve(["url": answer.absoluteString])
                    } else if Self.closed(error) {
                        call.resolve()
                    } else {
                        Self.inSafari(url, call)
                    }
                }
            }
            session.presentationContextProvider = self
            self.session = session
            // Without a window the answer above may come too or not at all, so a page that hears twice only listens once.
            if !session.start() { Self.inSafari(url, call) }
        }
    }

    /// iOS also says "canceled" when it does not know yet that the address belongs to this app. That one comes with a reason.
    private static func closed(_ error: Error?) -> Bool {
        guard let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin else { return false }
        return (error as NSError).userInfo[NSLocalizedFailureReasonErrorKey] == nil
    }

    private static func inSafari(_ url: URL, _ call: CAPPluginCall) {
        UIApplication.shared.open(url) { opened in
            if opened { call.resolve(["outside": true]) } else { call.reject("no browser") }
        }
    }
}

extension SignInPlugin: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
