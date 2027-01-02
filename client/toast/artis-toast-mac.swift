import Cocoa
import CoreGraphics
import Foundation

// ============================================================================
// ARTIS NATIVE NON-ACTIVATING ILLUSTRATOR CANVAS TOAST HUD (macOS)
// - Compiled with embedded LSUIElement Info.plist + .accessory policy so it
//   NEVER steals app activation or triggers Illustrator hidesOnDeactivate!
// - Authentic macOS vibrancy (NSVisualEffectView) + SF Symbols + Adobe Spectrum
//   palette matching Illustrator Light/Dark chrome seamlessly.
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
  var outPath: String = ""        // Optional reply file for ACTION / WARNINGS clicks when launched via open -g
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
    case "--out":
      cfg.outPath = next; i += 2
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

func computeToastPosition(pillW: CGFloat, pillH: CGFloat, avoidRect: CGRect?) -> (cgPoint: CGPoint, mainWin: CGRect) {
  let primaryScreen = NSScreen.screens.first?.frame ?? CGRect(x: 0, y: 0, width: 1440, height: 900)
  var mainWin = CGRect(x: 0, y: 28, width: primaryScreen.width, height: primaryScreen.height - 28)
  var panels: [CGRect] = []

  if let geo = findIllustratorGeometry() {
    mainWin = geo.mainWin
    panels = geo.panels
  }

  var leftLimit = mainWin.minX
  var rightLimit = mainWin.maxX
  var detectedCanvasTop: CGFloat? = nil

  for p in panels {
    if p.maxX <= mainWin.minX || p.minX >= mainWin.maxX || p.maxY <= mainWin.minY || p.minY >= mainWin.maxY {
      continue
    }
    if p.minX <= mainWin.minX + 25 && p.width < 120 && p.height > 260 {
      leftLimit = max(leftLimit, p.maxX)
      if p.minY >= mainWin.minY + 40 && p.minY <= mainWin.minY + 140 {
        detectedCanvasTop = max(detectedCanvasTop ?? p.minY, p.minY)
      }
    } else if p.maxX >= mainWin.maxX - 25 && p.width < 420 && p.height > 260 {
      rightLimit = min(rightLimit, p.minX)
      if p.minY >= mainWin.minY + 40 && p.minY <= mainWin.minY + 140 {
        detectedCanvasTop = max(detectedCanvasTop ?? p.minY, p.minY)
      }
    }
  }

  let canvasTopY = (detectedCanvasTop ?? (mainWin.minY + 62)) + 10
  var toastX: CGFloat
  if (rightLimit - leftLimit) >= pillW + 40 {
    toastX = leftLimit + ((rightLimit - leftLimit) - pillW) * 0.5
  } else {
    toastX = mainWin.minX + (mainWin.width - pillW) * 0.5
  }

  var toastY = canvasTopY
  let probeBand = CGRect(x: toastX - 6, y: toastY - 4, width: pillW + 12, height: pillH + 8)

  var avoidList: [CGRect] = []
  if let ar = avoidRect { avoidList.append(ar) }
  for p in panels {
    if p.width > 300 && p.height < 230 && p.minY < mainWin.minY + 260 {
      avoidList.append(p)
    }
  }
  for a in avoidList {
    if probeBand.intersects(a) && (a.maxY + 10) < (mainWin.maxY - pillH - 40) {
      toastY = max(toastY, a.maxY + 10)
    }
  }

  let clampedX = max(mainWin.minX + 12, min(toastX, mainWin.maxX - pillW - 12))
  let clampedY = max(mainWin.minY + 58, min(toastY, mainWin.maxY - pillH - 12))
  return (CGPoint(x: clampedX, y: clampedY), mainWin)
}

class ToastPanel: NSPanel {
  override var canBecomeKey: Bool { return false }
  override var canBecomeMain: Bool { return false }
  override var becomesKeyOnlyIfNeeded: Bool {
    get { return true }
    set {}
  }
  override func sendEvent(_ event: NSEvent) {
    // Prevent clicking buttons on the non-activating HUD from ever activating ArtisToast
    if event.type == .leftMouseDown {
      NSApp.preventWindowOrdering()
    }
    super.sendEvent(event)
  }
}

