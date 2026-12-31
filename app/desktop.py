"""The app in a window of its own, without a terminal or a browser tab.

The same server runs behind it, so phones and e-readers connect as usual. This is what the
packaged Windows program starts; `python -m app.desktop` does the same from the source code.
"""

import base64
import contextlib
import glob
import html
import logging
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
import zlib
from pathlib import Path
from typing import Any

from PIL import Image

from app.constants import APP_DIR, DATA_DIR, IS_FROZEN, IS_PORTABLE, STATIC_DIR

logger = logging.getLogger(__name__)

WINDOW_TITLE = "Dijital Kütüphane"
PAPER = "#f4f0e7"
NIGHT_PAPER = "#181512"
# The installer looks for this name too, to close the program before replacing its files
INSTANCE_NAME = "DijitalKutuphane"
SLOWEST_START_SECONDS = 90.0
SLOWEST_WINDOW_SECONDS = 45.0
NOT_OPENED = (
    "Kitaplığın açılamadı. Programı kapatıp yeniden aç; olmazsa bilgisayarı yeniden başlat."
)


def create_tray_icon_image() -> Image.Image:
    """Return the app's icon for the system tray."""
    with Image.open(os.path.join(STATIC_DIR, "favicon.ico")) as icon:
        return icon.convert("RGBA").resize((64, 64))


def pick_port(first: int, host: str) -> int:
    """Return the first port nobody uses; another copy of the app may be on the usual one."""
    for port in range(first, first + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.settimeout(0.2)
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind((host, port))
            except OSError:
                continue
            return port
    return first


def _message_page(message: str, detail: str = "") -> str:
    """Build the page shown while the library opens, or when it cannot."""
    font = ""
    for path in glob.glob(
        os.path.join(STATIC_DIR, "vendor", "fonts", "instrument-serif-italic-400-latin-[0-9]*")
    ):
        with open(path, "rb") as f:
            data = base64.b64encode(f.read()).decode()
        font = f"@font-face{{font-family:Ad;src:url(data:font/woff2;base64,{data})}}"
    return f"""<!doctype html><html lang="tr"><meta charset="utf-8"><style>{font}
:root{{color-scheme:light dark;--kagit:{PAPER};--yazi:#2b241c;--soluk:#75695a}}
@media (prefers-color-scheme:dark){{:root{{--kagit:{NIGHT_PAPER};--yazi:#ece4d6;--soluk:#a3978a}}}}
body{{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;
background:var(--kagit);color:var(--yazi);font:15px/1.6 system-ui,sans-serif;text-align:center}}
h1{{margin:0;font:italic 400 64px/1 Ad,Georgia,serif}}p{{margin:0;max-width:52ch}}
small{{color:var(--soluk);font-size:13px;user-select:text}}</style>
<h1>Kütüphanem</h1><p>{html.escape(message)}</p><small>{html.escape(detail)}</small></html>"""


def _webview2_installed() -> bool:
    """Tell whether Edge's engine is there; without it Windows offers only Internet Explorer's."""
    if sys.platform != "win32":
        return True
    import winreg

    client = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    for root, folder in (
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node"),
        (winreg.HKEY_LOCAL_MACHINE, "SOFTWARE"),
        (winreg.HKEY_CURRENT_USER, "SOFTWARE"),
    ):
        try:
            with winreg.OpenKey(root, rf"{folder}\{client}") as key:
                if winreg.QueryValueEx(key, "pv")[0] not in ("", "0.0.0.0"):  # nosec B104
                    return True
        except OSError:
            continue
    return False


def _windows_is_dark() -> bool:
    if sys.platform != "win32":
        return False
    import winreg

    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
        ) as key:
            return bool(winreg.QueryValueEx(key, "AppsUseLightTheme")[0] == 0)
    except OSError:
        return False


