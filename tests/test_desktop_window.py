"""The packaged Windows program: where it keeps the books, and how its window opens and closes."""

import os
import socket
import sqlite3
import subprocess
import sys
import threading
import uuid
from types import SimpleNamespace

import pytest

from app import constants, desktop
from app.desktop import DesktopShell, SingleInstance, pick_port


class TestWhereBooksAreKept:
    def test_installed_program_uses_the_readers_own_folder(self, tmp_path, monkeypatch):
        program, own = tmp_path / "Programs", tmp_path / "Yerel"
        program.mkdir()
        monkeypatch.setenv("LOCALAPPDATA", str(own))
        assert constants._packaged_app_dir(str(program)) == str(own / "DijitalKutuphane")

    def test_portable_copy_keeps_books_beside_the_program(self, tmp_path, monkeypatch):
        monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Yerel"))
        (tmp_path / constants.PORTABLE_MARK).write_text("", encoding="utf-8")
        assert constants._packaged_app_dir(str(tmp_path)) == str(tmp_path)

    def test_running_from_source_keeps_using_the_project_folder(self):
        assert constants.APP_DIR == constants.BUNDLE_ROOT
        assert constants.IS_PORTABLE is False

    async def test_reindexing_finds_books_after_the_folder_moved(self, tmp_path, monkeypatch):
        """The database keeps full paths; a carried library has them from the old computer."""
        import aiosqlite

        from app.services import chunking_service

        library = tmp_path / "Dijital_Kutuphane"
        (library / "Edebiyat").mkdir(parents=True)
        book = library / "Edebiyat" / "Forsa.epub"
        book.write_bytes(b"x")
        monkeypatch.setattr(chunking_service, "LIBRARY_ROOT", str(library))
        db = tmp_path / "k.db"
        with sqlite3.connect(db) as conn:
            conn.execute("CREATE TABLE kitaplar (dosya_yolu TEXT, dosya_adi TEXT, dosya_hash TEXT)")
            conn.execute(
                "INSERT INTO kitaplar VALUES (?, 'Forsa.epub', 'h')",
                (r"D:\eski\veriler\Dijital_Kutuphane\Edebiyat\Forsa.epub",),
            )
        conn.close()
        async with aiosqlite.connect(db) as conn:
            found = await chunking_service.find_books_with_outdated_index(conn)
        assert [os.path.normpath(path) for path, _, _ in found] == [str(book)]


class TestPort:
    def test_another_program_on_the_usual_port_is_stepped_over(self):
        with socket.socket() as other:
            other.bind(("127.0.0.1", 0))
            other.listen()
            taken = other.getsockname()[1]
            port = pick_port(taken, "127.0.0.1")
        assert taken < port < taken + 20

    def test_window_uses_this_computer_even_when_phones_may_connect(self):
        shell = DesktopShell(host="0.0.0.0", port=8123)
        assert shell.host == "0.0.0.0"
        assert shell.url == "http://127.0.0.1:8123"


@pytest.mark.skipif(sys.platform != "win32", reason="Windows only")
class TestSecondLaunch:
    def test_second_copy_steps_back_and_may_start_after_the_first_ends(self, monkeypatch):
        name = f"DijitalKutuphane-test-{uuid.uuid4().hex}"
        monkeypatch.setattr(desktop, "bring_window_forward", lambda: False)
        hold = (
            "import sys; from app.desktop import SingleInstance as S; s = S(); "
            f"s.name = {name!r}; print(s.claim(0), flush=True); sys.stdin.read()"
        )
        with subprocess.Popen(
            [sys.executable, "-c", hold],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            cwd=constants.BUNDLE_ROOT,
        ) as first:
            assert first.stdout.readline().strip() == "True"
            second = SingleInstance()
            second.name = name
            assert second.claim(patience=0) is False
            threading.Timer(0.5, first.stdin.close).start()
            assert second.claim(patience=10) is True

    def test_second_copy_shows_the_open_window_at_once(self, monkeypatch):
        shown = []
        monkeypatch.setattr(desktop, "bring_window_forward", lambda: shown.append(1) or True)
        second = SingleInstance()
        monkeypatch.setattr(second, "_acquire", lambda: False)
        assert second.claim(patience=60) is False
        assert shown == [1]

    def test_second_copy_opens_the_browser_when_the_first_has_no_window(
        self, monkeypatch, tmp_path
    ):
        opened = []
        monkeypatch.setattr(desktop, "APP_DIR", str(tmp_path))
        monkeypatch.setattr(desktop, "bring_window_forward", lambda: False)
        monkeypatch.setattr(desktop.webbrowser, "open", opened.append)
        second = SingleInstance()
        monkeypatch.setattr(second, "_acquire", lambda: False)
        with socket.create_server(("127.0.0.1", 0)) as running:
            port = running.getsockname()[1]
            (tmp_path / "pencere").mkdir()
            (tmp_path / "pencere" / "tarayicida").write_text(str(port))
            assert second.claim(patience=60) is False
        assert opened == [f"http://127.0.0.1:{port}"]
        assert second.claim(patience=0) is False  # it has ended: nothing to open
        assert len(opened) == 1


