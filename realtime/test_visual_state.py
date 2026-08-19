import unittest

from realtime.backend_main import VISUAL_STATES, _visual_state_payload


class VisualStateProtocolTest(unittest.TestCase):
    def test_catalog_matches_native_character(self) -> None:
        self.assertEqual(len(VISUAL_STATES), 39)

    def test_payload_is_bounded_and_preserves_native_effect(self) -> None:
        payload = _visual_state_payload(
            {
                "type": "visual_state",
                "state": "celebrate",
                "source": "show_assistant_expression",
                "phase": "expression",
                "duration_ms": 99_999,
                "priority": 200,
                "effect": "burst",
            }
        )
        self.assertEqual(
            payload,
            {
                "type": "visual.state",
                "state": "celebrate",
                "source": "show_assistant_expression",
                "phase": "expression",
                "duration_ms": 10_000,
                "priority": 100,
                "effect": "burst",
            },
        )

    def test_unknown_state_is_rejected(self) -> None:
        self.assertIsNone(_visual_state_payload({"type": "visual_state", "state": "made-up"}))


if __name__ == "__main__":
    unittest.main()
