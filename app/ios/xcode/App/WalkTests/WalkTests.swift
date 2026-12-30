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
        // Only a finished workout is written into the second copy, and only when the app is left.
        press("Finish")
        press("Save the set")
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(5)
        nothingForTheBackup()
    }

    /// Nobody said yes to the backup here. So a set may lie only in folders that carry the mark "not for the backup", or that no backup ever takes.
    /// The name of the folder for the second copy comes from Capacitor's library. With another name than the one in Backup.swift this fails.
    /// A simulator does not lock apps away from each other, so the test can read what the app wrote.
    private func nothingForTheBackup() {
        let files = FileManager.default
        let mine = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true).resolvingSymlinksInPath()
        let apps = (try? files.contentsOfDirectory(at: mine.deletingLastPathComponent(), includingPropertiesForKeys: nil)) ?? []
        let homes = apps.filter { files.fileExists(atPath: $0.appendingPathComponent("Library/NoCloud/svalo-copy.json").path) }
        XCTAssertEqual(homes.count, 1, "the second copy is not in Library/NoCloud")
        guard let home = homes.first else { return }
        for name in ["NoCloud", "WebKit", "Cookies", "HTTPStorages"] {
            XCTAssertTrue(leftOut(home.appendingPathComponent("Library/\(name)")), "Library/\(name) would go into the backup")
        }
        let set = Data("push-up".utf8)
        let copy = try? Data(contentsOf: home.appendingPathComponent("Library/NoCloud/svalo-copy.json"))
        XCTAssertNotNil(copy?.range(of: set), "the second copy holds no set, so this test would find nothing")
        // By hand, folder by folder: one that is left out is not entered.
        var folders = [home]
        while let folder = folders.popLast() {
            let inside = (try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.isDirectoryKey])) ?? []
            for one in inside {
                let path = String(one.resolvingSymlinksInPath().path.dropFirst(home.resolvingSymlinksInPath().path.count + 1))
                if ["tmp", "Library/Caches"].contains(path) || leftOut(one) { continue }
                if (try? one.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true {
                    folders.append(one)
                } else if let data = try? Data(contentsOf: one) {
                    XCTAssertNil(data.range(of: set), "\(path) would take the training into the backup without a yes")
                } else {
                    XCTFail("\(path) could not be read")
                }
            }
        }
    }

    private func leftOut(_ url: URL) -> Bool {
        (try? url.resourceValues(forKeys: [.isExcludedFromBackupKey]))?.isExcludedFromBackup == true
    }
}
