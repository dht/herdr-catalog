// OpenUI 1.3 starts an optional development inspector on import. Keep it off
// the local decisions page and recheck this guard when upgrading react-lang.
Reflect.set(globalThis, Symbol.for('openui.devtools.autoMount'), true)
