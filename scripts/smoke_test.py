#!/usr/bin/env python3
"""End-to-end check of a running demo: a customer asks, gets a source, calls a person, the operator replies. Needs only Python."""

import json
import os
import sys
import time
import urllib.error
import urllib.request

WEB = f"http://localhost:{os.environ.get('APP_PORT') or '8093'}"


def call(path, body=None, **headers):
    data = None if body is None else json.dumps(body).encode()
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(WEB + path, data, headers)
    with urllib.request.urlopen(request, timeout=20) as response:
        text = response.read().decode()
        return (json.loads(text) if text and "json" in response.headers["Content-Type"] else text), response.headers


def check(condition, message, details=""):
    if not condition:
        sys.exit(f"FAIL: {message} {details}")
    print(f"OK: {message}")


def wait_for(auth, role):
    """Waits up to a minute for the first message with this role."""
    for _ in range(60):
        messages = call("/api/chat/messages", **auth)[0]["messages"]
        found = [message for message in messages if message["role"] == role]
        if found:
            return found[-1]
        time.sleep(1)
    sys.exit(f"FAIL: no message from: {role}")


def main():
    for path in ("/", "/panel", "/help/delivery-uk"):
        check('<div id="app">' in call(path)[0], f"page {path} opens")
    check("support-chat" in call("/widget.js")[0], "the widget is served")

    token = call("/api/chat", {"lang": "uk"})[0]["token"]
    auth = {"Authorization": f"Bearer {token}"}
    call("/api/chat/messages", {"text": "Скільки коштує доставка кур'єром?"}, **auth)
    answer = wait_for(auth, "agent")
    check("140" in answer["text"] and answer["sources"], "the agent answers with a source", answer)
    slug, anchor = answer["sources"][0]["url"].split("/help/")[1].split("#")
    sections = call(f"/api/help/{slug}")[0]["sections"]
    check(any(s["anchor"] == anchor and "140" in s["content"] for s in sections), "the source link leads to the right section")

    call("/api/chat/person", {}, **auth)
    wait_for(auth, "notice")
    try:
        call("/api/conversations")
        sys.exit("FAIL: the panel is open without a login")
    except urllib.error.HTTPError as error:
        check(error.code == 401, "the panel needs a login")

    login = {"email": os.environ.get("OPERATOR_EMAIL") or "operator@example.test", "password": os.environ.get("OPERATOR_PASSWORD") or "demo-password"}
    cookie = {"Cookie": call("/api/login", login)[1]["Set-Cookie"].split(";")[0]}
    waiting = call("/api/conversations?filter=waiting", **cookie)[0]["conversations"]
    mine = max(waiting, key=lambda item: item["at"])
    check(call(f"/api/conversations/{mine['id']}", **cookie)[0]["summary"], "the operator sees the conversation with a summary")
    call(f"/api/conversations/{mine['id']}/messages", {"text": "Вітаю, це оператор"}, **cookie)
    check(wait_for(auth, "operator")["text"] == "Вітаю, це оператор", "the reply of the operator reaches the customer")
    call(f"/api/conversations/{mine['id']}/status", {"status": "closed"}, **cookie)


if __name__ == "__main__":
    main()
