import Capacitor
import UIKit
import UniformTypeIdentifiers

/// What only the phone knows or can do.
@objc(PhonePlugin)
final class PhonePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PhonePlugin"
    let jsName = "Phone"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "iphone", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "copySecret", returnType: CAPPluginReturnPromise)
    ]
    /// How long a copied secret can be pasted, in seconds.
    private static let kept: TimeInterval = 120

    @objc func iphone(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["version": UIDevice.current.systemVersion]) }
    }

    /// Stays on this phone, not on the person's other devices, and is gone after two minutes.
    @objc func copySecret(_ call: CAPPluginCall) {
        guard let text = call.getString("text") else {
            call.reject("text is missing")
            return
        }
        DispatchQueue.main.async {
            UIPasteboard.general.setItems(
                [[UTType.plainText.identifier: text]],
                options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(Self.kept)])
            call.resolve()
        }
    }
}