class HoverButton: NSButton {
  var hoverBg: CGColor?
  var normalBg: CGColor?
  private var ta: NSTrackingArea?

  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    if let old = ta { removeTrackingArea(old) }
    let area = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil)
    addTrackingArea(area)
    ta = area
  }

  override func mouseEntered(with event: NSEvent) {
    if let h = hoverBg { layer?.backgroundColor = h }
  }

  override func mouseExited(with event: NSEvent) {
    layer?.backgroundColor = normalBg
  }
}

class ToastCardView: NSVisualEffectView {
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

  func stateMeta(isDark: Bool) -> (color: NSColor, symbol: String) {
    switch cfg.state {
    case "success":
      let c = isDark
        ? NSColor(calibratedRed: 0.20, green: 0.78, blue: 0.50, alpha: 1.0)
        : NSColor(calibratedRed: 0.08, green: 0.56, blue: 0.36, alpha: 1.0)
      return (c, "checkmark.circle.fill")
    case "error":
      let c = isDark
        ? NSColor(calibratedRed: 0.94, green: 0.33, blue: 0.35, alpha: 1.0)
        : NSColor(calibratedRed: 0.82, green: 0.16, blue: 0.20, alpha: 1.0)
      return (c, "xmark.circle.fill")
    case "warning":
      let c = isDark
        ? NSColor(calibratedRed: 0.95, green: 0.64, blue: 0.18, alpha: 1.0)
        : NSColor(calibratedRed: 0.78, green: 0.44, blue: 0.06, alpha: 1.0)
      return (c, "exclamationmark.triangle.fill")
    default:
      let c = isDark
        ? NSColor(calibratedRed: 0.28, green: 0.58, blue: 0.96, alpha: 1.0)
        : NSColor(calibratedRed: 0.08, green: 0.45, blue: 0.90, alpha: 1.0)
      return (c, "info.circle.fill")
    }
  }

  func show() {
    let isDark = (cfg.theme != "light")
    let meta = stateMeta(isDark: isDark)
    let accent = meta.color

    let cardH: CGFloat = 30
    let padL: CGFloat = 10
    let padR: CGFloat = 6
    let iconSz: CGFloat = 14
    let gap: CGFloat = 7

    let msgFont = NSFont.systemFont(ofSize: 11.5, weight: .medium)
    let btnFont = NSFont.systemFont(ofSize: 10.5, weight: .semibold)

    let maxTextW: CGFloat = 430
    let rawTextW = ceil((cfg.message as NSString).size(withAttributes: [.font: msgFont]).width)
    let textW = min(maxTextW, max(56, rawTextW + 4))

    var warnBtnW: CGFloat = 0
    let warnText = cfg.warnCount > 0 ? "⚠ \(cfg.warnCount)" : ""
    if cfg.warnCount > 0 {
      warnBtnW = ceil((warnText as NSString).size(withAttributes: [.font: btnFont]).width) + 12
    }

    var actionBtnW: CGFloat = 0
    if !cfg.actionLabel.isEmpty {
      actionBtnW = ceil((cfg.actionLabel as NSString).size(withAttributes: [.font: btnFont]).width) + 14
    }

    let divW: CGFloat = 1
    let closeW: CGFloat = 18
    var cardW = padL + iconSz + gap + textW + 8 + divW + 5 + closeW + padR
    if warnBtnW > 0 { cardW += warnBtnW + 5 }
    if actionBtnW > 0 { cardW += actionBtnW + 5 }
    cardW = min(620, max(150, cardW))

    let posInfo = computeToastPosition(pillW: cardW, pillH: cardH, avoidRect: cfg.avoidRect)
    let primaryScreenH = NSScreen.screens.first?.frame.height ?? 1080
    let appKitY = primaryScreenH - posInfo.cgPoint.y - cardH
    targetOriginY = appKitY

    if cfg.debugPrint {
      print("ARTIS_TOAST_POS x=\(Int(posInfo.cgPoint.x)) y=\(Int(posInfo.cgPoint.y)) w=\(Int(cardW)) h=\(Int(cardH))")
      fflush(stdout)
    }

    let startFrame = NSRect(x: posInfo.cgPoint.x, y: appKitY + 5, width: cardW, height: cardH)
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
    panel.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)

