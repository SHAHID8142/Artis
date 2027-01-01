# ============================================================================
# ARTIS NATIVE NON-ACTIVATING ILLUSTRATOR CANVAS TOAST HUD (Windows)
# - Zero focus stealing (WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW)
# - Centers cleanly at Top-Center of Illustrator's document canvas below the
#   menu/control/document-tab strip, avoiding top-docked Artis panels.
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
}

public class NonActivatingToastForm : Form {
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
$bgColor = if ($isDark) { [System.Drawing.Color]::FromArgb(36, 37, 41) } else { [System.Drawing.Color]::FromArgb(250, 250, 252) }
$fgColor = if ($isDark) { [System.Drawing.Color]::FromArgb(242, 242, 245) } else { [System.Drawing.Color]::FromArgb(28, 28, 32) }
$borderColor = if ($State -eq "error") { [System.Drawing.Color]::FromArgb(225, 72, 72) } elseif ($isDark) { [System.Drawing.Color]::FromArgb(72, 74, 80) } else { [System.Drawing.Color]::FromArgb(205, 208, 214) }
$dotColor = switch ($State) {
  "success" { [System.Drawing.Color]::FromArgb(46, 196, 110) }
  "error"   { [System.Drawing.Color]::FromArgb(232, 72, 72) }
  "warning" { [System.Drawing.Color]::FromArgb(235, 160, 42) }
  default   { [System.Drawing.Color]::FromArgb(75, 142, 245) }
}

$fontMsg = New-Object System.Drawing.Font("Segoe UI", 9.0, [System.Drawing.FontStyle]::Regular)
$fontBtn = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$textSize = [System.Windows.Forms.TextRenderer]::MeasureText($Msg, $fontMsg)
$textW = [Math]::Min(420, [Math]::Max(70, $textSize.Width + 6))

$warnW = 0
if ($Warns -gt 0) { $warnW = [System.Windows.Forms.TextRenderer]::MeasureText("⚠ $Warns", $fontBtn).Width + 14 }
$actW = 0
if (-not [string]::IsNullOrWhiteSpace($Action)) { $actW = [System.Windows.Forms.TextRenderer]::MeasureText($Action, $fontBtn).Width + 16 }

$pillH = 34
$pillW = 14 + 8 + 8 + $textW + 8 + 20 + 8
if ($warnW -gt 0) { $pillW += $warnW + 6 }
if ($actW -gt 0) { $pillW += $actW + 6 }
$pillW = [Math]::Min([Math]::Max(170, $pillW), [Math]::Max(200, $winW - 60))

$posX = [int]($winL + ($winW - $pillW) / 2)
$posY = [int]($winT + 114) # Cleanly below Windows Illustrator menu + control bar + document tabs

# Avoid top-docked Artis panel if passed
if (-not [string]::IsNullOrWhiteSpace($Avoid)) {
  $ap = $Avoid.Split(",")
  if ($ap.Length -eq 4) {
    try {
      $ax = [double]$ap[0]; $ay = [double]$ap[1]; $aw = [double]$ap[2]; $ah = [double]$ap[3]
      if ($aw -gt 300 -and $ah -lt 230 -and $ay -lt ($winT + 260) -and ($ax + $aw) -gt $posX -and $ax -lt ($posX + $pillW)) {
        if (($ay + $ah + 10) -gt $posY) { $posY = [int]($ay + $ah + 10) }
      }
    } catch {}
  }
}

$form = New-Object NonActivatingToastForm
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Location = New-Object System.Drawing.Point($posX, $posY)
$form.Size = New-Object System.Drawing.Size($pillW, $pillH)
$form.BackColor = $bgColor
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.Opacity = 0.96
$form.Region = [System.Drawing.Region]::FromHrgn([ArtisToastWin32]::CreateRoundRectRgn(0, 0, $pillW, $pillH, $pillH, $pillH))

$form.Add_Paint({
  param($s, $e)
  $e.Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $brush = New-Object System.Drawing.SolidBrush($dotColor)
  $e.Graphics.FillEllipse($brush, 12, 13, 8, 8)
  $brush.Dispose()
  $pen = New-Object System.Drawing.Pen($borderColor, 1)
  $e.Graphics.DrawRectangle($pen, 0, 0, $pillW - 1, $pillH - 1)
  $pen.Dispose()
})

$curX = 28
$lbl = New-Object System.Windows.Forms.Label
$lbl.Text = $Msg
$lbl.Font = $fontMsg
$lbl.ForeColor = $fgColor
$lbl.BackColor = [System.Drawing.Color]::Transparent
$lbl.AutoEllipsis = $true
$lbl.Location = New-Object System.Drawing.Point($curX, 8)
$lbl.Size = New-Object System.Drawing.Size($textW, 18)
$lbl.Add_Click({ $form.Close() })
$form.Controls.Add($lbl)
$curX += $textW + 8

if ($warnW -gt 0) {
  $wb = New-Object System.Windows.Forms.Button
  $wb.Text = "⚠ $Warns"
  $wb.Font = $fontBtn
  $wb.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $wb.FlatAppearance.BorderSize = 0
  $wb.BackColor = [System.Drawing.Color]::FromArgb(70, 235, 160, 42)
  $wb.ForeColor = [System.Drawing.Color]::FromArgb(235, 160, 42)
  $wb.Location = New-Object System.Drawing.Point($curX, 6)
  $wb.Size = New-Object System.Drawing.Size($warnW, 22)
  $wb.Add_Click({ [Console]::Out.WriteLine("WARNINGS"); $form.Close() })
  $form.Controls.Add($wb)
  $curX += $warnW + 6
}

if ($actW -gt 0) {
  $ab = New-Object System.Windows.Forms.Button
  $ab.Text = $Action
  $ab.Font = $fontBtn
  $ab.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
  $ab.FlatAppearance.BorderSize = 0
  $ab.BackColor = if ($isDark) { [System.Drawing.Color]::FromArgb(62, 66, 76) } else { [System.Drawing.Color]::FromArgb(228, 234, 244) }
  $ab.ForeColor = $fgColor
  $ab.Location = New-Object System.Drawing.Point($curX, 6)
  $ab.Size = New-Object System.Drawing.Size($actW, 22)
  $ab.Add_Click({ [Console]::Out.WriteLine("ACTION"); $form.Close() })
  $form.Controls.Add($ab)
  $curX += $actW + 6
}

$closeBtn = New-Object System.Windows.Forms.Label
$closeBtn.Text = "×"
$closeBtn.Font = New-Object System.Drawing.Font("Segoe UI", 11)
$closeBtn.ForeColor = [System.Drawing.Color]::Gray
$closeBtn.BackColor = [System.Drawing.Color]::Transparent
$closeBtn.Location = New-Object System.Drawing.Point(($pillW - 24), 5)
$closeBtn.Size = New-Object System.Drawing.Size(18, 22)
$closeBtn.Cursor = [System.Windows.Forms.Cursors]::Hand
$closeBtn.Add_Click({ $form.Close() })
$form.Controls.Add($closeBtn)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(1200, [Math]::Min(15000, $Ms))
$timer.Add_Tick({ $timer.Stop(); $form.Close() })

$form.Add_MouseEnter({ $timer.Stop() })
$form.Add_MouseLeave({ $timer.Interval = 1400; $timer.Start() })
$form.Add_Click({ $form.Close() })
$form.Add_Shown({ $timer.Start() })

[System.Windows.Forms.Application]::Run($form)
if (Test-Path $pidFile) {
  try {
    if ([int](Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) -eq $PID) {
      Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    }
  } catch {}
}
