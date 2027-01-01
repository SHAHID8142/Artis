import Cocoa
import CoreGraphics
import Foundation

// ============================================================================
// ARTIS NATIVE NON-ACTIVATING ILLUSTRATOR CANVAS TOAST HUD (macOS)
// - Zero focus stealing (NSWindowStyleMaskNonactivatingPanel)
// - Zero OS permissions (CoreGraphics CGWindowListCopyWindowInfo)
// - Positions cleanly at Top-Center of Illustrator's document workspace,
//   below Application/Control/Tab bars and never overlapping Artis or popups.
// - Emits "ACTION" or "WARNINGS" on stdout when interactive buttons are clicked.
// ============================================================================

struct ToastConfig {
  var message: String = ""
  var state: String = "idle"      // success | error | warning | idle
  var theme: String = "dark"      // dark | light
  var durationMs: Int = 3200
  var actionLabel: String = ""
  var warnCount: Int = 0
  var avoidRect: CGRect? = nil    // Optional top-down CG rect of Artis panel
  var debugPrint: Bool = false
}

func parseArgs() -> ToastConfig {
  var cfg = ToastConfig()
  let args = CommandLine.arguments
  var i = 1
  while i < args.count {
    let flag = args[i]
    let next = (i + 1 < args.count) ? args[i + 1] : ""
    switch flag {
    case "--msg":
      cfg.message = next; i += 2
    case "--state":
      cfg.state = next; i += 2
    case "--theme":
      cfg.theme = next; i += 2
    case "--ms":
      if let v = Int(next) { cfg.durationMs = max(1200, min(15000, v)) }; i += 2
    case "--action":
      cfg.actionLabel = next; i += 2
    case "--warns":
      if let v = Int(next) { cfg.warnCount = max(0, v) }; i += 2
    case "--avoid":
      let parts = next.split(separator: ",").compactMap { Double($0) }
      if parts.count == 4 && parts[2] > 0 && parts[3] > 0 {
        cfg.avoidRect = CGRect(x: parts[0], y: parts[1], width: parts[2], height: parts[3])
      }
      i += 2
    case "--debug":
      cfg.debugPrint = true; i += 1
    default:
      i += 1
    }
  }
  return cfg
}

let pidFilePath = NSTemporaryDirectory() + "artis_toast_hud.pid"

func replacePreviousInstance() {
  if let existing = try? String(contentsOfFile: pidFilePath, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines),
     let oldPid = Int32(existing),
     oldPid > 1 && oldPid != getpid() {
    kill(oldPid, SIGTERM)
  }
  try? String(getpid()).write(toFile: pidFilePath, atomically: true, encoding: .utf8)
}

func cleanupPidFile() {
  if let existing = try? String(contentsOfFile: pidFilePath, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines),
     let pidVal = Int32(existing),
     pidVal == getpid() {
    try? FileManager.default.removeItem(atPath: pidFilePath)
  }
}

struct IlstGeometry {
  var mainWin: CGRect
  var panels: [CGRect]
}

func findIllustratorGeometry() -> IlstGeometry? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
    return nil
  }
  var bestMain: CGRect? = nil
  var bestArea: CGFloat = 0
  var panels: [CGRect] = []

  for w in list {
    guard let owner = w[kCGWindowOwnerName as String] as? String,
          owner.localizedCaseInsensitiveContains("Illustrator") else { continue }
    let layer = w[kCGWindowLayer as String] as? Int ?? -1
    guard let dict = w[kCGWindowBounds as String] as? [String: Any],
          let x = dict["X"] as? CGFloat,
          let y = dict["Y"] as? CGFloat,
          let width = dict["Width"] as? CGFloat,
          let height = dict["Height"] as? CGFloat,
          width > 40, height > 24 else { continue }
    let rect = CGRect(x: x, y: y, width: width, height: height)

    if layer == 0 {
      let area = width * height
      if area > bestArea {
        bestArea = area
        bestMain = rect
      }
    } else if layer > 0 && layer < 20 {
      panels.append(rect)
    }
  }

  if let m = bestMain {
    return IlstGeometry(mainWin: m, panels: panels)
  }
  return nil
}

