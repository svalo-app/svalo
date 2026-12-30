import XCTest

/// Uses the real app in a simulator: what only iOS itself can show. The screens of the pages have their own walks, in ../../../../tests/ui.
final class WalkTests: XCTestCase {
    private let app = XCUIApplication()
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() {
        continueAfterFailure = false
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_GB"]
    }

    private func press(_ name: String, seconds: TimeInterval = 20) {
        let button = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: seconds), "no button \(name)")
        button.tap()
    }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// A set, the question for notifications, and the alarm while another app is open. The set is still there after the app was closed.
    func testRestRingsOutsideTheAppAndTheSetStays() {
        app.launch()
        picture("home")
        press("Empty workout", seconds: 60)
        press("Add Push-up")
        press("Start")
        press("Done")
        let allow = board.alerts.buttons["Allow"]
        if allow.waitForExistence(timeout: 10) { allow.tap() }
        // The rest takes two minutes, seven times 15 seconds less leaves about ten.
        for _ in 0..<7 { press("Rest 15 s less") }
        picture("rest")
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(board.staticTexts["Rest is over"].waitForExistence(timeout: 30), "no message at the end of the rest")
        picture("rest-over")
        app.activate()
        app.terminate()
        app.launch()
        press("Continue", seconds: 60)
        XCTAssertTrue(app.webViews.staticTexts["Push-up"].firstMatch.waitForExistence(timeout: 20))
        picture("still-there")
    }
}
