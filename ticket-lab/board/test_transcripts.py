import os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import transcripts as T


def u(ts, content, **kw):
    return {"type": "user", "timestamp": ts, "sessionId": "s1", "uuid": ts, "message": {"role": "user", "content": content}, **kw}


def a(ts, mid, inp=1, out=10, cr=100, cw=50, model="claude-sonnet-5-5"):
    return {"type": "assistant", "timestamp": ts, "sessionId": "s1", "message": {"id": mid, "model": model, "usage": {"input_tokens": inp, "output_tokens": out, "cache_read_input_tokens": cr, "cache_creation_input_tokens": cw, "cache_creation": {"ephemeral_1h_input_tokens": cw, "ephemeral_5m_input_tokens": 0}}}}


class Transcripts(unittest.TestCase):
    def test_ticket_from_folder_name(self):
        self.assertEqual(T.ticket_of_dir("-Users-x-work--worktrees-experience-marketplace-EMFTD-125-move-cms"), "EMFTD-125")

    def test_only_typed_messages_are_touches(self):
        lines = [u("2026-12-01T10:00:00Z", "do it"), u("2026-12-01T10:00:05Z", [{"type": "tool_result", "content": "x"}]),
                 u("2026-12-01T10:00:06Z", "sub prompt", isSidechain=True), u("2026-12-01T10:00:07Z", "<system-reminder>x</system-reminder>"),
                 u("2026-12-01T10:01:00Z", [{"type": "text", "text": "yes"}])]
        ev = T.events_from_lines(lines, "K-1", "r")
        self.assertEqual(sum(e["kind"] == "touch" for e in ev), 2)

    def test_streamed_message_counts_once_and_usage_sums_per_hour(self):
        lines = [a("2026-12-01T10:00:01Z", "m1", out=5), a("2026-12-01T10:00:02Z", "m1", out=10), a("2026-12-01T10:30:00Z", "m2", out=20)]
        us = [e for e in T.events_from_lines(lines, "K-1", "r") if e["kind"] == "usage"]
        self.assertEqual(len(us), 1)
        self.assertEqual(us[0]["detail"]["out"], 30)
        self.assertEqual(us[0]["detail"]["cache_write_1h"], 100)

    def test_active_time_ignores_long_gaps(self):
        lines = [u("2026-12-01T10:00:00Z", "go"), a("2026-12-01T10:02:00Z", "m1"), a("2026-12-01T11:30:00Z", "m2")]
        act = [e for e in T.events_from_lines(lines, "K-1", "r") if e["kind"] == "agent_active"]
        self.assertEqual(sum(e["detail"]["seconds"] for e in act), 120)

    def test_rerun_ids_are_stable(self):
        lines = [u("2026-12-01T10:00:00Z", "go"), a("2026-12-01T10:02:00Z", "m1")]
        self.assertEqual([e["id"] for e in T.events_from_lines(lines, "K", "r")], [e["id"] for e in T.events_from_lines(lines, "K", "r")])


if __name__ == "__main__":
    unittest.main()
