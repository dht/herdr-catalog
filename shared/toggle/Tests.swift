@main
struct Tests {
    static func main() {
        typealias Sample = (Double, Bool, Bool)
        func fires(_ sequence: [Sample]) -> Int {
            var detector = DoubleControl()
            return sequence.filter { detector.sample(at: $0.0, control: $0.1, interrupted: $0.2) }.count
        }
        let first: [Sample] = [(0, true, false), (0.06, false, false)]
        let second: [Sample] = [(0.15, true, false), (0.2, false, false)]
        precondition(fires(first) == 0)
        precondition(fires(first + second) == 1)
        precondition(fires(first + [(0.1, false, true)] + second) == 0)
        precondition(fires(first + [(0.15, true, true), (0.21, false, false)]) == 0)
        precondition(fires(first + [(0.5, true, false), (0.6, false, false)]) == 0)
        precondition(fires([(0, true, false), (0.32, false, false)] + [(0.35, true, false), (0.4, false, false)]) == 0)
        print("Double-Control gesture tests passed")
    }
}
