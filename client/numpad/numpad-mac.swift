import Cocoa
import ApplicationServices

let numpadMap: [Int64: String] = [
    83: "1", 84: "2", 85: "3",
    86: "4", 87: "5", 88: "6",
    89: "7", 91: "8", 92: "9"
]

let textRoles: Set<String> = [
    "AXTextField",
    "AXTextArea",
    "AXComboBox",
    "AXSearchField",
    "AXText"
]

let dialogSubroles: Set<String> = [
    "AXDialog",
    "AXSheet",
    "AXSystemDialog"
]

let nonInputContainerRoles: Set<String> = [
    "AXApplication",
    "AXWindow",
    "AXScrollArea",
    "AXGroup",
    "AXUnknown",
    "AXLayoutArea",
    "AXSplitGroup"
]

func getAXString(_ el: AXUIElement, _ attr: String) -> String? {
    var val: CFTypeRef?
    if AXUIElementCopyAttributeValue(el, attr as CFString, &val) == .success, let s = val as? String {
        return s
    }
    return nil
}

func getAXBool(_ el: AXUIElement, _ attr: String) -> Bool {
    var val: CFTypeRef?
    if AXUIElementCopyAttributeValue(el, attr as CFString, &val) == .success, let b = val as? Bool {
        return b
    }
    return false
}

func hasAXAttribute(_ el: AXUIElement, _ attr: String) -> Bool {
    var val: CFTypeRef?
    return AXUIElementCopyAttributeValue(el, attr as CFString, &val) == .success && val != nil
}

func isIllustratorApp(_ app: NSRunningApplication?) -> Bool {
    guard let a = app else { return false }
    let bid = (a.bundleIdentifier ?? "").lowercased()
    let name = (a.localizedName ?? "").lowercased()
    return bid == "com.adobe.illustrator" || name.contains("illustrator")
}

func isTextInputOrDialogFocused(pid: pid_t) -> Bool {
    guard AXIsProcessTrusted() else { return true }

    let appEl = AXUIElementCreateApplication(pid)

    // 1. Check if focused window is a modal dialog or sheet
    var winObj: CFTypeRef?
    if AXUIElementCopyAttributeValue(appEl, kAXFocusedWindowAttribute as CFString, &winObj) == .success,
       let winObj = winObj {
        let winEl = winObj as! AXUIElement
        if let winSubrole = getAXString(winEl, kAXSubroleAttribute), dialogSubroles.contains(winSubrole) {
            return true
        }
    }

    // 2. Query focused UI element (app-level with system-wide fallback)
    var focusedObj: CFTypeRef?
    if AXUIElementCopyAttributeValue(appEl, kAXFocusedUIElementAttribute as CFString, &focusedObj) != .success || focusedObj == nil {
        let sysEl = AXUIElementCreateSystemWide()
        _ = AXUIElementCopyAttributeValue(sysEl, kAXFocusedUIElementAttribute as CFString, &focusedObj)
    }

    // Empty/missing AXFocusedUIElement means canvas has focus, not an input box
    guard let fObj = focusedObj else {
        return false
    }
    let focusedEl = fObj as! AXUIElement

    let role = getAXString(focusedEl, kAXRoleAttribute) ?? ""
    if textRoles.contains(role) {
        return true
    }

    if let subrole = getAXString(focusedEl, kAXSubroleAttribute) {
        if subrole == "AXSearchField" || dialogSubroles.contains(subrole) {
            return true
        }
    }

    if role == "AXWebArea" && getAXBool(focusedEl, "AXEditable") {
        return true
    }

    // Do not block canvas/container elements unless they expose text selection or settable value
    if !nonInputContainerRoles.contains(role) {
        if hasAXAttribute(focusedEl, kAXSelectedTextRangeAttribute) {
            return true
        }
        var settable = DarwinBoolean(false)
        if AXUIElementIsAttributeSettable(focusedEl, kAXValueAttribute as CFString, &settable) == .success, settable.boolValue {
            return true
        }
    }

    return false
}

func emit(_ msg: String) {
    print(msg)
    fflush(stdout)
}

func waitForPermissions() {
    var prompted = false
    while true {
        let hasAX = AXIsProcessTrusted()
        let hasListen = CGPreflightListenEventAccess()
        if hasAX && hasListen {
            return
        }
        if !prompted {
            prompted = true
            if !hasAX {
                let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
                _ = AXIsProcessTrustedWithOptions(opts)
            }
            if !hasListen {
                _ = CGRequestListenEventAccess()
            }
        }
        if !hasAX && !hasListen {
            emit("ERR:PERMISSIONS_BOTH")
        } else if !hasAX {
            emit("ERR:ACCESSIBILITY")
        } else {
            emit("ERR:INPUT_MONITORING")
        }
        Thread.sleep(forTimeInterval: 2.0)
    }
}

waitForPermissions()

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

    // Check only Command, Control, Option, Shift (ignore .maskNumericPad and .maskAlphaShift)
    let mods: CGEventFlags = [.maskCommand, .maskControl, .maskAlternate, .maskShift]
    if !event.flags.intersection(mods).isEmpty {
        return Unmanaged.passUnretained(event)
    }

    guard let front = NSWorkspace.shared.frontmostApplication, isIllustratorApp(front) else {
        return Unmanaged.passUnretained(event)
    }

    if isTextInputOrDialogFocused(pid: front.processIdentifier) {
        return Unmanaged.passUnretained(event)
    }

    emit("NUMPAD:" + digit)
    return Unmanaged.passUnretained(event)
}

guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: CGEventMask(mask),
    callback: tapCallback,
    userInfo: nil
) else {
    emit("ERR:TAP_FAILED")
    exit(3)
}

let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), runLoopSource, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)
emit("READY")
CFRunLoopRun()
