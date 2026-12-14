import Foundation

enum ChatLog {
    private static let key = "sns_chat_log_entries"
    private static let maxEntries = 400

    static func add(time: Date, pkg: String, text: String, fromMe: Bool) {
        let defaults = UserDefaults.standard
        var entries = defaults.array(forKey: key) as? [[String: Any]] ?? []
        entries.append([
            "t": Int64(time.timeIntervalSince1970 * 1000),
            "pkg": pkg,
            "text": text,
            "fromMe": fromMe
        ])
        if entries.count > maxEntries {
            entries.removeFirst(entries.count - maxEntries)
        }
        defaults.set(entries, forKey: key)
    }

    static func list() -> [[String: Any]] {
        let defaults = UserDefaults.standard
        return defaults.array(forKey: key) as? [[String: Any]] ?? []
    }

    static func clear() {
        UserDefaults.standard.removeObject(forKey: key)
    }
}
