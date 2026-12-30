import Foundation

/// Keeps everything out of the iPhone's own backup but Documents/backup/svalo.json, which the pages write only after a yes (Settings, Data and backup).
/// NoCloud holds the second copy of the records, which is on this phone whatever the answer is. The storage of the pages holds the sign-in.
enum Backup {
    static func leaveOutAllButOne() {
        let files = FileManager.default
        guard let library = files.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        for name in ["NoCloud", "WebKit", "Cookies", "HTTPStorages"] {
            var folder = library.appendingPathComponent(name, isDirectory: true)
            var out = URLResourceValues()
            out.isExcludedFromBackup = true
            do {
                // Made here at the first start, so that they are marked before anything lies in them.
                try files.createDirectory(at: folder, withIntermediateDirectories: true)
                try folder.setResourceValues(out)
            } catch {
                NSLog("Backup: %@ is not left out: %@", name, error.localizedDescription)
            }
        }
    }
}
