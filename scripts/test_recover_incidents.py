import json
import os
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

import recover_incidents as r


DAY = date(2026, 12, 26)
URL = "https://www.dailysecu.com/news/articleView.html?idxno=210534"
OPENED = {URL: "블루칩스 기프트코인", "https://www.nbntv.co.kr/news/articleView.html?idxno=4029763": "블루칩스"}
QUERIES = {"개인정보 유출", "26일 공지"}
DATA = dict(organizations=[], incidents=[], reviewedOn="2026-12-25", trackingStartedOn="2026-12-26")
CHANGE = dict(id="bluechips-2026-12", org="블루칩스", category="platform", status="confirmed",
              type="개인정보 유출", title="기프트코인 거래내역 유출", summary="회원 거래내역이 유출됐습니다.",
              occurred="2026.12.23", extent="규모 미공개", extentLabel="", exposed=["거래내역"],
              sources=[dict(name="데일리시큐", url=URL)])


def report(day=DAY, **overrides):
    return dict(day=str(day), pending=[], decisions=[], changes=[CHANGE]) | overrides


class Recovery(unittest.TestCase):
    def test_unverified_reports(self):
        for result, pages, queries in [(report(), {}, QUERIES), (report(), OPENED, set()),
                                        (report(pending=["확인 중"]), OPENED, QUERIES),
                                        (report(changes=[CHANGE, CHANGE]), OPENED, QUERIES),
                                        (report(changes=[CHANGE | dict(extent="5명")]), OPENED, QUERIES),
                                        (report(), {URL+"a": "x", URL+"b": "y"}, QUERIES)]:
            with self.assertRaises(ValueError):
                r.apply_review(DATA, DAY, [], result, pages, queries)
        with self.assertRaises(ValueError):
            r.apply_review(DATA, DAY, [{"id":"missed"}], report(), OPENED, QUERIES)
        with self.assertRaises(ValueError):
            r.apply_review(DATA, DAY+r.DAY, [], report(DAY+r.DAY), OPENED, QUERIES)

    def test_follow_up(self):
        data = r.apply_review(DATA, DAY, [], report(), OPENED, QUERIES)
        next_day = DAY + r.DAY
        result = report(next_day, changes=[CHANGE | dict(summary="조사 결과를 발표했습니다.")])
        data = r.apply_review(data, next_day, [], result, OPENED, QUERIES)
        self.assertEqual(r.domestic_dates(data), {str(DAY)})
        self.assertEqual(len(data["incidents"][0]["timeline"]), 2)

    def test_real_git_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            cwd = Path.cwd()
            self.addCleanup(os.chdir, cwd)
            os.chdir(tmp)
            r.git("init", "-q", "-b", "main", "origin")
            os.chdir("origin")
            r.CATALOG.parent.mkdir(parents=True)
            r.save(r.CATALOG, DATA)
            r.save(r.NEWS, {"items":[]})
            r.git("add", "site")
            r.git("-c","user.name=test","-c","user.email=test@example.org","commit","-qm","base")
            r.git("clone","-q","--bare",".","../remote")
            os.chdir("..")
            r.git("clone","-q","remote","clone")
            os.chdir("clone")
            cache = Path(tmp)/"cache"
            def verify(data, sha=None):
                self.assertEqual(data, json.loads(r.git("show", "origin/main:site/data/incidents.json")))
            def results(*reports):
                return [(result, OPENED, QUERIES) for result in reports]
            with patch.object(r, "deployed", side_effect=verify), patch.object(r, "research") as research:
                research.side_effect = results(report(pending=["check"]), report(), report(), report())
                with self.assertRaises(ValueError):
                    r.recover(cache, False, DAY+2*r.DAY)
                self.assertEqual(r.sync()["reviewedOn"], str(DAY))
                self.assertTrue((cache/"2026-12-27.json").exists())
                next_day = DAY+r.DAY
                research.side_effect = results(report(next_day, changes=[]))
                r.recover(cache, False, DAY+2*r.DAY)
                self.assertEqual(r.sync()["reviewedOn"], str(next_day))
                self.assertEqual(r.git("rev-list","--count","HEAD"), "3")
                r.recover(cache, False, DAY+2*r.DAY)
                self.assertEqual(research.call_count, 5)

    def test_late_disclosure(self):
        day27 = DAY+r.DAY
        data = DATA | dict(reviewedOn=str(day27))
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, "sync", return_value=data), \
                patch.object(r, "headlines_for", return_value=[]), patch.object(r, "publish", return_value="commit") as push, \
                patch.object(r, "deployed") as verify, patch.object(r, "research", return_value=(report(),OPENED,QUERIES)):
            r.recover(Path(tmp), False, DAY+2*r.DAY)
            recovered = push.call_args.args[0]
            self.assertEqual(recovered["reviewedOn"], str(day27))
            self.assertEqual(r.domestic_dates(recovered), {str(DAY)})
            verify.assert_any_call(recovered, "commit")

    def test_evidence_requires_completed_opens(self):
        def event(ref, text, state="item.completed"):
            return json.dumps(dict(type=state, item=dict(
                type="web_search", action=dict(type="other"),
                results=[dict(url=URL, ref_id=ref, snippet=text, title="기사")])))
        invalid = "\n".join([event("turn0search0", "snippet"), event("turn1view0", "Internal error"),
                             event("turn2view0", "Total lines: 120", "item.started")])
        self.assertFalse(r.evidence(invalid)[0])
        self.assertIn(URL, r.evidence(event("turn3view0", "Total lines: 50"))[0])

    def test_deployment_must_match(self):
        import io
        with patch.object(r.subprocess, "check_output", return_value=b'[{"conclusion":"success"}]'), \
                patch.object(r.time, "sleep"), patch.object(r, "urlopen", side_effect=lambda *a, **kw: io.BytesIO(b'{}')):
            with self.assertRaisesRegex(RuntimeError, "public catalog differs"):
                r.deployed(DATA, "abcdef")

    def test_retry_failed_pages(self):
        import io
        runs = [b'[{"conclusion":"failure","databaseId":42}]', b'[{"conclusion":"success"}]']
        with patch.object(r.subprocess, "check_output", side_effect=runs), \
                patch.object(r.subprocess, "run") as rerun, patch.object(r.time, "sleep"), \
                patch.object(r, "urlopen", return_value=io.BytesIO(json.dumps(DATA).encode())):
            r.deployed(DATA, "abcdef")
            self.assertEqual(rerun.call_args.args[0][:4], ["gh","run","rerun","42"])

    def test_retry_requires_fresh_sources(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, "headlines_for", return_value=[]), \
                patch.object(r, "publish") as publish, patch.object(r, "research") as review:
            review.side_effect = [(report(pending=["확인 필요"]), OPENED, QUERIES),
                                  (report(), {}, {"다른 검색"})]
            with self.assertRaises(ValueError):
                r.recover_day(DAY, Path(tmp), False, DATA)
            publish.assert_not_called()
            self.assertTrue((Path(tmp)/"2026-12-26.json").exists())

    def test_deferred_does_not_block_verified_disclosures_or_next_day(self):
        headlines = [dict(id="confirmed"), dict(id="uncertain", title="통지일 확인 중")]
        decisions = [dict(id="confirmed", result=CHANGE["id"], reason="공지 확인"),
                     dict(id="uncertain", result="defer", reason="최초 공개일 미상")]
        next_day = DAY + r.DAY
        with tempfile.TemporaryDirectory() as tmp, patch.object(r, "sync", return_value=DATA), \
                patch.object(r, "headlines_for", side_effect=[headlines, []]), \
                patch.object(r, "publish", return_value="commit") as push, \
                patch.object(r, "deployed"), patch.object(r, "research") as review:
            review.side_effect = [(report(decisions=decisions), OPENED, QUERIES),
                                  (report(next_day, changes=[]), OPENED, QUERIES)]
            r.recover(Path(tmp), False, next_day+r.DAY)
            self.assertEqual(push.call_count, 2)
            data = push.call_args.args[0]
            self.assertEqual(data["reviewedOn"], str(next_day))
            self.assertEqual(r.domestic_dates(data), {str(DAY)})
            path = Path(tmp)/"deferred/uncertain.json"
            self.assertEqual(json.loads(path.read_text())["headline"], headlines[1])
            review.side_effect = [(report(decisions=decisions[1:], changes=[]), OPENED, QUERIES)]
            self.assertFalse(r.retry_one(path, data))
            self.assertTrue(path.exists())
            earlier = DAY - r.DAY
            data["trackingStartedOn"] = str(earlier)
            resolved = report(earlier, decisions=[dict(id="uncertain", result="other", reason="공지 확인")],
                              changes=[CHANGE | dict(id="other", org="다른 회사", title="다른 사건")])
            review.side_effect = [(resolved, OPENED, QUERIES)]
            self.assertTrue(r.retry_one(path, data))
            self.assertFalse(path.exists())
            self.assertEqual(push.call_args.args[0]["reviewedOn"], str(next_day))
            self.assertIn(str(earlier), r.domestic_dates(push.call_args.args[0]))

    def test_defer_cannot_create_false_quiet_day(self):
        decision = dict(id="uncertain", result="defer", reason="통지일 미확인")
        with self.assertRaisesRegex(ValueError, "quiet day"):
            r.apply_review(DATA, DAY, [{"id":"uncertain"}],
                           report(changes=[], decisions=[decision]), OPENED, QUERIES)

    def test_invalid_source_quarantined_without_publishing_unsupported_change(self):
        broken = CHANGE | dict(id="broken", sources=[dict(name="기사", url="https://example.org/unknown")])
        decision = dict(id="news", result="broken", reason="확인 필요")
        result = report(decisions=[decision], changes=[CHANGE, broken])
        cleaned = r.separate_unverified(DATA, DAY, result, OPENED, QUERIES)
        self.assertEqual(cleaned["decisions"][0]["result"], "defer")
        updated = r.apply_review(DATA, DAY, [dict(id="news")], cleaned, OPENED, QUERIES)
        self.assertEqual([c["id"] for c in updated["incidents"]], [CHANGE["id"]])

    def test_membership_is_not_the_number_of_victims(self):
        change = CHANGE | dict(extent="피해 인원을 공개하지 않았습니다. 약 14만 3000명은 전체 회원 수입니다.")
        updated = r.apply_review(DATA, DAY, [], report(changes=[change]), OPENED, QUERIES)
        self.assertNotIn("extentLabel", updated["incidents"][0])
