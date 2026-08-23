from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from . import backend_main


class FakeRuntime:
    def __init__(self, _config):
        self.realtime_connections: dict[str, asyncio.Queue] = {}


class AssistantSpeakControlTest(unittest.TestCase):
    def make_app(self):
        with patch.object(backend_main, "RealtimeRuntime", FakeRuntime):
            app = backend_main.create_app(backend_main.RealtimeAppConfig())
        self.app = app
        return app

    def endpoint(self):
        return next(
            route.endpoint
            for route in self.app.routes
            if getattr(route, "path", None) == "/control/assistant/speak"
        )

    def test_no_connection_is_an_explicit_noop(self) -> None:
        self.make_app()
        response = asyncio.run(
            self.endpoint()(
                SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
                {"text": "后台任务已完成", "source": "task", "task_id": "task-1"},
            )
        )
        self.assertEqual(
            response,
            {
                "ok": True,
                "queued": False,
                "recipient_count": 0,
                "task_id": "task-1",
                "source": "task",
                "session_id": None,
            },
        )

    def test_active_connection_receives_structured_queue_event(self) -> None:
        self.make_app()
        queue = asyncio.Queue()
        self.app.state.realtime_runtime.realtime_connections["jarvis-live"] = queue
        response = asyncio.run(
            self.endpoint()(
                SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
                {
                    "text": "屏幕任务已经完成。",
                    "source": "screen_task",
                    "task_id": "screen-42",
                    "session_id": "jarvis-live",
                },
            )
        )
        event = queue.get_nowait()

        self.assertEqual(response["queued"], True)
        self.assertEqual(response["recipient_count"], 1)
        self.assertEqual(
            event,
            {
                "type": "assistant.speak",
                "text": "屏幕任务已经完成。",
                "source": "screen_task",
                "task_id": "screen-42",
                "session_id": "jarvis-live",
            },
        )

    def test_empty_text_is_rejected_without_queueing(self) -> None:
        self.make_app()
        with self.assertRaises(backend_main.HTTPException) as context:
            asyncio.run(
                self.endpoint()(
                    SimpleNamespace(client=SimpleNamespace(host="127.0.0.1")),
                    {"text": "  "},
                )
            )
        self.assertEqual(context.exception.status_code, 400)

    def test_non_loopback_control_is_rejected(self) -> None:
        self.make_app()
        with self.assertRaises(backend_main.HTTPException) as context:
            asyncio.run(
                self.endpoint()(
                    SimpleNamespace(client=SimpleNamespace(host="192.168.1.20")),
                    {"text": "不应该发声"},
                )
            )
        self.assertEqual(context.exception.status_code, 403)


class AssistantSpeakQueueTest(unittest.TestCase):
    def test_targeted_enqueue_does_not_broadcast(self) -> None:
        queues = {"one": asyncio.Queue(), "two": asyncio.Queue()}
        count = backend_main._enqueue_assistant_speak(
            queues,
            "只发给 one",
            "task",
            "task-2",
            session_id="one",
        )
        self.assertEqual(count, 1)
        self.assertEqual(queues["one"].get_nowait()["session_id"], "one")
        self.assertTrue(queues["two"].empty())

    def test_multiple_messages_preserve_fifo_order(self) -> None:
        queue = asyncio.Queue()
        connections = {"live": queue}
        backend_main._enqueue_assistant_speak(connections, "第一条", "task", "one", session_id="live")
        backend_main._enqueue_assistant_speak(connections, "第二条", "task", "two", session_id="live")
        self.assertEqual(queue.get_nowait()["task_id"], "one")
        self.assertEqual(queue.get_nowait()["task_id"], "two")


if __name__ == "__main__":
    unittest.main()
