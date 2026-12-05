using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace ScreenAiMouseHookHelper
{
    internal sealed class HookConfig
    {
        public bool Enabled { get; private set; }
        public bool Exclusive { get; private set; }
        public bool CaptureMode { get; private set; }
        public bool TestMode { get; private set; }
        public HashSet<string> BoundButtons { get; private set; }

        public HookConfig(bool enabled, bool exclusive, bool captureMode, bool testMode, HashSet<string> boundButtons)
        {
            Enabled = enabled;
            Exclusive = exclusive;
            CaptureMode = captureMode;
            TestMode = testMode;
            BoundButtons = boundButtons;
        }
    }

    internal static class Program
    {
        private const int WH_MOUSE_LL = 14;
        private const uint WM_QUIT = 0x0012;

        private const int WM_LBUTTONDOWN = 0x0201;
        private const int WM_LBUTTONUP = 0x0202;
        private const int WM_RBUTTONDOWN = 0x0204;
        private const int WM_RBUTTONUP = 0x0205;
        private const int WM_MBUTTONDOWN = 0x0207;
        private const int WM_MBUTTONUP = 0x0208;
        private const int WM_MOUSEWHEEL = 0x020A;
        private const int WM_XBUTTONDOWN = 0x020B;
        private const int WM_XBUTTONUP = 0x020C;

        private const long WheelCooldownMs = 160;

        private delegate IntPtr LowLevelMouseProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSLLHOOKSTRUCT
        {
            public POINT pt;
            public uint mouseData;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public UIntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public POINT pt;
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelMouseProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        private static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern IntPtr DispatchMessage(ref MSG lpMsg);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool PostThreadMessage(uint threadId, uint msg, IntPtr wParam, IntPtr lParam);

        // Keep delegate rooted in static field so GC never collects it while hook is active.
        private static readonly LowLevelMouseProc _hookProc = HookCallback;
        private static IntPtr _hookId = IntPtr.Zero;
        private static uint _mainThreadId = 0;

        // Immutable config replaced atomically by stdin reader thread; read lock-free in HookCallback.
        private static volatile HookConfig _config = new HookConfig(
            enabled: true,
            exclusive: true,
            captureMode: false,
            testMode: false,
            boundButtons: new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        );

        // Hook-thread-only state (no lock needed because WH_MOUSE_LL always executes on hook thread).
        private static readonly HashSet<string> _pressedButtons = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private static readonly HashSet<string> _swallowedDown = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<string, long> _lastWheelMs = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
        private static readonly Stopwatch _clock = Stopwatch.StartNew();

        // Async stdout writer queue so HookCallback NEVER blocks on console I/O.
        private static readonly BlockingCollection<string> _outQueue = new BlockingCollection<string>(256);

        private static int Main()
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);

            _mainThreadId = GetCurrentThreadId();

            var writerThread = new Thread(OutputWriterLoop)
            {
                IsBackground = true,
                Name = "StdoutWriter"
            };
            writerThread.Start();

            IntPtr moduleHandle = GetModuleHandle(null);
            _hookId = SetWindowsHookEx(WH_MOUSE_LL, _hookProc, moduleHandle, 0);
            if (_hookId == IntPtr.Zero)
            {
                int errCode = Marshal.GetLastWin32Error();
                EnqueueLine("{\"event\":\"error\",\"code\":" + errCode + ",\"message\":\"SetWindowsHookEx(WH_MOUSE_LL) failed\"}");
                _outQueue.CompleteAdding();
                writerThread.Join(500);
                return 1;
            }

            var readerThread = new Thread(StdinReaderLoop)
            {
                IsBackground = true,
                Name = "StdinReader"
            };
            readerThread.Start();

            EnqueueLine("{\"event\":\"ready\",\"pid\":" + Process.GetCurrentProcess().Id + "}");

            try
            {
                MSG msg;
                while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
                {
                    TranslateMessage(ref msg);
                    DispatchMessage(ref msg);
                }
            }
            finally
            {
                if (_hookId != IntPtr.Zero)
                {
                    UnhookWindowsHookEx(_hookId);
                    _hookId = IntPtr.Zero;
                }
                _outQueue.CompleteAdding();
                writerThread.Join(500);
            }

            return 0;
        }

        private static void OutputWriterLoop()
        {
            try
            {
                foreach (string line in _outQueue.GetConsumingEnumerable())
                {
                    Console.Out.WriteLine(line);
                    Console.Out.Flush();
                }
            }
            catch
            {
                // Parent closed stdout pipe; shutdown will follow via stdin EOF.
            }
        }

        private static void StdinReaderLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (line.Length == 0) continue;

                    if (string.Equals(line, "QUIT", StringComparison.OrdinalIgnoreCase))
                    {
                        break;
                    }

                    if (line.StartsWith("CONFIG|", StringComparison.OrdinalIgnoreCase))
                    {
                        ApplyConfigLine(line);
                    }
                }
            }
            catch
            {
                // Treat stream error as parent disconnect.
            }
            finally
            {
                PostThreadMessage(_mainThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
            }
        }

        private static void ApplyConfigLine(string line)
        {
            bool enabled = true;
            bool exclusive = true;
            bool captureMode = false;
            bool testMode = false;
            var buttons = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            string[] parts = line.Split('|');
            for (int i = 1; i < parts.Length; i++)
            {
                int eq = parts[i].IndexOf('=');
                if (eq <= 0) continue;

                string key = parts[i].Substring(0, eq).Trim();
                string val = parts[i].Substring(eq + 1).Trim();

                if (string.Equals(key, "enabled", StringComparison.OrdinalIgnoreCase))
                {
                    enabled = val == "1" || string.Equals(val, "true", StringComparison.OrdinalIgnoreCase);
                }
                else if (string.Equals(key, "mode", StringComparison.OrdinalIgnoreCase))
                {
                    exclusive = string.Equals(val, "exclusive", StringComparison.OrdinalIgnoreCase);
                }
                else if (string.Equals(key, "capture", StringComparison.OrdinalIgnoreCase))
                {
                    captureMode = val == "1" || string.Equals(val, "true", StringComparison.OrdinalIgnoreCase);
                }
                else if (string.Equals(key, "test", StringComparison.OrdinalIgnoreCase))
                {
                    testMode = val == "1" || string.Equals(val, "true", StringComparison.OrdinalIgnoreCase);
                }
                else if (string.Equals(key, "buttons", StringComparison.OrdinalIgnoreCase) && val.Length > 0)
                {
                    string[] rawButtons = val.Split(',');
                    foreach (string rawBtn in rawButtons)
                    {
                        string trimmed = rawBtn.Trim().ToUpperInvariant();
                        if (trimmed.Length > 0)
                        {
                            buttons.Add(trimmed);
                        }
                    }
                }
            }

            _config = new HookConfig(enabled, exclusive, captureMode, testMode, buttons);
        }

        private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode < 0)
            {
                return CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            int msg = wParam.ToInt32();
            string button = null;
            bool isDown = false;
            bool isUp = false;
            bool isWheel = false;

            switch (msg)
            {
                case WM_LBUTTONDOWN:
                    button = "LMB";
                    isDown = true;
                    break;
                case WM_LBUTTONUP:
                    button = "LMB";
                    isUp = true;
                    break;
                case WM_RBUTTONDOWN:
                    button = "RMB";
                    isDown = true;
                    break;
                case WM_RBUTTONUP:
                    button = "RMB";
                    isUp = true;
                    break;
                case WM_MBUTTONDOWN:
                    button = "M3";
                    isDown = true;
                    break;
                case WM_MBUTTONUP:
                    button = "M3";
                    isUp = true;
                    break;
                case WM_XBUTTONDOWN:
                case WM_XBUTTONUP:
                {
                    MSLLHOOKSTRUCT info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                    int xButton = (int)((info.mouseData >> 16) & 0xFFFF);
                    if (xButton == 1) button = "M4";
                    else if (xButton == 2) button = "M5";
                    else if (xButton >= 3) button = "M" + (xButton + 3);
                    isDown = (msg == WM_XBUTTONDOWN);
                    isUp = (msg == WM_XBUTTONUP);
                    break;
                }
                case WM_MOUSEWHEEL:
                {
                    MSLLHOOKSTRUCT info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                    short delta = unchecked((short)((info.mouseData >> 16) & 0xFFFF));
                    if (delta > 0)
                    {
                        button = "WHEEL_UP";
                        isWheel = true;
                    }
                    else if (delta < 0)
                    {
                        button = "WHEEL_DOWN";
                        isWheel = true;
                    }
                    break;
                }
                default:
                    return CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            if (button == null)
            {
                return CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            HookConfig cfg = _config;
            long unixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

            // Always swallow matching UP if we swallowed its DOWN earlier (prevents stuck or leaked navigation).
            if (isUp)
            {
                _pressedButtons.Remove(button);
                if (_swallowedDown.Remove(button))
                {
                    return (IntPtr)1;
                }
                return CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            // 1. Bind Capture Mode: detect next non-LMB button cleanly without triggering browser Back/Forward.
            if (cfg.CaptureMode)
            {
                if (button == "LMB")
                {
                    // Keep LMB free so user can still click Cancel/UI buttons safely.
                    return CallNextHookEx(_hookId, nCode, wParam, lParam);
                }

                if (isWheel)
                {
                    if (CheckWheelCooldown(button))
                    {
                        EnqueueLine("{\"event\":\"captured\",\"button\":\"" + button + "\",\"timestamp\":" + unixMs + "}");
                    }
                    return (IntPtr)1;
                }

                if (isDown)
                {
                    if (_pressedButtons.Add(button))
                    {
                        EnqueueLine("{\"event\":\"captured\",\"button\":\"" + button + "\",\"timestamp\":" + unixMs + "}");
                    }
                    _swallowedDown.Add(button);
                    return (IntPtr)1;
                }

                return CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            bool isBound = cfg.Enabled && cfg.BoundButtons.Contains(button);
            // Safety guard: never swallow LMB or RMB in Exclusive Mode to prevent OS click lockout.
            bool shouldSwallow = isBound && cfg.Exclusive && button != "LMB" && button != "RMB";

            if (isWheel)
            {
                bool allowedByCooldown = CheckWheelCooldown(button);
                if (isBound && allowedByCooldown)
                {
                    EnqueueLine("{\"event\":\"input\",\"button\":\"" + button + "\",\"swallowed\":" + (shouldSwallow ? "true" : "false") + ",\"timestamp\":" + unixMs + "}");
                }
                if (cfg.TestMode && allowedByCooldown)
                {
                    EnqueueLine("{\"event\":\"test\",\"button\":\"" + button + "\",\"swallowed\":" + (shouldSwallow ? "true" : "false") + ",\"timestamp\":" + unixMs + "}");
                }
                return shouldSwallow ? (IntPtr)1 : CallNextHookEx(_hookId, nCode, wParam, lParam);
            }

            if (isDown)
            {
                bool freshPress = _pressedButtons.Add(button);
                if (isBound && freshPress)
                {
                    EnqueueLine("{\"event\":\"input\",\"button\":\"" + button + "\",\"swallowed\":" + (shouldSwallow ? "true" : "false") + ",\"timestamp\":" + unixMs + "}");
                }
                if (cfg.TestMode && freshPress)
                {
                    EnqueueLine("{\"event\":\"test\",\"button\":\"" + button + "\",\"swallowed\":" + (shouldSwallow ? "true" : "false") + ",\"timestamp\":" + unixMs + "}");
                }

                if (shouldSwallow)
                {
                    _swallowedDown.Add(button);
                    return (IntPtr)1;
                }
            }

            return CallNextHookEx(_hookId, nCode, wParam, lParam);
        }

        private static bool CheckWheelCooldown(string button)
        {
            long now = _clock.ElapsedMilliseconds;
            long prev;
            if (_lastWheelMs.TryGetValue(button, out prev) && (now - prev) < WheelCooldownMs)
            {
                return false;
            }
            _lastWheelMs[button] = now;
            return true;
        }

        private static void EnqueueLine(string line)
        {
            // Never block hook thread even if queue is momentarily full.
            _outQueue.TryAdd(line);
        }
    }
}
