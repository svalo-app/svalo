import Foundation

/// What the iPhone's own backup takes along.
/// The records are in it once, as Documents/svalo-copy.json, which holds no sign-in. A new iPhone reads them from there.
/// The storage of the pages stays out: it holds the sign-in, and a copy of a database taken while it is open can be broken.
enum Backup {
    static func leaveOutWebStorage() {
        let files = FileManager.default
        guard let library = files.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        for name in ["WebKit", "Cookies", "HTTPStorages"] {
            var folder = library.appendingPathComponent(name, isDirectory: true)
            var out = URLResourceValues()
            out.isExcludedFromBackup = true
            do {
                // Made here at the first start, so that the web view finds it marked already.
                try files.createDirectory(at: folder, withIntermediateDirectories: true)
                try folder.setResourceValues(out)
            } catch {
                NSLog("Backup: %@ is not left out: %@", name, error.localizedDescription)
            }
        }
    }
}
