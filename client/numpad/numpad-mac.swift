import Cocoa
import ApplicationServices
import Carbon

let numpadEntries: [(keyCode: UInt32, digit: String)] = [
    (83, "1"), (84, "2"), (85, "3"),
    (86, "4"), (87, "5"), (88, "6"),
    (89, "7"), (91, "8"), (92, "9")
]

let numpadMap: [Int64: String] = [
    83: "1", 84: "2", 85: "3",
    86: "4", 87: "5", 88: "6",
    89: "7", 91: "8", 92: "9"
]

let blockedRoles: Set<String> = [
    "AXTextField",
    "AXTextArea",
    "AXComboBox",
    "AXSearchField"
]

func isIllustratorApp(_ app: NSRunningApplication?) -> Bool {
    guard let a = app else { return false }
    let bid = (a.bundleIdentifier ?? "").lowercased()
    let name = (a.localizedName ?? "").lowercased()
    return bid == "com.adobe.illustrator" || name.contains("illustrator")
}

func isTextInputFocused(pid: pid_t) -> Bool {
    guard AXIsProcessTrusted() else { return false }
    let appEl = AXUIElementCreateApplication(pid)
    var focusedObj: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(appEl, kAXFocusedUIElementAttribute as CFString, &focusedObj)
    if err != .success || focusedObj == nil {
        return false
    }
    let focusedEl = focusedObj as! AXUIElement
    var roleObj: CFTypeRef?
    let roleErr = AXUIElementCopyAttributeValue(focusedEl, kAXRoleAttribute as CFString, &roleObj)
    if roleErr == .success, let role = roleObj as? String {
        return blockedRoles.contains(role)
    }
    return false
}

func emitDigit(_ digit: String) {
    print("NUMPAD:" + digit)
    fflush(stdout)
}

// Mode 1: Non-blocking CGEventTap (used when Input Monitoring / Accessibility is granted)
let mask = (1 << CGEventType.keyDown.rawValue)
let tapCallback: CGEventTapCallBack = { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
        return Unmanaged.passUnretained(event)
    }
    if event.getIntegerValueField(.keyboardEventAutorepeat) != 0 {
        return Unmanaged.passUnretained(event)
    }
    let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
    guard let digit = numpadMap[keyCode] else {
        return Unmanaged.passUnretained(event)
    }
    let flags = event.flags
    let mods: CGEventFlags = [.maskCommand, .maskControl, .maskAlternate, .maskShift]
    if !flags.intersection(mods).isEmpty {
        return Unmanaged.passUnretained(event)
    }
    guard let front = NSWorkspace.shared.frontmostApplication, isIllustratorApp(front) else {
        return Unmanaged.passUnretained(event)
    }
    if isTextInputFocused(pid: front.processIdentifier) {
        return Unmanaged.passUnretained(event)
    }
    emitDigit(digit)
    return Unmanaged.passUnretained(event)
}

if let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: CGEventMask(mask),
    callback: tapCallback,
    userInfo: nil
) {
    let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
    CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
    CGEvent.tapEnable(tap: tap, enable: true)
    print("READY")
    fflush(stdout)
    CFRunLoopRun()
    exit(0)
}

// Mode 2: Carbon RegisterEventHotKey fallback (works without TCC permissions, active only while Illustrator is frontmost)
var hotKeyRefs: [EventHotKeyRef] = []
let hkSignature: OSType = 0x4152544E // 'ARTN'
let eventTarget = GetEventDispatcherTarget()

func registerIllustratorHotKeys() {
    if !hotKeyRefs.isEmpty { return }
    for (idx, entry) in numpadEntries.enumerated() {
        var ref: EventHotKeyRef?
        let hkID = EventHotKeyID(signature: hkSignature, id: UInt32(idx + 1))
        let status = RegisterEventHotKey(entry.keyCode, 0, hkID, eventTarget, 0, &ref)
        if status == noErr, let r = ref {
            hotKeyRefs.append(r)
        }
    }
}

func unregisterIllustratorHotKeys() {
    if hotKeyRefs.isEmpty { return }
    for r in hotKeyRefs {
        UnregisterEventHotKey(r)
    }
    hotKeyRefs.removeAll()
}

func syncHotKeysWithFrontApp() {
    if isIllustratorApp(NSWorkspace.shared.frontmostApplication) {
        registerIllustratorHotKeys()
    } else {
        unregisterIllustratorHotKeys()
    }
}

var eventSpec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
InstallEventHandler(eventTarget, { _, eventRef, _ -> OSStatus in
    var hkID = EventHotKeyID()
    let err = GetEventParameter(
        eventRef,
        EventParamName(kEventParamDirectObject),
        EventParamType(typeEventHotKeyID),
        nil,
        MemoryLayout<EventHotKeyID>.size,
        nil,
        &hkID
    )
    if err == noErr && hkID.signature == hkSignature {
        let idx = Int(hkID.id) - 1
        if idx >= 0 && idx < numpadEntries.count {
            if let front = NSWorkspace.shared.frontmostApplication, isIllustratorApp(front) {
                if !isTextInputFocused(pid: front.processIdentifier) {
                    emitDigit(numpadEntries[idx].digit)
                }
            }
        }
    }
    return noErr
}, 1, &eventSpec, nil, nil)

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification,
    object: nil,
    queue: .main
) { note in
    let active = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
    if isIllustratorApp(active) {
        registerIllustratorHotKeys()
    } else {
        unregisterIllustratorHotKeys()
    }
}

Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { _ in
    syncHotKeysWithFrontApp()
}

syncHotKeysWithFrontApp()
print("READY")
fflush(stdout)
app.run()
