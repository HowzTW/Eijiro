import Cocoa

struct MemoryReminder {
    static let limit = 300
    var since: Double?
    var last = -Double.infinity
    var previous = -Double.infinity

    mutating func due(_ mb: Double, at now: Double) -> Bool {
        defer { previous = now }
        if now - previous > 15 || mb < Double(Self.limit) { since = nil }
        guard mb >= Double(Self.limit) else { return false }
        let start = since ?? now
        since = start
        guard now - start >= 60, now - last >= 3600 else { return false }
        last = now
        return true
    }
}

struct CenterSample {
    let task: TaskInfo
    let started: UInt64
    var elapsed: String {
        let seconds = max(0, Int(Date().timeIntervalSince1970) - Int(started / 1000000))
        return String(format: "%d 天 %02d:%02d:%02d", seconds/86400, seconds/3600%24, seconds/60%60, seconds%60)
    }
}

extension Meter {
    var centerAlerts: Bool { !UserDefaults.standard.bool(forKey: "muteCenter") }

    func updateCenter() {
        let current = tasks.lazy.filter { $0.name == "ControlCenter" }.compactMap { task -> CenterSample? in
            let start = center_start(task.pid)
            return start == 0 ? nil : CenterSample(task: task, started: start)
        }.first
        if current?.started != center?.started || current?.task.pid != center?.task.pid {
            reminder = MemoryReminder()
        }
        center = current
        guard let current else { return }
        if let old = restarting, current.started != old {
            restarting = nil
            showAlert("ControlCenter 已重新啟動", "已確認新程序，PID \(current.task.pid)")
        }
        if centerAlerts && reminder.due(current.task.mb, at: Date().timeIntervalSince1970) {
            showAlert("ControlCenter 記憶體偏高",
                      "已持續 1 分鐘達 \(MemoryReminder.limit) MB，目前 \(Int(current.task.mb)) MB。請查看「系統維護」。")
        }
    }

    func addMaintenance(to parent: NSMenu) {
        let section = sub("系統維護", parent)
        let panel = sub("ControlCenter", section)
        if let c = center {
            item(String(format: "CPU   %.1f%%", c.task.cpu), panel)
            item(String(format: "記憶體   %.1f MB", c.task.mb), panel)
            item("執行時間   "+c.elapsed, panel)
            panel.addItem(.separator())
            if restarting == nil {
                item("重新啟動 ControlCenter…", panel, #selector(restartCenter(_:))).representedObject = c
            } else { item("等待系統重新啟動…", panel) }
        } else { item("尚未偵測到目前帳號的 ControlCenter", panel) }
        panel.addItem(.separator())
        item("高記憶體提醒（\(MemoryReminder.limit) MB 持續 1 分鐘）", panel,
             #selector(toggleCenter)).state = centerAlerts ? .on : .off
    }

    @objc func toggleCenter() {
        UserDefaults.standard.set(centerAlerts, forKey: "muteCenter")
        reminder = MemoryReminder()
    }

    @objc func restartCenter(_ sender: NSMenuItem) {
        guard let c = sender.representedObject as? CenterSample, restarting == nil else { return }
        let alert = NSAlert()
        alert.messageText = "重新啟動 ControlCenter？"
        alert.informativeText = "控制中心和部分選單列圖示會短暫消失，macOS 通常會自動恢復。"
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "重新啟動")
        NSApp.activate(ignoringOtherApps: true)
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        guard center_start(c.task.pid) == c.started, kill(c.task.pid, SIGTERM) == 0 else {
            showAlert("無法重新啟動 ControlCenter", "程序已變更或權限不足，請重新展開選單查看。")
            return
        }
        restarting = c.started
        DispatchQueue.main.asyncAfter(deadline: .now()+20) {
            guard self.restarting == c.started else { return }
            self.restarting = nil
            self.showAlert("尚未確認 ControlCenter 恢復", "請檢查選單列或活動監視器。")
        }
    }
}
