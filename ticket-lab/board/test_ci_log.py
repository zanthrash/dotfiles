import unittest
import ci_log as C

class T(unittest.TestCase):
    def test_parse_job(self):
        self.assertEqual(C.parse_job("https://app.circleci.com/pipelines/github/o/r/123/workflows/ab-c/jobs/4567"), ("o", "r", 4567))
        self.assertEqual(C.parse_job("https://app.circleci.com/pipelines/gh/o/r/1/workflows/x/jobs/9?invite=true"), ("o", "r", 9))
        self.assertIsNone(C.parse_job("https://github.com/o/r/actions/runs/1"))
    def test_new_link_resolves_via_api(self):
        wf, jid = "b9e9e146-7878-4550-aa9a-10bb4d2ea149", "d24c629d-5d76-4258-9284-867b7cb5b6a2"
        C.get = lambda url, token=None: {"items": [{"id": "x", "job_number": 1, "project_slug": "gh/o/r"}, {"id": jid, "job_number": 77, "project_slug": "gh/o/r"}]}
        self.assertEqual(C.resolve_job(f"https://app.circleci.com/workflow/{wf}/job/{jid}", "t"), ("o", "r", 77))
        self.assertIsNone(C.resolve_job(f"https://app.circleci.com/workflow/{wf}?utm=1", "t"))  # workflow only, no job

if __name__ == "__main__":
    unittest.main()