def bring_window_forward() -> bool:
    """Show this program's window if it has one; other windows may carry the same title."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes

    user = ctypes.WinDLL("user32")
    kernel = ctypes.WinDLL("kernel32")
    user.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
    user.FindWindowExW.restype = wintypes.HWND
    kernel.OpenProcess.restype = wintypes.HANDLE

    def program_of(process: wintypes.HANDLE) -> str:
        path = ctypes.create_unicode_buffer(32768)
        size = wintypes.DWORD(len(path))
        kernel.QueryFullProcessImageNameW(process, 0, path, ctypes.byref(size))
        return path.value.lower()

    this_program = program_of(wintypes.HANDLE(-1))  # -1 stands for the current process
    window = None
    while window := user.FindWindowExW(None, window, None, WINDOW_TITLE):
        if not user.IsWindowVisible(wintypes.HWND(window)):
            continue
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(wintypes.HWND(window), ctypes.byref(pid))
        process = wintypes.HANDLE(kernel.OpenProcess(0x1000, False, pid))  # query name only
        its_program = program_of(process)
        kernel.CloseHandle(process)
        if its_program != this_program:
            continue
        minimized = user.IsIconic(wintypes.HWND(window))
        user.ShowWindow(wintypes.HWND(window), 9 if minimized else 5)  # SW_RESTORE, SW_SHOW
        user.SetForegroundWindow(wintypes.HWND(window))
        return True
    return False


def _browser_mark() -> Path:
    """Return the file that holds the port while the library is shown in the browser."""
    return Path(APP_DIR, "pencere", "tarayicida")


def open_running_copy_in_browser() -> bool:
    """Show the library of the running copy that has no window; True when there is one."""
    try:
        port = int(_browser_mark().read_text("utf-8"))
    except (OSError, ValueError):
        return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.5)
        if probe.connect_ex(("127.0.0.1", port)) != 0:
            return False
    webbrowser.open(f"http://127.0.0.1:{port}")  # NOSONAR
    return True


def _tell(message: str) -> None:
    """Show a message that needs neither the server nor the window."""
    if sys.stderr is not None:
        print(message, file=sys.stderr)
    if sys.platform == "win32":
        import ctypes

        # MB_ICONWARNING | MB_SETFOREGROUND
        ctypes.WinDLL("user32").MessageBoxW(None, message, WINDOW_TITLE, 0x30 | 0x10000)


def _folder_not_writable() -> str | None:
    """Return the library folder that refuses new files, if any."""
    for folder in (APP_DIR, DATA_DIR):
        trial = Path(folder, f"yazma-denemesi-{os.getpid()}")
        try:
            os.makedirs(folder, exist_ok=True)
            trial.touch()
            trial.unlink()
        except OSError:
            return folder
    return None


def _windows_is_shutting_down() -> bool:
    if sys.platform != "win32":
        return False
    import ctypes

    return bool(ctypes.WinDLL("user32").GetSystemMetrics(0x2000))  # SM_SHUTTINGDOWN


class SingleInstance:
    """Lets one copy run per library; starting it again brings the open window forward."""

    def __init__(self) -> None:
        # Copies with another library (portable, source code) may run side by side
        own = "" if IS_FROZEN and not IS_PORTABLE else f"-{zlib.crc32(APP_DIR.lower().encode()):x}"
        self.name = INSTANCE_NAME + own
        self._handle: Any = None

    def _acquire(self) -> bool:
        if sys.platform != "win32":
            return True
        import ctypes

        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateMutexW.restype = ctypes.c_void_p
        handle = kernel.CreateMutexW(None, False, self.name)
        if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
            kernel.CloseHandle(ctypes.c_void_p(handle))
            return False
        self._handle = handle  # Windows releases it when the program ends
        return True

    def claim(self, patience: float = 20.0) -> bool:
        """Return True when this copy may start; False when an open one was shown instead."""
        deadline = time.monotonic() + patience
        while not self._acquire():
            # No window: the previous copy is still opening, or saving before it ends
            if bring_window_forward() or open_running_copy_in_browser():
                return False
            if time.monotonic() > deadline:
                return False
            time.sleep(0.3)
        return True


class DesktopShell:
    """Runs the server in the background and shows the library in a window."""

    def __init__(self, host: str = "127.0.0.1", port: int = 8000) -> None:
        self.host = host
        self.port = port
        scheme = "http"
        self.url = f"{scheme}://127.0.0.1:{port}"  # NOSONAR
        self.server_thread: threading.Thread | None = None
        self.server_instance: Any = None
        self.window: Any = None
        self.tray_icon: Any = None
        self._closing = False
        self._stopping = False
        self._engine_failed = threading.Event()
        self._ended = threading.Event()

    # ── Server ──────────────────────────────────────────────────────────────

    def _run_server(self) -> None:
        """Run Uvicorn server in a dedicated background thread."""
        import uvicorn

        from app.main import app

        config = uvicorn.Config(
            app=app,
            host=self.host,
            port=self.port,
            log_level="warning",
            access_log=False,
            lifespan="on",
            timeout_graceful_shutdown=2,
        )
        self.server_instance = uvicorn.Server(config)
        if not self._stopping:  # the window may have been closed while the app was loading
            self.server_instance.run()

    def _start_server(self) -> None:
        self.server_thread = threading.Thread(target=self._run_server, daemon=True)
        self.server_thread.start()

    def _stop_server(self) -> None:
        """Let the server finish its writes; ending the program first could cut them short."""
        self._stopping = True
        if self.server_instance:
            self.server_instance.should_exit = True
        if self.server_thread:
            self.server_thread.join(timeout=10)

    def wait_for_server(self, timeout: float = 15.0) -> bool:
        """Poll the /ready endpoint until the server is ready or timeout expires."""
        start = time.time()
        ready_url = f"{self.url}/ready"
        while time.time() - start < timeout:
            try:
                req = urllib.request.Request(ready_url, headers={"User-Agent": "DesktopShell"})
                with urllib.request.urlopen(req, timeout=1.0) as resp:  # nosec B310
                    if resp.status == 200:
                        return True
            except Exception:
                if self.server_thread and not self.server_thread.is_alive():
                    return False
                time.sleep(0.1)
        return False

    # ── Tray icon ───────────────────────────────────────────────────────────

    def _setup_tray(self) -> None:
        """Put the app's icon next to the clock."""
        if self.tray_icon:
            return
        try:
            import pystray

            def show(_icon: Any, _item: Any) -> None:
                if self.window:
                    if not bring_window_forward():
                        self.window.show()
                else:
                    webbrowser.open(self.url)

            menu = pystray.Menu(
                pystray.MenuItem("Kütüphaneyi aç", show, default=True),
                pystray.MenuItem("Tarayıcıda aç", lambda: webbrowser.open(self.url)),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Çıkış", lambda: self.quit()),
            )
            self.tray_icon = pystray.Icon(
                "DijitalKutuphane", create_tray_icon_image(), WINDOW_TITLE, menu
            )
            threading.Thread(target=self.tray_icon.run, daemon=True).start()
        except Exception as exc:
            logger.warning("Tray icon could not be shown: %s", exc)

    # ── Window ──────────────────────────────────────────────────────────────

    def _watch_engine(self) -> None:
        """Notice that Edge's engine did not start; pywebview leaves an empty window then."""
        if sys.platform != "win32":
            return

        def started(_sender: Any, result: Any) -> None:
            if not result.IsSuccess:
                self._engine_failed.set()

        view = self.window.native.browser.webview
        view.CoreWebView2InitializationCompleted += started
        # A missing engine fails before anyone can listen; asking again gives the same answer
        if view.EnsureCoreWebView2Async(None).IsFaulted:
            self._engine_failed.set()

    def _window_works(self) -> bool:
        """Wait for the opening page; without it the window would stay empty."""
        deadline = time.monotonic() + SLOWEST_WINDOW_SECONDS
        while not self.window.events.loaded.wait(0.1):
            if self._closing or self._engine_failed.is_set():
                return False
            if time.monotonic() > deadline:
                self._engine_failed.set()
                return False
        return True

    def _open_library(self) -> None:
        """Replace the opening page with the library once the server answers."""
        if not self._window_works():
            if not self._closing:
                self.window.destroy()  # launch() goes on in the browser
            return
        if self.wait_for_server(SLOWEST_START_SECONDS):
            self._allow_browser_habits()
            # Replaced, so that going back does not return to the opening page
            self.window.run_js(f"location.replace('{self.url}')")
            logger.info("The library is open in its own window")
        elif not self._closing:
            log_dir = os.path.join(DATA_DIR, "logs")
            self.window.load_html(
                _message_page(
                    NOT_OPENED,
                    f"Ayrıntılar bu klasörde: {log_dir}",
                )
            )

    def _allow_browser_habits(self) -> None:
        """Bring back right click, F5 and Ctrl with +/-, which pywebview turns off."""
        if sys.platform != "win32":
            return
        try:
            from System import Action  # type: ignore[import-not-found]

            view = self.window.native.browser.webview

            def allow() -> None:
                view.CoreWebView2.Settings.AreDefaultContextMenusEnabled = True
                view.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = True

            view.Invoke(Action(allow))
        except Exception as exc:
            logger.warning("Right click and shortcuts stay off: %s", exc)

    def _on_closing(self) -> bool:
        """Hide the window at once, but keep the page until it has saved the reading position."""
        if self._closing or self._engine_failed.is_set() or _windows_is_shutting_down():
            return True
        self._closing = True
        self.window.hide()
        threading.Thread(target=self._save_and_close, daemon=True).start()
        return False

    def _save_and_close(self) -> None:
        def save() -> None:
            try:
                self.window.evaluate_js("window.flushReadingProgress?.(); 1")
                time.sleep(0.4)
            except Exception as exc:
                logger.debug("Reading position was not asked for: %s", exc)

        if self.window.events.loaded.is_set():
            saver = threading.Thread(target=save, daemon=True)
            saver.start()
            saver.join(timeout=2)
        self.window.destroy()

    def _show_window(self) -> None:
        """Show the library in its own window until the reader closes it."""
        import webview

        storage = os.path.join(APP_DIR, "pencere")
        os.makedirs(storage, exist_ok=True)
        was_maximized = Path(storage, "buyuk")
        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.settings["ALLOW_FILE_URLS"] = False
        screen = webview.screens[0]
        self.window = webview.create_window(
            title=WINDOW_TITLE,
            html=_message_page("Kitaplığın açılıyor…"),
            width=min(1280, screen.width - 40),
            height=min(840, screen.height - 80),
            min_size=(420, 560),
            maximized=was_maximized.exists(),
            background_color=NIGHT_PAPER if _windows_is_dark() else PAPER,
            text_select=True,
        )
        self.window.events.before_show += self._watch_engine
        self.window.events.closing += self._on_closing
        self.window.events.maximized += lambda: was_maximized.touch()
        self.window.events.restored += lambda: was_maximized.unlink(missing_ok=True)
        self._setup_tray()
        webview.start(
            self._open_library,
            gui="edgechromium" if sys.platform == "win32" else None,
            # Theme, text size and zoom are remembered by the page itself
            private_mode=False,
            storage_path=storage,
            icon=os.path.join(STATIC_DIR, "favicon.ico"),
            localization={
                "global.saveFile": "Dosyayı kaydet",
                "windows.fileFilter.allFiles": "Bütün dosyalar",
            },
        )

    def _show_in_browser(self) -> None:
        """Fall back to the reader's browser; the tray icon ends the program."""
        self._setup_tray()
        if not self.wait_for_server(SLOWEST_START_SECONDS):
            _tell(f"{NOT_OPENED}\n\nAyrıntılar bu klasörde:\n{os.path.join(DATA_DIR, 'logs')}")
            return
        mark = _browser_mark()
        mark.parent.mkdir(parents=True, exist_ok=True)
        mark.write_text(str(self.port), "utf-8")
        webbrowser.open(self.url)
        with contextlib.suppress(Exception):
            self.tray_icon.notify(
                "Kitaplığın tarayıcıda açıldı. Programı kapatmak için bu simgeye sağ tıklayıp "
                "Çıkış'ı seç.",
                WINDOW_TITLE,
            )
        with contextlib.suppress(KeyboardInterrupt):
            while not self._ended.is_set():
                self._ended.wait(1)
        mark.unlink(missing_ok=True)

    def quit(self) -> None:
        """Close the window, or end the program when there is none."""
        if self.window:
            self.window.destroy()
        else:
            self._ended.set()

    def launch(self) -> None:
        """Start the server and show the library; returns when the reader is done."""
        os.environ["AUTO_OPEN_BROWSER"] = "False"
        os.environ["PORT"] = str(self.port)
        self._start_server()
        try:
            if _webview2_installed():
                self._show_window()
                # Closing the window while it opens stops the engine too; that is no failure
                if self._engine_failed.is_set() and not self._closing:
                    raise RuntimeError("Edge's engine did not start")
            else:
                self._show_in_browser()
        except Exception as exc:
            if self._closing:
                logger.exception("The window did not close properly")
            else:
                logger.warning("No window could be opened, using the browser: %s", exc)
                self.window = None
                self._show_in_browser()
        finally:
            if self.tray_icon:
                self.tray_icon.stop()
            self._stop_server()


