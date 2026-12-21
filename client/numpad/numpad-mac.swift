import Cocoa
import ApplicationServices

let numpadMap: [Int64: String] = [
    83: "1",
    84: "2",
    85: "3",
    86: "4",
    87: "5",
    88: "6",
    89: "7",
    91: "8",
    92: "9"
]

let blockedRoles: Set<String> = [
    "AXTextField",
    "AXTextArea",
    "AXComboBox",
    "AXSearchField"
]

func isTextInputFocused(pid: pid_t) -> Bool {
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

if !AXIsProcessTrusted() {
    print("ERR:ACCESSIBILITY")
    fflush(stdout)
    exit(2)
}

let mask = (1 << CGEventType.keyDown.rawValue)

let callback: CGEventTapCallBack = { _, type, event, _ in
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

    guard let front = NSWorkspace.shared.frontmostApplication,
          front.bundleIdentifier == "com.adobe.illustrator" else {
        return Unmanaged.passUnretained(event)
    }

    if isTextInputFocused(pid: front.processIdentifier) {
        return Unmanaged.passUnretained(event)
    }

    print("NUMPAD:" + digit)
    fflush(stdout)
    return Unmanaged.passUnretained(event)
}

guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: CGEventMask(mask),
    callback: callback,
    userInfo: nil
) else {
    print("ERR:TAP_FAILED")
    fflush(stdout)
    exit(3)
}

let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)
print("READY")
fflush(stdout)
CFRunLoopRun()
