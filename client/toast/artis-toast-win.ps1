# ============================================================================
# ARTIS NATIVE NON-ACTIVATING ILLUSTRATOR CANVAS TOAST HUD (Windows)
# - Zero focus stealing (WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW)
# - Native Win11 / Adobe Illustrator Spectrum 8px rounded card with crisp
#   status icon, anti-aliased border, subtle divider & clean hover buttons.
# - Emits "ACTION" or "WARNINGS" on stdout when clicked.
# ============================================================================
param(
  [string]$Msg = "",
  [string]$State = "idle",
  [string]$Theme = "dark",
  [int]$Ms = 3200,
  [string]$Action = "",
  [int]$Warns = 0,
  [string]$Avoid = ""
)

if ([string]::IsNullOrWhiteSpace($Msg)) { exit 0 }

$pidFile = Join-Path $env:TEMP "artis_toast_hud.pid"
if (Test-Path $pidFile) {
  try {
    $oldPid = [int](Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($oldPid -gt 1 -and $oldPid -ne $PID) {
      Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
    }
  } catch {}
}
try { Set-Content -Path $pidFile -Value $PID -Force } catch {}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class ArtisToastWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

  [DllImport("gdi32.dll")]
  public static extern IntPtr CreateRoundRectRgn(int x1, int y1, int x2, int y2, int cx, int cy);

  public static GraphicsPath CreateRoundedRectPath(float x, float y, float w, float h, float r) {
    GraphicsPath p = new GraphicsPath();
    float d = r * 2f;
    p.AddArc(x, y, d, d, 180, 90);
    p.AddArc(x + w - d, y, d, d, 270, 90);
    p.AddArc(x + w - d, y + h - d, d, d, 0, 90);
    p.AddArc(x, y + h - d, d, d, 90, 90);
    p.CloseFigure();
    return p;
  }
}

public class NonActivatingToastForm : Form {
  public NonActivatingToastForm() {
    this.DoubleBuffered = true;
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080; // WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW
      return cp;
    }
  }
}
"@ -ReferencedAssemblies System.Windows.Forms, System.Drawing

# Find Illustrator main window rect
$winL = 0; $winT = 0; $winW = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Width; $winH = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea.Height
$ilstProc = Get-Process -Name "Illustrator" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
if ($ilstProc) {
  $r = New-Object ArtisToastWin32+RECT
  if ([ArtisToastWin32]::GetWindowRect($ilstProc.MainWindowHandle, [ref]$r)) {
    if (($r.Right - $r.Left) -gt 200 -and ($r.Bottom - $r.Top) -gt 200) {
      $winL = $r.Left; $winT = $r.Top; $winW = $r.Right - $r.Left; $winH = $r.Bottom - $r.Top
    }
  }
}

$isDark = ($Theme -ne "light")
$bgColor = if ($isDark) { [System.Drawing.Color]::FromArgb(44, 44, 46) } else { [System.Drawing.Color]::FromArgb(246, 246, 248) }
$fgColor = if ($isDark) { [System.Drawing.Color]::FromArgb(240, 240, 242) } else { [System.Drawing.Color]::FromArgb(30, 30, 34) }
$divColor = if ($isDark) { [System.Drawing.Color]::FromArgb(72, 72, 76) } else { [System.Drawing.Color]::FromArgb(214, 214, 218) }
$accentColor = switch ($State) {
  "success" { if ($isDark) { [System.Drawing.Color]::FromArgb(52, 199, 128) } else { [System.Drawing.Color]::FromArgb(20, 142, 92) } }
  "error"   { if ($isDark) { [System.Drawing.Color]::FromArgb(240, 84, 90) } else { [System.Drawing.Color]::FromArgb(208, 40, 50) } }
  "warning" { if ($isDark) { [System.Drawing.Color]::FromArgb(242, 164, 46) } else { [System.Drawing.Color]::FromArgb(198, 112, 16) } }
  default   { if ($isDark) { [System.Drawing.Color]::FromArgb(72, 148, 245) } else { [System.Drawing.Color]::FromArgb(20, 115, 230) } }
}
$borderColor = if ($State -eq "error") {
  $accentColor
} elseif ($isDark) {
  [System.Drawing.Color]::FromArgb(74, 74, 78)
} else {
  [System.Drawing.Color]::FromArgb(206, 208, 214)
}

