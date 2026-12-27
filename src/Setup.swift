import AppKit

// Leave keyboard focus in Orca so a click on Copy can be followed by ⌘V.
final class CopyButton: NSButton {
    override var acceptsFirstResponder: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override var needsPanelToBecomeKey: Bool { false }
}

struct Update: Decodable {
    let url: String?
    let show: Bool?
    let field: String?
    let copied: Bool?
}

final class VoiceSetup: NSObject, NSWindowDelegate {
    let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 376, height: 258),
                        styleMask: [.titled, .closable, .nonactivatingPanel, .utilityWindow],
                        backing: .buffered, defer: false)
    let address = NSTextField(labelWithString: "")
    let note = NSTextField(labelWithString: "")
    let fields = ["url", "model", "key"]
    let titles = ["Base URL", "Model", "API Key"]
    let russian = Locale.preferredLanguages.first?.hasPrefix("ru") == true

    override init() {
        super.init()
        panel.title = "Codex Dictation"
        panel.delegate = self
        panel.isFloatingPanel = true
        panel.becomesKeyOnlyIfNeeded = true
        panel.hidesOnDeactivate = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isMovableByWindowBackground = true
        panel.isReleasedWhenClosed = false

        let heading = NSTextField(labelWithString: "Voice → OpenAI-compatible")
        heading.frame = NSRect(x: 18, y: 219, width: 340, height: 22)
        heading.font = .systemFont(ofSize: 15, weight: .semibold)
        panel.contentView?.addSubview(heading)

        let values = [address, NSTextField(labelWithString: "codex-dictation"),
                      NSTextField(labelWithString: "••••••••••••••••")]
        for (index, value) in values.enumerated() {
            let y = CGFloat(164 - 56 * index)
            let label = NSTextField(labelWithString: titles[index])
            label.frame = NSRect(x: 18, y: y + 23, width: 240, height: 15)
            label.font = .systemFont(ofSize: 11, weight: .medium)
            label.textColor = .secondaryLabelColor
            value.frame = NSRect(x: 18, y: y + 1, width: 238, height: 19)
            value.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
            let button = CopyButton(title: russian ? "Копировать" : "Copy",
                                    target: self, action: #selector(copyField(_:)))
            button.bezelStyle = .rounded
            button.tag = index
            button.frame = NSRect(x: 256, y: y + 3, width: 110, height: 32)
            button.setAccessibilityLabel(button.title + " " + titles[index])
            for item in [label, value, button] as [NSView] { panel.contentView?.addSubview(item) }
        }
        let line = NSBox(frame: NSRect(x: 18, y: 39, width: 340, height: 1))
        line.boxType = .separator
        panel.contentView?.addSubview(line)
        note.frame = NSRect(x: 18, y: 10, width: 344, height: 18)
        note.font = .systemFont(ofSize: 12)
        panel.contentView?.addSubview(note)
        if let frame = NSScreen.screens.first(where: { $0.frame.contains(NSEvent.mouseLocation) })?.visibleFrame {
            panel.setFrameTopLeftPoint(NSPoint(x: max(frame.minX, frame.maxX - panel.frame.width - 22),
                                               y: frame.maxY - 44))
        } else {
            panel.center()
        }
    }

    @objc func copyField(_ sender: NSButton) {
        FileHandle.standardOutput.write(Data((fields[sender.tag] + "\n").utf8))
    }

    func apply(_ update: Update) {
        if let url = update.url {
            address.stringValue = url
            note.textColor = .secondaryLabelColor
            note.stringValue = russian ? "Выбери поле → Копировать → ⌘V" : "Select a field in Orca → Copy → ⌘V"
        }
        if update.show == true {
            panel.orderFrontRegardless()
            if panel.isVisible { FileHandle.standardOutput.write(Data("visible\n".utf8)) }
        }
        if let field = update.field, let index = fields.firstIndex(of: field) {
            let ok = update.copied == true
            note.textColor = ok ? .systemGreen : .systemRed
            note.stringValue = ok
                ? titles[index] + (russian ? " скопировано · Вставь через ⌘V" : " copied · Press ⌘V in Orca")
                : (russian ? "Не удалось скопировать" : "Copy failed")
        }
    }

    func windowWillClose(_ notification: Notification) {
        NSApp.terminate(nil)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let setup = VoiceSetup()
DispatchQueue.global().async {
    while let line = readLine() {
        guard let update = try? JSONDecoder().decode(Update.self, from: Data(line.utf8)) else { continue }
        DispatchQueue.main.async { setup.apply(update) }
    }
    DispatchQueue.main.async { NSApp.terminate(nil) }
}
app.run()
