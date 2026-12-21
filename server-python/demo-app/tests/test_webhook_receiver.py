"""Offline dependency compatibility checks; no Finatic services or credentials."""

import hashlib
import hmac
import importlib.util
import json
import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

DEMO_DIR = Path(__file__).resolve().parents[1]
SECRET = "synthetic-webhook-test-secret"


def signed_body(event):
    body = json.dumps(event).encode()
    signature = hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    return body, signature


@pytest.fixture
def receiver(monkeypatch):
    monkeypatch.setenv("FINATIC_WEBHOOK_SECRET", SECRET)
    spec = importlib.util.spec_from_file_location(
        "demo_webhook_receiver", DEMO_DIR / "webhook_receiver.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("event", [{"id": "evt_test"}, {"eventId": "evt_test"}])
@pytest.mark.parametrize("prefix", ["", "sha256="])
def test_signed_webhooks(receiver, event, prefix):
    body, signature = signed_body(event)
    with TestClient(receiver.create_app(SECRET)) as client:
        response = client.post(
            "/webhooks/finatic",
            content=body,
            headers={"X-Finatic-Signature": prefix + signature},
        )
    assert response.status_code == 200
    assert response.json() == {"received": True, "eventId": "evt_test"}


@pytest.mark.parametrize("signature", [None, "", "sha256=invalid"])
def test_unsigned_or_invalid_webhooks_rejected(receiver, signature):
    headers = {} if signature is None else {"X-Finatic-Signature": signature}
    with TestClient(receiver.create_app(SECRET)) as client:
        response = client.post(
            "/webhooks/finatic", content=b'{"id":"evt_test"}', headers=headers
        )
    assert response.status_code == 401
    assert response.json() == {"detail": "invalid_signature"}


@pytest.mark.parametrize("configured", [None, ""])
def test_missing_secret_fails_closed(receiver, monkeypatch, configured):
    monkeypatch.delenv("FINATIC_WEBHOOK_SECRET", raising=False)
    with pytest.raises(RuntimeError, match="FINATIC_WEBHOOK_SECRET is required"):
        receiver.create_app(configured)


def test_openapi_generation(receiver):
    schema = receiver.create_app(SECRET).openapi()
    assert "post" in schema["paths"]["/webhooks/finatic"]


def test_uvicorn_loopback_and_clean_shutdown(tmp_path):
    shutdown_marker = tmp_path / "shutdown.txt"
    server_probe = """
from contextlib import asynccontextmanager
from pathlib import Path
import sys
import uvicorn
from webhook_receiver import app

@asynccontextmanager
async def lifespan(app):
    yield
    Path(sys.argv[2]).write_text("shutdown complete")

app.router.lifespan_context = lifespan
uvicorn.run(app, fd=int(sys.argv[1]), log_level="warning")
"""
    env = dict(os.environ, FINATIC_WEBHOOK_SECRET=SECRET)
    body, signature = signed_body({"id": "evt_loopback"})
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        process = subprocess.Popen(
            [
                sys.executable,
                "-c",
                server_probe,
                str(listener.fileno()),
                str(shutdown_marker),
            ],
            cwd=DEMO_DIR,
            env=env,
            pass_fds=(listener.fileno(),),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        try:
            deadline = time.monotonic() + 15
            with httpx.Client(trust_env=False, timeout=1) as client:
                while True:
                    assert process.poll() is None, "Uvicorn exited before startup"
                    try:
                        response = client.post(
                            f"http://127.0.0.1:{port}/webhooks/finatic",
                            content=body,
                            headers={"X-Finatic-Signature": "sha256=" + signature},
                        )
                        break
                    except httpx.TransportError:
                        if time.monotonic() >= deadline:
                            pytest.fail("Uvicorn did not become ready on loopback")
                        time.sleep(0.05)
            assert response.status_code == 200
            assert response.json() == {"received": True, "eventId": "evt_loopback"}
        finally:
            process.terminate()
            try:
                output, _ = process.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
                pytest.fail("Uvicorn did not shut down cleanly")
        # Uvicorn restores and re-raises SIGTERM after graceful shutdown.
        # A signal exit alone is not proof: require the ASGI lifespan marker.
        assert shutdown_marker.read_text() == "shutdown complete"
        assert process.returncode in (0, -signal.SIGTERM), output


@pytest.mark.parametrize("body", [b"{not json", b"[1, 2]", b"\xff\xfe"])
def test_bad_json_after_valid_signature_is_400(receiver, body):
    signature = hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    client = TestClient(receiver.create_app(SECRET))
    response = client.post(
        "/webhooks/finatic",
        content=body,
        headers={"x-finatic-signature": f"sha256={signature}"},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "invalid_json"


def test_rotation_overlap_accepts_any_comma_separated_signature(receiver):
    body, signature = signed_body({"id": "evt_rotation"})
    header = f"sha256={'0' * 64},sha256={signature}"
    with TestClient(receiver.create_app(SECRET)) as client:
        ok = client.post(
            "/webhooks/finatic", content=body, headers={"X-Finatic-Signature": header}
        )
        bad = client.post(
            "/webhooks/finatic",
            content=body,
            headers={"X-Finatic-Signature": f"sha256={'0' * 64},sha256={'1' * 64}"},
        )
    assert ok.status_code == 200
    assert bad.status_code == 401