$fontMsg = New-Object System.Drawing.Font("Segoe UI", 9.0, [System.Drawing.FontStyle]::Regular)
$fontBtn = New-Object System.Drawing.Font("Segoe UI", 8.2, [System.Drawing.FontStyle]::Bold)
$textSize = [System.Windows.Forms.TextRenderer]::MeasureText($Msg, $fontMsg)
$textW = [Math]::Min(430, [Math]::Max(64, $textSize.Width + 6))

$warnW = 0
if ($Warns -gt 0) { $warnW = [System.Windows.Forms.TextRenderer]::MeasureText("⚠ $Warns", $fontBtn).Width + 12 }
$actW = 0
if (-not [string]::IsNullOrWhiteSpace($Action)) { $actW = [System.Windows.Forms.TextRenderer]::MeasureText($Action, $fontBtn).Width + 14 }

$cardH = 30
$cardW = 10 + 14 + 7 + $textW + 8 + 1 + 5 + 18 + 6
if ($warnW -gt 0) { $cardW += $warnW + 5 }
if ($actW -gt 0) { $cardW += $actW + 5 }
$cardW = [Math]::Min([Math]::Max(155, $cardW), [Math]::Max(200, $winW - 60))

$posX = [int]($winL + ($winW - $cardW) / 2)
$posY = [int]($winT + 114)

if (-not [string]::IsNullOrWhiteSpace($Avoid)) {
  $ap = $Avoid.Split(",")
  if ($ap.Length -eq 4) {
    try {
      $ax = [double]$ap[0]; $ay = [double]$ap[1]; $aw = [double]$ap[2]; $ah = [double]$ap[3]
      if ($aw -gt 300 -and $ah -lt 230 -and $ay -lt ($winT + 260) -and ($ax + $aw) -gt $posX -and $ax -lt ($posX + $cardW)) {
        if (($ay + $ah + 10) -gt $posY) { $posY = [int]($ay + $ah + 10) }
      }
    } catch {}
  }
}

$form = New-Object NonActivatingToastForm
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Location = New-Object System.Drawing.Point($posX, $posY)
$form.Size = New-Object System.Drawing.Size($cardW, $cardH)
$form.BackColor = $bgColor
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.Opacity = 0.97
$form.Region = [System.Drawing.Region]::FromHrgn([ArtisToastWin32]::CreateRoundRectRgn(0, 0, $cardW + 1, $cardH + 1, 14, 14))

$form.Add_Paint({
  param($s, $e)
  $g = $e.Graphics
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

  # Anti-aliased 1px rounded card border
  $path = [ArtisToastWin32]::CreateRoundedRectPath(0.5, 0.5, $cardW - 1.5, $cardH - 1.5, 7)
  $pen = New-Object System.Drawing.Pen($borderColor, 1)
  $g.DrawPath($pen, $path)
  $pen.Dispose()
  $path.Dispose()

  # Crisp status circle + glyph (check / X / ! / i)
  $brush = New-Object System.Drawing.SolidBrush($accentColor)
  $g.FillEllipse($brush, 10, 8, 14, 14)
  $brush.Dispose()
  $glyphPen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 1.6)
  $glyphPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $glyphPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  if ($State -eq "success") {
    $g.DrawLine($glyphPen, 13.5, 15.2, 16.0, 17.6)
    $g.DrawLine($glyphPen, 16.0, 17.6, 20.4, 12.6)
  } elseif ($State -eq "error") {
    $g.DrawLine($glyphPen, 14.0, 12.0, 20.0, 18.0)
    $g.DrawLine($glyphPen, 20.0, 12.0, 14.0, 18.0)
  } elseif ($State -eq "warning") {
    $g.DrawLine($glyphPen, 17.0, 11.4, 17.0, 15.8)
    $g.DrawLine($glyphPen, 17.0, 18.0, 17.0, 18.4)
  } else {
    $g.DrawLine($glyphPen, 17.0, 14.0, 17.0, 18.2)
    $g.DrawLine($glyphPen, 17.0, 11.6, 17.0, 12.0)
  }
  $glyphPen.Dispose()

  # Subtle vertical divider before close button
  $divX = $cardW - 6 - 18 - 5 - 1
  $divPen = New-Object System.Drawing.Pen($divColor, 1)
  $g.DrawLine($divPen, $divX, 8, $divX, $cardH - 8)
  $divPen.Dispose()
})