class TestFolderThatCannotBeWritten:
    def test_reader_is_told_and_the_program_ends(self, monkeypatch, tmp_path):
        told = []
        blocked = tmp_path / "dosya"
        blocked.write_text("")  # a file where the folder should be
        monkeypatch.setattr(desktop, "APP_DIR", str(tmp_path))
        monkeypatch.setattr(desktop, "DATA_DIR", str(blocked / "veriler"))
        monkeypatch.setattr(desktop, "_tell", told.append)
        monkeypatch.setattr(desktop, "SingleInstance", lambda: pytest.fail("must not start"))
        desktop.main()
        assert len(told) == 1
        assert str(blocked) in told[0]

    def test_trial_leaves_nothing_behind(self, monkeypatch, tmp_path):
        monkeypatch.setattr(desktop, "APP_DIR", str(tmp_path))
        monkeypatch.setattr(desktop, "DATA_DIR", str(tmp_path))
        assert desktop._folder_not_writable() is None
        assert list(tmp_path.iterdir()) == []


class FakeWindow:
    def __init__(self, page_answers=True):
        self.events = SimpleNamespace(loaded=threading.Event())
        self.events.loaded.set()
        self.calls = []
        self.page_answers = page_answers
        self.destroyed = threading.Event()

    def hide(self):
        self.calls.append("hide")

    def evaluate_js(self, code):
        self.calls.append("save")
        if not self.page_answers:
            threading.Event().wait(30)

    def destroy(self):
        self.calls.append("destroy")
        self.destroyed.set()


class TestClosing:
    @pytest.mark.parametrize("page_answers", [True, False])
    def test_reading_position_is_saved_before_the_window_goes(self, page_answers):
        shell = DesktopShell()
        shell.window = FakeWindow(page_answers)
        assert shell._on_closing() is False  # kept, but out of sight, until the page has saved
        assert shell.window.destroyed.wait(5)
        assert shell.window.calls == ["hide", "save", "destroy"]
        assert shell._on_closing() is True

    def test_windows_shutting_down_is_not_held_up(self, monkeypatch):
        monkeypatch.setattr(desktop, "_windows_is_shutting_down", lambda: True)
        shell = DesktopShell()
        shell.window = FakeWindow()
        assert shell._on_closing() is True
        assert shell.window.calls == []

    def test_program_waits_for_the_server_to_finish(self, monkeypatch):
        """Ending at once could cut a database write short."""
        order = []
        shell = DesktopShell()

        class Server:
            should_exit = False

        def serve():
            shell.server_instance = Server()
            while not shell.server_instance.should_exit:
                threading.Event().wait(0.02)
            threading.Event().wait(0.2)
            order.append("server finished")

        def show():
            while shell.server_instance is None:
                threading.Event().wait(0.02)
            order.append("window closed")

        monkeypatch.setattr(shell, "_run_server", serve)
        monkeypatch.setattr(shell, "_show_window", show)
        monkeypatch.setattr(desktop, "_webview2_installed", lambda: True)
        monkeypatch.setenv("PORT", "")
        monkeypatch.setenv("AUTO_OPEN_BROWSER", "")
        shell.launch()
        assert order == ["window closed", "server finished"]

    def test_server_does_not_start_after_the_window_was_closed(self, monkeypatch):
        """The app takes a while to load; the reader may have left before it is ready."""
        import uvicorn

        monkeypatch.setattr(uvicorn.Server, "run", lambda self: pytest.fail("nobody needs it"))
        shell = DesktopShell()
        shell._stop_server()
        shell._run_server()