    // Native macOS frosted glass vibrancy HUD matching Illustrator Spectrum Light/Dark
    let root = ToastCardView(frame: NSRect(x: 0, y: 0, width: cardW, height: cardH))
    root.material = isDark ? .hudWindow : .popover
    root.blendingMode = .behindWindow
    root.state = .active
    root.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
    root.wantsLayer = true
    root.layer?.cornerRadius = 8.0
    root.layer?.masksToBounds = true
    root.layer?.borderWidth = 1.0
    if cfg.state == "error" {
      root.layer?.borderColor = accent.withAlphaComponent(isDark ? 0.55 : 0.45).cgColor
    } else if cfg.state == "warning" {
      root.layer?.borderColor = accent.withAlphaComponent(isDark ? 0.48 : 0.38).cgColor
    } else {
      root.layer?.borderColor = isDark
        ? NSColor(white: 1.0, alpha: 0.14).cgColor
        : NSColor(white: 0.0, alpha: 0.13).cgColor
    }

    // Crisp native SF Symbol status icon (falls back to refined dot on macOS < 11)
    if #available(macOS 11.0, *),
       let img = NSImage(systemSymbolName: meta.symbol, accessibilityDescription: cfg.state) {
      let symCfg = NSImage.SymbolConfiguration(pointSize: 12.5, weight: .semibold)
      let styled = img.withSymbolConfiguration(symCfg) ?? img
      let iv = NSImageView(frame: NSRect(x: padL, y: (cardH - iconSz) * 0.5, width: iconSz, height: iconSz))
      iv.image = styled
      iv.contentTintColor = accent
      root.addSubview(iv)
    } else {
      let dot = NSView(frame: NSRect(x: padL + 3, y: (cardH - 8) * 0.5, width: 8, height: 8))
      dot.wantsLayer = true
      dot.layer?.cornerRadius = 4
      dot.layer?.backgroundColor = accent.cgColor
      root.addSubview(dot)
    }

    // Message label (true native macOS SF Pro text)
    var curX = padL + iconSz + gap
    let textField = NSTextField(labelWithString: cfg.message)
    textField.font = msgFont
    textField.textColor = isDark ? NSColor(white: 0.94, alpha: 1.0) : NSColor(white: 0.12, alpha: 1.0)
    textField.lineBreakMode = .byTruncatingTail
    textField.frame = NSRect(x: curX, y: (cardH - 16) * 0.5, width: textW, height: 16)
    root.addSubview(textField)
    curX += textW + 8

    // Optional warning count pill
    if warnBtnW > 0 {
      let wb = HoverButton(frame: NSRect(x: curX, y: (cardH - 20) * 0.5, width: warnBtnW, height: 20))
      wb.title = warnText
      wb.font = btnFont
      wb.isBordered = false
      wb.wantsLayer = true
      wb.layer?.cornerRadius = 5
      wb.normalBg = NSColor(calibratedRed: 0.92, green: 0.62, blue: 0.15, alpha: isDark ? 0.22 : 0.16).cgColor
      wb.hoverBg = NSColor(calibratedRed: 0.92, green: 0.62, blue: 0.15, alpha: isDark ? 0.34 : 0.26).cgColor
      wb.layer?.backgroundColor = wb.normalBg
      wb.contentTintColor = isDark
        ? NSColor(calibratedRed: 0.98, green: 0.76, blue: 0.32, alpha: 1.0)
        : NSColor(calibratedRed: 0.68, green: 0.38, blue: 0.02, alpha: 1.0)
      wb.target = self
      wb.action = #selector(onWarningsClicked)
      root.addSubview(wb)
      curX += warnBtnW + 5
    }