// Compute non-overlapping top-center position in CoreGraphics top-down coordinates
func computeToastPosition(pillW: CGFloat, pillH: CGFloat, avoidRect: CGRect?) -> (cgPoint: CGPoint, mainWin: CGRect) {
  let primaryScreenH = NSScreen.screens.first?.frame.height ?? 1080
  let fallbackMain = CGRect(x: 0, y: 30, width: NSScreen.main?.frame.width ?? 1440, height: primaryScreenH - 30)

  let geo = findIllustratorGeometry()
  let mainWin = geo?.mainWin ?? fallbackMain
  var panels = geo?.panels ?? []
  if let ar = avoidRect { panels.append(ar) }

  let toastX = round(mainWin.origin.x + (mainWin.width - pillW) * 0.5)

  // Detect exact bottom of Illustrator's top chrome (Menu + App Bar + optional Control Bar + Document Tabs).
  // Illustrator's left vertical tool dock starts on the exact pixel below the Document Tab bar!
  var topChromeBottom = mainWin.origin.y + 62
  var foundLeftDock = false
  for p in panels {
    if p.origin.x <= mainWin.origin.x + 25 && p.width < 130 && p.height > 260 {
      topChromeBottom = max(topChromeBottom, p.origin.y)
      foundLeftDock = true
    }
  }
  if !foundLeftDock {
    topChromeBottom = mainWin.origin.y + 64
  }

  var toastY = topChromeBottom + 10

  // First pass: push cleanly below any horizontal top-docked panel (e.g. top-docked Artis or Control strip)
  for p in panels {
    let horizOverlap = (p.maxX > toastX - 8) && (p.minX < toastX + pillW + 8)
    let isTopStrip = (p.width > 300 && p.height < 230 && p.minY < mainWin.origin.y + 260)
    if horizOverlap && isTopStrip && p.maxY > toastY - 6 {
      toastY = p.maxY + 10
    }
  }

  // Second pass: avoid overlapping any floating modal/popup panel (e.g., Artis Forma/Margins/Corners popup)
  let candidateRect = CGRect(x: toastX, y: toastY, width: pillW, height: pillH)
  for p in panels {
    let isTopStrip = (p.width > 300 && p.height < 230 && p.minY < mainWin.origin.y + 260)
    if isTopStrip { continue }
    let expandedP = p.insetBy(dx: -6, dy: -6)
    if candidateRect.intersects(expandedP) {
      // Prefer placing cleanly ABOVE the floating popup if still clear of Illustrator's top bar
      let aboveY = p.minY - pillH - 10
      if aboveY >= topChromeBottom + 4 {
        toastY = aboveY
      } else {
        // Otherwise place cleanly BELOW the floating popup (if inside mainWin)
        let belowY = p.maxY + 10
        if belowY + pillH < mainWin.maxY - 12 {
          toastY = belowY
        }
      }
      break
    }
  }

  // Final clamp inside main Illustrator window bounds
  let clampedX = max(mainWin.minX + 12, min(toastX, mainWin.maxX - pillW - 12))
  let clampedY = max(mainWin.minY + 58, min(toastY, mainWin.maxY - pillH - 12))
  return (CGPoint(x: clampedX, y: clampedY), mainWin)
}

class ToastPanel: NSPanel {
  override var canBecomeKey: Bool { return false }
  override var canBecomeMain: Bool { return false }
}

class ToastPillView: NSView {
  var onHoverChanged: ((Bool) -> Void)?
  var onClickDismiss: (() -> Void)?
  private var trackingAreaRef: NSTrackingArea?

  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    if let ta = trackingAreaRef { removeTrackingArea(ta) }
    let ta = NSTrackingArea(
      rect: bounds,
      options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
      owner: self,
      userInfo: nil
    )
    addTrackingArea(ta)
    trackingAreaRef = ta
  }

  override func mouseEntered(with event: NSEvent) {
    onHoverChanged?(true)
  }

  override func mouseExited(with event: NSEvent) {
    onHoverChanged?(false)
  }

  override func mouseUp(with event: NSEvent) {
    onClickDismiss?()
  }
}

class ToastController: NSObject {
  let cfg: ToastConfig
  var panel: ToastPanel!
  var dismissTimer: Timer?
  var isDismissing = false
  var targetOriginY: CGFloat = 0
  let startedAt = Date()

  init(config: ToastConfig) {
    self.cfg = config
    super.init()
  }

  func stateAccentColor() -> NSColor {
    switch cfg.state {
    case "success": return NSColor(calibratedRed: 0.18, green: 0.78, blue: 0.44, alpha: 1.0)
    case "error":   return NSColor(calibratedRed: 0.92, green: 0.28, blue: 0.28, alpha: 1.0)
    case "warning": return NSColor(calibratedRed: 0.92, green: 0.62, blue: 0.15, alpha: 1.0)
    default:        return NSColor(calibratedRed: 0.30, green: 0.56, blue: 0.96, alpha: 1.0)
    }
  }

