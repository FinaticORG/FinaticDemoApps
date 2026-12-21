"""demo_cli flow with a fake SDK client and scripted prompts; no network, no credentials."""

import asyncio
import importlib.util
from pathlib import Path

import pytest

DEMO_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def cli():
    spec = importlib.util.spec_from_file_location("demo_cli_under_test", DEMO_DIR / "demo_cli.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FakeV1:
    def __init__(self, *, session=None, portal_url="https://connect.example/x", accounts=None):
        self.session = {"session_id": "sess_1"} if session is None else session
        self.portal_url = portal_url
        self.accounts = [] if accounts is None else accounts
        self.calls = []

    async def start_session(self):
        return self.session

    def get_session_id(self):
        return "sess_1"

    def get_company_id(self):
        return "co_1"

    def get_user_id(self):
        return "user_1"

    async def get_portal_url(self, mode="dark"):
        return self.portal_url

    async def list_accounts(self):
        return {"data": self.accounts}

    async def get_account(self, account_id):
        self.calls.append(("get_account", account_id))

    async def offboard_broker_connection(self, user_id, account_id, idempotency_key):
        self.calls.append(("offboard", user_id, account_id, len(idempotency_key)))
        return {"offboarded": True}

    async def get_webhook_catalog(self):
        self.calls.append(("catalog",))
        return {"events": []}


def install(cli, monkeypatch, v1, answers):
    class FakeServer:
        def __init__(self, **kwargs):
            self.v1 = v1
            self.kwargs = kwargs

    monkeypatch.setattr(cli, "FinaticServer", FakeServer)
    prompts = iter(answers)
    monkeypatch.setattr(cli.Confirm, "ask", lambda *a, **k: next(prompts))


def test_session_without_id_raises(cli, monkeypatch):
    install(cli, monkeypatch, FakeV1(session={"error": "bad key"}), [])
    with pytest.raises(RuntimeError, match="bad key"):
        asyncio.run(cli.main())


def test_missing_portal_url_stops_before_prompts(cli, monkeypatch):
    v1 = FakeV1(portal_url="")
    install(cli, monkeypatch, v1, [])
    asyncio.run(cli.main())
    assert v1.calls == []


def test_declined_connect_exits_without_listing_accounts(cli, monkeypatch):
    v1 = FakeV1(accounts=[{"accountId": "a1"}])
    install(cli, monkeypatch, v1, [False])
    asyncio.run(cli.main())
    assert v1.calls == []


def test_happy_path_loads_account_and_prints_catalog_without_offboarding(cli, monkeypatch):
    v1 = FakeV1(accounts=[{"accountId": "a1"}])
    install(cli, monkeypatch, v1, [True, False])
    asyncio.run(cli.main())
    assert v1.calls == [("get_account", "a1"), ("catalog",)]


def test_offboard_only_when_confirmed_and_uses_idempotency_key(cli, monkeypatch):
    v1 = FakeV1(accounts=[{"id": "a2"}])
    install(cli, monkeypatch, v1, [True, True])
    asyncio.run(cli.main())
    assert ("offboard", "user_1", "a2", 32) in v1.calls


def test_no_accounts_still_prints_catalog(cli, monkeypatch):
    v1 = FakeV1(accounts=[])
    install(cli, monkeypatch, v1, [True])
    asyncio.run(cli.main())
    assert v1.calls == [("catalog",)]


def test_run_invokes_main(cli, monkeypatch):
    seen = []

    async def fake_main():
        seen.append(True)

    monkeypatch.setattr(cli, "main", fake_main)
    cli.run()
    assert seen == [True]
