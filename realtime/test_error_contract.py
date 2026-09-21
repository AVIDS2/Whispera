from __future__ import annotations

import unittest

from .backend_main import RealtimeAppConfig, _assistant_error_payload
from llm_module.llm import _extract_error_message
from .llm_client import LocalLLMClient


class AssistantErrorContractTest(unittest.TestCase):
    def test_content_filter_is_terminal_and_safe_to_show(self) -> None:
        payload = _assistant_error_payload(RuntimeError("Provider finish_reason: content_filter"))
        self.assertEqual(payload["code"], "content_filter")
        self.assertFalse(payload["retryable"])
        self.assertIn("安全策略", payload["message"])

    def test_timeout_is_retryable(self) -> None:
        payload = _assistant_error_payload(TimeoutError("LLM request deadline exceeded"))
        self.assertEqual(payload["code"], "timeout")
        self.assertTrue(payload["retryable"])

    def test_provider_code_survives_openai_compat_sse_adapter(self) -> None:
        message = _extract_error_message({"code": "content_filter", "message": "blocked"})
        payload = _assistant_error_payload(RuntimeError(message))
        self.assertEqual(payload["code"], "content_filter")
        self.assertFalse(payload["retryable"])

    def test_closing_a_running_stream_does_not_raise(self) -> None:
        class RunningStream:
            def close(self) -> None:
                raise ValueError("generator already executing")

        LocalLLMClient.close_stream(RunningStream())

    def test_runtime_timeout_has_a_bounded_default(self) -> None:
        self.assertEqual(RealtimeAppConfig().llm_timeout_seconds, 75.0)


if __name__ == "__main__":
    unittest.main()