  func show() {
    let isDark = (cfg.theme != "light")
    let accent = stateAccentColor()

    let pillH: CGFloat = 34
    let padL: CGFloat = 12
    let padR: CGFloat = 8
    let dotSz: CGFloat = 8
    let gap: CGFloat = 8

    let msgFont = NSFont.systemFont(ofSize: 12, weight: .medium)
    let btnFont = NSFont.systemFont(ofSize: 11, weight: .semibold)

    // Measure text & optional buttons
    let maxTextW: CGFloat = 420
    let rawTextW = ceil((cfg.message as NSString).size(withAttributes: [.font: msgFont]).width)
    let textW = min(maxTextW, max(60, rawTextW + 4))

    var warnBtnW: CGFloat = 0
    let warnText = cfg.warnCount > 0 ? "⚠ \(cfg.warnCount)" : ""
    if cfg.warnCount > 0 {
      warnBtnW = ceil((warnText as NSString).size(withAttributes: [.font: btnFont]).width) + 14
    }

    var actionBtnW: CGFloat = 0
    if !cfg.actionLabel.isEmpty {
      actionBtnW = ceil((cfg.actionLabel as NSString).size(withAttributes: [.font: btnFont]).width) + 16
    }

    let closeW: CGFloat = 20
    var pillW = padL + dotSz + gap + textW + gap + closeW + padR
    if warnBtnW > 0 { pillW += warnBtnW + 6 }
    if actionBtnW > 0 { pillW += actionBtnW + 6 }
    pillW = min(620, max(160, pillW))

    let posInfo = computeToastPosition(pillW: pillW, pillH: pillH, avoidRect: cfg.avoidRect)
    let primaryScreenH = NSScreen.screens.first?.frame.height ?? 1080
    let appKitY = primaryScreenH - posInfo.cgPoint.y - pillH
    targetOriginY = appKitY

    if cfg.debugPrint {
      print("ARTIS_TOAST_POS x=\(Int(posInfo.cgPoint.x)) y=\(Int(posInfo.cgPoint.y)) w=\(Int(pillW)) h=\(Int(pillH)) mainWin=\(Int(posInfo.mainWin.origin.x)),\(Int(posInfo.mainWin.origin.y)),\(Int(posInfo.mainWin.width)),\(Int(posInfo.mainWin.height))")
      fflush(stdout)
    }

    let startFrame = NSRect(x: posInfo.cgPoint.x, y: appKitY + 8, width: pillW, height: pillH)
    panel = ToastPanel(
      contentRect: startFrame,
      styleMask: [.borderless, .nonactivatingPanel],
      backing: .buffered,
      defer: false
    )
    panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.floatingWindow)) + 2)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = true
    panel.hidesOnDeactivate = false
    panel.ignoresMouseEvents = false
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    panel.alphaValue = 0.0

    let root = ToastPillView(frame: NSRect(x: 0, y: 0, width: pillW, height: pillH))
    root.wantsLayer = true
    root.layer?.cornerRadius = pillH * 0.5
    root.layer?.masksToBounds = true
    root.layer?.backgroundColor = isDark
      ? NSColor(calibratedRed: 0.14, green: 0.145, blue: 0.16, alpha: 0.96).cgColor
      : NSColor(calibratedRed: 0.985, green: 0.985, blue: 0.99, alpha: 0.97).cgColor
    root.layer?.borderWidth = 1.0
    root.layer?.borderColor = (cfg.state == "error")
      ? accent.withAlphaComponent(0.75).cgColor
      : (isDark ? NSColor(white: 1.0, alpha: 0.16).cgColor : NSColor(white: 0.0, alpha: 0.14).cgColor)

    // Subtle colored status dot
    let dot = NSView(frame: NSRect(x: padL, y: (pillH - dotSz) * 0.5, width: dotSz, height: dotSz))
    dot.wantsLayer = true
    dot.layer?.cornerRadius = dotSz * 0.5
    dot.layer?.backgroundColor = accent.cgColor
    root.addSubview(dot)

    // Crisp message text
    var curX = padL + dotSz + gap
    let textField = NSTextField(labelWithString: cfg.message)
    textField.font = msgFont
    textField.textColor = isDark ? NSColor(white: 0.95, alpha: 1.0) : NSColor(white: 0.12, alpha: 1.0)
    textField.lineBreakMode = .byTruncatingTail
    textField.frame = NSRect(x: curX, y: (pillH - 17) * 0.5, width: textW, height: 17)
    root.addSubview(textField)
    curX += textW + gap

    // Optional warnings badge
    if warnBtnW > 0 {
      let wb = NSButton(frame: NSRect(x: curX, y: (pillH - 22) * 0.5, width: warnBtnW, height: 22))
      wb.title = warnText
      wb.font = btnFont
      wb.isBordered = false
      wb.wantsLayer = true
      wb.layer?.cornerRadius = 11
      wb.layer?.backgroundColor = NSColor(calibratedRed: 0.92, green: 0.62, blue: 0.15, alpha: 0.22).cgColor
      wb.contentTintColor = isDark
        ? NSColor(calibratedRed: 0.98, green: 0.74, blue: 0.30, alpha: 1.0)
        : NSColor(calibratedRed: 0.68, green: 0.40, blue: 0.0, alpha: 1.0)
      wb.target = self
      wb.action = #selector(onWarningsClicked)
      root.addSubview(wb)
      curX += warnBtnW + 6
    }

    // Optional Action button (e.g. "Open Folder")
    if actionBtnW > 0 {
      let ab = NSButton(frame: NSRect(x: curX, y: (pillH - 22) * 0.5, width: actionBtnW, height: 22))
      ab.title = cfg.actionLabel
      ab.font = btnFont
      ab.isBordered = false
      ab.wantsLayer = true
      ab.layer?.cornerRadius = 11
      ab.layer?.backgroundColor = accent.withAlphaComponent(isDark ? 0.26 : 0.16).cgColor
      ab.contentTintColor = isDark ? NSColor.white : accent.blended(withFraction: 0.35, of: .black)
      ab.target = self
      ab.action = #selector(onActionClicked)
      root.addSubview(ab)
      curX += actionBtnW + 6
    }

    // Close × button
    let closeBtn = NSButton(frame: NSRect(x: pillW - padR - closeW, y: (pillH - 20) * 0.5, width: closeW, height: 20))
    closeBtn.title = "×"
    closeBtn.font = NSFont.systemFont(ofSize: 15, weight: .regular)
    closeBtn.isBordered = false
    closeBtn.contentTintColor = isDark ? NSColor(white: 0.65, alpha: 1.0) : NSColor(white: 0.45, alpha: 1.0)
    closeBtn.target = self
    closeBtn.action = #selector(onCloseClicked)
    root.addSubview(closeBtn)

    root.onHoverChanged = { [weak self] hovering in
      guard let self = self, !self.isDismissing else { return }
      if hovering {
        self.dismissTimer?.invalidate()
        self.dismissTimer = nil
      } else {
        self.scheduleDismiss(ms: 1400)
      }
    }
    root.onClickDismiss = { [weak self] in
      self?.fadeOutAndExit()
    }

    panel.contentView = root
    panel.orderFrontRegardless()

    // Slide-down + fade-in animation (140 ms)
    NSAnimationContext.runAnimationGroup { ctx in
      ctx.duration = 0.14
      ctx.timingFunction = CAMediaTimingFunction(name: .easeOut)
      panel.animator().alphaValue = 1.0
      panel.animator().setFrame(NSRect(x: posInfo.cgPoint.x, y: appKitY, width: pillW, height: pillH), display: true)
    }

    // Dismiss immediately if user switches away from Adobe Illustrator
    NSWorkspace.shared.notificationCenter.addObserver(
      self,
      selector: #selector(onAppActivated(_:)),
      name: NSWorkspace.didActivateApplicationNotification,
      object: nil
    )

    scheduleDismiss(ms: cfg.durationMs)
  }

  func scheduleDismiss(ms: Int) {
    dismissTimer?.invalidate()
    dismissTimer = Timer.scheduledTimer(withTimeInterval: Double(ms) / 1000.0, repeats: false) { [weak self] _ in
      self?.fadeOutAndExit()
    }
  }

  @objc func onAppActivated(_ note: Notification) {
    // Grace period right after spawn so CEP button clicks / host transitions never cancel the toast
    if Date().timeIntervalSince(startedAt) < 0.75 { return }
    if let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
      let name = app.localizedName ?? ""
      let bid = app.bundleIdentifier ?? ""
      let isAdobe = name.localizedCaseInsensitiveContains("Illustrator")
        || name.localizedCaseInsensitiveContains("CEP")
        || name.localizedCaseInsensitiveContains("Adobe")
        || bid.localizedCaseInsensitiveContains("adobe")
      if !isAdobe {
        fadeOutAndExit()
      }
    }
  }

  @objc func onActionClicked() {
    print("ACTION")
    fflush(stdout)
    fadeOutAndExit()
  }

  @objc func onWarningsClicked() {
    print("WARNINGS")
    fflush(stdout)
    fadeOutAndExit()
  }

  @objc func onCloseClicked() {
    fadeOutAndExit()
  }

  func fadeOutAndExit() {
    if isDismissing { return }
    isDismissing = true
    dismissTimer?.invalidate()
    NSAnimationContext.runAnimationGroup({ ctx in
      ctx.duration = 0.16
      ctx.timingFunction = CAMediaTimingFunction(name: .easeIn)
      panel.animator().alphaValue = 0.0
      var f = panel.frame
      f.origin.y = targetOriginY + 6
      panel.animator().setFrame(f, display: true)
    }, completionHandler: {
      cleanupPidFile()
      NSApp.terminate(nil)
    })
  }
}

let config = parseArgs()
if config.message.isEmpty { exit(0) }

replacePreviousInstance()
signal(SIGTERM) { _ in
  cleanupPidFile()
  exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let controller = ToastController(config: config)
controller.show()
app.run()
