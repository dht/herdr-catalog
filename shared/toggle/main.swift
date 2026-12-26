import AppKit
import CoreGraphics

func toggleHerdr() {
    let workspace = NSWorkspace.shared
    if let active = workspace.frontmostApplication, active.bundleIdentifier == "local.herdr.webkit" {
        active.hide()
    } else if let url = workspace.urlForApplication(withBundleIdentifier: "local.herdr.webkit") {
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        workspace.openApplication(at: url, configuration: config)
    }
}

// Only aggregate activity counts are needed to distinguish a tap from a shortcut.
func activity() -> UInt32 {
    [.keyDown, .keyUp, .leftMouseDown, .rightMouseDown, .otherMouseDown].reduce(UInt32(0)) {
        $0 &+ CGEventSource.counterForEventType(.combinedSessionState, eventType: $1)
    }
}

var gesture = DoubleControl()
var lastActivity = activity()
let timer = Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { _ in
    let flags = CGEventSource.flagsState(.combinedSessionState)
    let other: CGEventFlags = [.maskCommand, .maskAlternate, .maskShift, .maskSecondaryFn]
    let count = activity()
    let interrupted = !flags.intersection(other).isEmpty || lastActivity != count
    lastActivity = count
    if gesture.sample(at: ProcessInfo.processInfo.systemUptime,
                      control: flags.contains(.maskControl), interrupted: interrupted) {
        toggleHerdr()
    }
}
timer.tolerance = 0.004
RunLoop.main.run()
