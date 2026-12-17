import unittest
import ci_log as C

class T(unittest.TestCase):
    def test_parse_job(self):
        self.assertEqual(C.parse_job("https://app.circleci.com/pipelines/github/o/r/123/workflows/ab-c/jobs/4567"), ("o", "r", 4567))
        self.assertEqual(C.parse_job("https://app.circleci.com/pipelines/gh/o/r/1/workflows/x/jobs/9?invite=true"), ("o", "r", 9))
        self.assertIsNone(C.parse_job("https://github.com/o/r/actions/runs/1"))

if __name__ == "__main__":
    unittest.main()
