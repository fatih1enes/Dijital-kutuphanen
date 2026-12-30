"""Reaching Gemini and sending it book files."""

from typing import Any

import aiohttp
import httpx2


def is_unreachable(exc: Exception) -> bool:
    """Tell whether there was no connection at all, so that asking in another way would fail too."""
    return isinstance(exc, (httpx2.ConnectError, aiohttp.ClientConnectorError))


def open_gemini_client(api_key: str, timeout_ms: int) -> Any:
    """Connect to Gemini.

    The "v1" address google-genai uses by itself does not know names such as "gemini-flash-latest",
    which a reader may type in the settings; "v1beta" knows every model.
    """
    from google import genai
    from google.genai import types

    options = types.HttpOptions(timeout=timeout_ms, api_version="v1beta")
    return genai.Client(api_key=api_key, http_options=options)


def upload_to_gemini(client: Any, file_path: str) -> Any:
    """Upload a book's PDF or its extracted text.

    The file is handed over opened: given a path, google-genai also sends the file name in an
    HTTP header, and a header cannot carry letters such as "Ü" or "ş".
    """
    mime_type = "application/pdf" if file_path.lower().endswith(".pdf") else "text/plain"
    with open(file_path, "rb") as book:
        return client.files.upload(file=book, config={"mime_type": mime_type})
