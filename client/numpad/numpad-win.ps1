$ErrorActionPreference = "Stop"

$code = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public static class ArtisNumpadHook {
    private const int WH_KEYBOARD_LL = 13;
    private const int WM_KEYDOWN = 0x0100;

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);
    private static LowLevelKeyboardProc _proc = HookCallback;
    private static IntPtr _hookID = IntPtr.Zero;

    [StructLayout(LayoutKind.Sequential)]
    private struct GUITHREADINFO {
        public int cbSize;
        public int flags;
        public IntPtr hwndActive;
        public IntPtr hwndFocus;
        public IntPtr hwndCapture;
        public IntPtr hwndMenuOwner;
        public IntPtr hwndMoveSize;
        public IntPtr hwndCaret;
        public System.Drawing.Rectangle rcCaret;
    }

    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO lpgui);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    private static bool IsModifierDown() {
        int[] mods = { 0x10, 0x11, 0x12, 0x5B, 0x5C };
        foreach (int m in mods) {
            if ((GetAsyncKeyState(m) & 0x8000) != 0) return true;
        }
        return false;
    }

    private static bool IsIllustratorCanvasFocused() {
        IntPtr fg = GetForegroundWindow();
        if (fg == IntPtr.Zero) return false;

        uint pid = 0;
        uint tid = GetWindowThreadProcessId(fg, out pid);
        if (pid == 0) return false;

        try {
            Process p = Process.GetProcessById((int)pid);
            if (!p.ProcessName.Equals("Illustrator", StringComparison.OrdinalIgnoreCase)) {
                return false;
            }
        } catch {
            return false;
        }

        GUITHREADINFO info = new GUITHREADINFO();
        info.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
        if (GetGUIThreadInfo(tid, ref info) && info.hwndFocus != IntPtr.Zero) {
            StringBuilder cls = new StringBuilder(256);
            GetClassName(info.hwndFocus, cls, cls.Capacity);
            string clsName = cls.ToString();
            if (clsName.IndexOf("Edit", StringComparison.OrdinalIgnoreCase) >= 0 ||
                clsName.IndexOf("ComboBox", StringComparison.OrdinalIgnoreCase) >= 0) {
                return false;
            }
        }
        return true;
    }

    private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
        if (nCode >= 0 && wParam == (IntPtr)WM_KEYDOWN) {
            int vkCode = Marshal.ReadInt32(lParam);
            if (vkCode >= 0x61 && vkCode <= 0x69 && !IsModifierDown() && IsIllustratorCanvasFocused()) {
                int digit = vkCode - 0x60;
                Console.WriteLine("NUMPAD:" + digit);
                Console.Out.Flush();
            }
        }
        return CallNextHookEx(_hookID, nCode, wParam, lParam);
    }

    public static void Run() {
        using (Process curProcess = Process.GetCurrentProcess())
        using (ProcessModule curModule = curProcess.MainModule) {
            _hookID = SetWindowsHookEx(WH_KEYBOARD_LL, _proc, GetModuleHandle(curModule.ModuleName), 0);
        }
        if (_hookID == IntPtr.Zero) {
            Console.WriteLine("ERR:HOOK_FAILED");
            Console.Out.Flush();
            return;
        }
        Console.WriteLine("READY");
        Console.Out.Flush();
        Application.Run();
        UnhookWindowsHookEx(_hookID);
    }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Windows.Forms,System.Drawing
[ArtisNumpadHook]::Run()