$curX = 31
$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = $Msg
$lbl.Font = $fontMsg
$lbl.ForeColor = $fgColor
$lbl.BackColor = [System.Drawing.Color]::Transparent
$lbl.AutoEllipsis = $true
$lbl.Location = New-Object System.Drawing.Point($curX, 7)
$lbl.Size = New-Object System.Drawing.Size($textW, 16)
$lbl.Add_Click({ $form.Close() })
$form.Controls.Add($lbl)
$curX += $textW + 8

if ($warnW -gt 0) {
  $wb = New-Object System.Windows.Forms.Button
  $wb.Text = "⚠ $Warns"
  $wb.Font = $fontBtn
  $wb.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $wb.FlatAppearance.BorderSize = 0
  $wb.BackColor = [System.Drawing.Color]::FromArgb(55, 235, 160, 42)
  $wb.ForeColor = $accentColor
  $wb.Location = New-Object System.Drawing.Point($curX, 5)
  $wb.Size = New-Object System.Drawing.Size($warnW, 20)
  $wb.Add_Click({ [Console]::Out.WriteLine("WARNINGS"); $form.Close() })
  $form.Controls.Add($wb)
  $curX += $warnW + 5
}

if ($actW -gt 0) {
  $ab = New-Object System.Windows.Forms.Button
  $ab.Text = $Action
  $ab.Font = $fontBtn
  $ab.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $ab.FlatAppearance.BorderSize = 0
  $ab.BackColor = if ($isDark) { [System.Drawing.Color]::FromArgb(64, 66, 72) } else { [System.Drawing.Color]::FromArgb(228, 230, 235) }
  $ab.ForeColor = $fgColor
  $ab.Location = New-Object System.Drawing.Point($curX, 5)
  $ab.Size = New-Object System.Drawing.Size($actW, 20)
  $ab.Add_Click({ [Console]::Out.WriteLine("ACTION"); $form.Close() })
  $form.Controls.Add($ab)
  $curX += $actW + 5
}

$closeBtn = New-Object System.Windows.Forms.Label
$closeBtn.Text = "×"
$closeBtn.Font = New-Object System.Drawing.Font("Segoe UI", 10.5)
$closeBtn.ForeColor = [System.Drawing.Color]::Gray
$closeBtn.BackColor = [System.Drawing.Color]::Transparent
$closeBtn.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$closeBtn.Location = New-Object System.Drawing.Point(($cardW - 24), 5)
$closeBtn.Size = New-Object System.Drawing.Size(18, 20)
$closeBtn.Cursor = [System.Windows.Forms.Cursors]::Hand
$closeBtn.Add_Click({ $form.Close() })
$form.Controls.Add($closeBtn)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(1200, [Math]::Min(15000, $Ms))
$timer.Add_Tick({
  $timer.Stop()
  $form.Close()
})

$watchTimer = New-Object System.Windows.Forms.Timer
$watchTimer.Interval = 350
$watchTimer.Add_Tick({
  try {
    $fg = [ArtisToastWin32]::GetForegroundWindow()
    if ($fg -ne [IntPtr]::Zero) {
      [uint32]$fgPid = 0
      [ArtisToastWin32]::GetWindowThreadProcessId($fg, [ref]$fgPid) | Out-Null
      if ($fgPid -gt 0 -and $fgPid -ne $PID) {
        $p = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName -notmatch "Illustrator|CEP|Adobe") {
          $watchTimer.Stop()
          $form.Close()
        }
      }
    }
  } catch {}
})

$form.Add_Shown({
  $timer.Start()
  $watchTimer.Start()
})
$form.Add_FormClosed({
  try {
    if ((Test-Path $pidFile) -and ((Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) -eq "$PID")) {
      Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    }
  } catch {}
})

[System.Windows.Forms.Application]::Run($form)
