import Foundation

struct DoubleControl {
    private var down: TimeInterval?
    private var released: TimeInterval?
    private var held = false

    // Invalidate the entire gesture if another key or a click was involved.
    mutating func sample(at time: TimeInterval, control: Bool, interrupted: Bool) -> Bool {
        defer { held = control }
        if interrupted {
            released = nil
            down = nil
            return false
        }
        guard held != control else { return false }
        if control {
            down = time
            return false
        }
        defer { down = nil }
        guard let start = down, time - start <= 0.25 else {
            released = nil
            return false
        }
        if let previous = released, time - previous <= 0.4 {
            released = nil
            return true
        }
        released = time
        return false
    }
}