    // Optional Action button (Adobe Spectrum subtle pill)
    if actionBtnW > 0 {
      let ab = HoverButton(frame: NSRect(x: curX, y: (cardH - 20) * 0.5, width: actionBtnW, height: 20))
      ab.title = cfg.actionLabel
      ab.font = btnFont
      ab.isBordered = false
      ab.wantsLayer = true
      ab.layer?.cornerRadius = 5
      ab.normalBg = isDark ? NSColor(white: 1.0, alpha: 0.12).cgColor : NSColor(white: 0.0, alpha: 0.07).cgColor
      ab.hoverBg = isDark ? NSColor(white: 1.0, alpha: 0.20).cgColor : NSColor(white: 0.0, alpha: 0.13).cgColor
      ab.layer?.backgroundColor = ab.normalBg
      ab.contentTintColor = isDark ? NSColor(white: 0.96, alpha: 1.0) : NSColor(white: 0.14, alpha: 1.0)
      ab.target = self
      ab.action = #selector(onActionClicked)
      root.addSubview(ab)
      curX += actionBtnW + 5
    }

    // Subtle native 1px vertical hairline divider
    let divider = NSView(frame: NSRect(x: cardW - padR - closeW - 5 - divW, y: (cardH - 14) * 0.5, width: divW, height: 14))
    divider.wantsLayer = true
    divider.layer?.backgroundColor = isDark
      ? NSColor(white: 1.0, alpha: 0.12).cgColor
      : NSColor(white: 0.0, alpha: 0.10).cgColor
    root.addSubview(divider)

    // Clean native close button with hover pill
    let closeBtn = HoverButton(frame: NSRect(x: cardW - padR - closeW, y: (cardH - 18) * 0.5, width: closeW, height: 18))
    closeBtn.isBordered = false
    closeBtn.wantsLayer = true
    closeBtn.layer?.cornerRadius = 4
    closeBtn.normalBg = NSColor.clear.cgColor
    closeBtn.hoverBg = isDark ? NSColor(white: 1.0, alpha: 0.12).cgColor : NSColor(white: 0.0, alpha: 0.08).cgColor
    closeBtn.layer?.backgroundColor = closeBtn.normalBg
    if #available(macOS 11.0, *),
       let xImg = NSImage(systemSymbolName: "xmark", accessibilityDescription: "Dismiss") {
      closeBtn.image = xImg.withSymbolConfiguration(NSImage.SymbolConfiguration(pointSize: 9.0, weight: .semibold))
      closeBtn.title = ""
    } else {
      closeBtn.title = "×"
      closeBtn.font = NSFont.systemFont(ofSize: 13, weight: .regular)
    }
    closeBtn.contentTintColor = isDark ? NSColor(white: 0.68, alpha: 1.0) : NSColor(white: 0.42, alpha: 1.0)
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

    // Crisp 120ms native fade + gentle settle
    NSAnimationContext.runAnimationGroup { ctx in
      ctx.duration = 0.12
      ctx.timingFunction = CAMediaTimingFunction(name: .easeOut)
      panel.animator().alphaValue = 1.0
      panel.animator().setFrame(NSRect(x: posInfo.cgPoint.x, y: appKitY, width: cardW, height: cardH), display: true)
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

  func emitSignal(_ token: String) {
    if !cfg.outPath.isEmpty {
      try? token.write(toFile: cfg.outPath, atomically: true, encoding: .utf8)
    }
    print(token)
    fflush(stdout)
  }

  @objc func onActionClicked() {
    emitSignal("ACTION")
    fadeOutAndExit()
  }

  @objc func onWarningsClicked() {
    emitSignal("WARNINGS")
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
      ctx.duration = 0.14
      ctx.timingFunction = CAMediaTimingFunction(name: .easeIn)
      panel.animator().alphaValue = 0.0
      var f = panel.frame
      f.origin.y = targetOriginY + 4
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