class TestWithoutTheWindowEngine:
    @pytest.fixture(autouse=True)
    def own_folder(self, monkeypatch, tmp_path):
        monkeypatch.setattr(desktop, "APP_DIR", str(tmp_path))
        self.mark = tmp_path / "pencere" / "tarayicida"

    @pytest.mark.parametrize("reason", ["no engine", "window fails", "engine does not start"])
    def test_library_opens_in_the_browser_and_exit_still_works(self, monkeypatch, reason):
        opened = []
        shell = DesktopShell()
        monkeypatch.setattr(shell, "_start_server", lambda: None)
        monkeypatch.setattr(shell, "_setup_tray", lambda: None)
        monkeypatch.setattr(shell, "wait_for_server", lambda timeout=0: True)
        monkeypatch.setattr(desktop, "_webview2_installed", lambda: reason != "no engine")
        monkeypatch.setenv("PORT", "")
        monkeypatch.setenv("AUTO_OPEN_BROWSER", "")

        def fail():
            if reason == "window fails":
                raise RuntimeError("no window")
            shell._engine_failed.set()

        def open_browser(url):
            opened.append(url)
            assert self.mark.read_text() == "8000"  # where a second copy finds this one
            shell.quit()

        monkeypatch.setattr(shell, "_show_window", fail)
        monkeypatch.setattr(desktop.webbrowser, "open", open_browser)
        shell.launch()
        assert opened == ["http://127.0.0.1:8000"]
        assert not self.mark.exists()

    def test_empty_window_is_closed_when_the_engine_does_not_start(self):
        shell = DesktopShell()
        shell.window = FakeWindow()
        shell.window.events.loaded.clear()
        shell._engine_failed.set()
        shell._open_library()
        assert shell.window.calls == ["destroy"]
        assert shell._on_closing() is True  # nothing to save, nothing to hide

    @pytest.mark.parametrize("already_failed", [True, False])
    def test_engine_failure_is_noticed_before_and_after_listening(
        self, monkeypatch, already_failed
    ):
        class Listeners(list):
            def __iadd__(self, listener):
                self.append(listener)
                return self

        view = SimpleNamespace(
            CoreWebView2InitializationCompleted=Listeners(),
            EnsureCoreWebView2Async=lambda _: SimpleNamespace(IsFaulted=already_failed),
        )
        browser = SimpleNamespace(webview=view)
        shell = DesktopShell()
        shell.window = SimpleNamespace(native=SimpleNamespace(browser=browser))
        monkeypatch.setattr(desktop.sys, "platform", "win32")
        shell._watch_engine()
        assert shell._engine_failed.is_set() is already_failed
        view.CoreWebView2InitializationCompleted[0](None, SimpleNamespace(IsSuccess=False))
        assert shell._engine_failed.is_set()

    def test_window_closed_while_it_opens_is_not_taken_for_a_failure(self, monkeypatch):
        """Closing stops the engine half way, which it reports as an error."""
        shell = DesktopShell()

        def close_early():
            shell.window = FakeWindow()
            shell.window.events.loaded.clear()
            assert shell._on_closing() is False
            assert shell.window.destroyed.wait(5)
            assert shell.window.calls == ["hide", "destroy"]  # no page yet, nothing to save
            shell._engine_failed.set()

        monkeypatch.setattr(shell, "_start_server", lambda: None)
        monkeypatch.setattr(shell, "_show_window", close_early)
        monkeypatch.setattr(shell, "_show_in_browser", lambda: pytest.fail("reader has left"))
        monkeypatch.setattr(desktop, "_webview2_installed", lambda: True)
        monkeypatch.setenv("PORT", "")
        monkeypatch.setenv("AUTO_OPEN_BROWSER", "")
        shell.launch()

    def test_reader_is_told_when_the_server_does_not_start(self, monkeypatch):
        told = []
        shell = DesktopShell()
        monkeypatch.setattr(shell, "_setup_tray", lambda: None)
        monkeypatch.setattr(shell, "wait_for_server", lambda timeout=0: False)
        monkeypatch.setattr(desktop, "_tell", told.append)
        monkeypatch.setattr(desktop.webbrowser, "open", lambda url: pytest.fail("nothing to show"))
        shell._show_in_browser()  # returns instead of staying behind unseen
        assert len(told) == 1


def test_message_page_shows_text_safely_with_its_own_font():
    page = desktop._message_page("Kitaplığın açılıyor…", r"C:\Users\<Ayşe>")
    assert "&lt;Ayşe&gt;" in page
    assert "data:font/woff2" in page
