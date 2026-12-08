import Foundation
import CryptoKit

/// イカ墨翻訳などの保存場所（GM_getValue / GM_setValue の代わり）。Android版と同じ形：
/// 1つの値＝1つのファイル（名前はキーのSHA-1）。1行目にキー（JSONの配列）、2行目から値（JSON文字列）。
final class KzStore {
    static let shared = KzStore()

    private let dir: URL
    private var files: [String: String] = [:]      // キー → ファイル名
    private var cache: [String: String] = [:]      // 小さい値だけ覚えておく
    private let cacheMaxLen = 64 * 1024
    private let lock = NSLock()

    private init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        dir = base.appendingPathComponent("kzgm", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let names = (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []
        for n in names {
            let u = dir.appendingPathComponent(n)
            if n.hasSuffix(".tmp") { try? FileManager.default.removeItem(at: u); continue }
            if let k = KzStore.readKey(u) { files[k] = n }
        }
    }

    private static func readKey(_ u: URL) -> String? {
        guard let h = try? FileHandle(forReadingFrom: u) else { return nil }
        defer { try? h.close() }
        var buf = Data()
        while buf.count < 4 * 1024 * 1024 {
            let d = h.readData(ofLength: 65536)
            if d.isEmpty { break }
            if let i = d.firstIndex(of: 0x0A) { buf.append(d[d.startIndex..<i]); break }
            buf.append(d)
        }
        guard let arr = try? JSONSerialization.jsonObject(with: buf) as? [Any], let k = arr.first as? String else { return nil }
        return k
    }

    private func nameOf(_ key: String) -> String {
        let digest = Insecure.SHA1.hash(data: Data(key.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    func get(_ key: String) -> String? {
        lock.lock(); defer { lock.unlock() }
        if let c = cache[key] { return c }
        guard let n = files[key] else { return nil }
        guard let d = try? Data(contentsOf: dir.appendingPathComponent(n), options: .mappedIfSafe) else { return nil }
        guard let i = d.firstIndex(of: 0x0A) else { return "" }
        let v = String(decoding: d[d.index(after: i)...], as: UTF8.self)
        if v.utf16.count <= cacheMaxLen { remember(key, v) }
        return v
    }

    @discardableResult
    func set(_ key: String, _ value: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        let n = files[key] ?? nameOf(key)
        guard let head = try? JSONSerialization.data(withJSONObject: [key]) else { return false }
        var d = head
        d.append(0x0A)
        d.append(Data(value.utf8))
        do {
            try d.write(to: dir.appendingPathComponent(n), options: .atomic)
        } catch {
            return false
        }
        files[key] = n
        if value.utf16.count <= cacheMaxLen { remember(key, value) } else { cache.removeValue(forKey: key) }
        return true
    }

    func del(_ key: String) {
        lock.lock(); defer { lock.unlock() }
        cache.removeValue(forKey: key)
        if let n = files.removeValue(forKey: key) { try? FileManager.default.removeItem(at: dir.appendingPathComponent(n)) }
    }

    func listJson() -> String {
        lock.lock(); defer { lock.unlock() }
        let keys = Array(files.keys)
        guard let d = try? JSONSerialization.data(withJSONObject: keys) else { return "[]" }
        return String(decoding: d, as: UTF8.self)
    }

    private func remember(_ k: String, _ v: String) {
        if cache.count > 400 { cache.removeAll(keepingCapacity: true) }
        cache[k] = v
    }
}