def _keep_output() -> None:
    """Send messages to a file: a program without a terminal has nowhere to print them."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    folder = os.path.join(DATA_DIR, "logs")
    os.makedirs(folder, exist_ok=True)
    out = open(  # noqa: SIM115 - stays open as long as the program runs
        os.path.join(folder, "pencere.log"), "w", encoding="utf-8", buffering=1
    )
    sys.stdout = sys.stderr = out


def main() -> None:
    """Launch the native desktop shell."""
    if folder := _folder_not_writable():
        _tell(
            f"Program, kitapların saklandığı klasöre yazamıyor:\n\n{folder}\n\n"
            + (
                "Program klasörünü Belgeler ya da USB bellek gibi bir yere taşıyıp oradan aç."
                if IS_PORTABLE
                else "Diskte yer olduğundan ve klasörün salt okunur olmadığından emin olup yeniden dene."
            )
        )
        return
    instance = SingleInstance()
    if not instance.claim():
        return
    _keep_output()
    host = os.environ.get("HOST", "").strip() or "0.0.0.0"  # nosec B104 - phones; needs a password
    port = pick_port(int(os.environ.get("PORT", "").strip() or 8000), host)
    try:
        DesktopShell(host=host, port=port).launch()
    except Exception:
        logger.exception("The program ended with an error")
        _tell(f"{NOT_OPENED}\n\nAyrıntılar bu klasörde:\n{os.path.join(DATA_DIR, 'logs')}")
    if sys.platform == "win32":
        # Everything is saved and closed by now. Leaving the usual way takes five more seconds to
        # unload .NET, and the program could not be opened again meanwhile.
        logging.shutdown()
        sys.stdout.flush()
        os._exit(0)


if __name__ == "__main__":
    main()
