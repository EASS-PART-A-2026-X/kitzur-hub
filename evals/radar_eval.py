"""The exam-hint radar suite: each lecture through the real ``analyze_lecture`` pipeline."""

from app.models.job import JobKind
from sqlmodel import Session, col, select

from evals.datasets import load_radar_cases
from evals.harness import CaseSetup, CourseDb, EvalEnv, attempt, case_transport, course_db, run_job
from evals.recording_files import RecordingKey
from evals.scoring_radar import RadarHitRecord, score_radar_case
from evals.seeding import add_lecture
from evals.types import CaseResult, CourseSpec, RadarCase, SuiteName

RadarEvidence = tuple[list[RadarHitRecord], dict[int, str]]
NO_EVIDENCE: RadarEvidence = ([], {})


def case_lecture_id(db: CourseDb, case: RadarCase) -> int:
    """Return the course lecture the case names, or add the case's own transcript to its copy.

    Developer note: an extra transcript is seeded per case, never listed in ``course.json``, so
    the course's other suites (and their embeddings recording) never see it.
    """
    for lecture_id, name in db.lecture_files.items():
        if name == case.lecture:
            return lecture_id
    with Session(db.engine) as session:
        lecture_id = add_lecture(session, db.course_id, case.lecture)
        session.commit()
    return lecture_id


def radar_evidence(env: EvalEnv, course: CourseSpec, case: RadarCase) -> RadarEvidence:
    """Analyze the case's lecture on a copy of the course; return its saved hits and segments.

    Developer note: the analysis does not search, so the course template is not embedded.

    Raises:
        CaseFailed: The analysis job failed.
    """
    from app.job_payloads import AnalyzeLectureInput
    from app.models.lecture_analysis import RadarHit

    with course_db(env, course, CaseSetup(case.id, exams=[], embedded=False)) as db:
        lecture_id = case_lecture_id(db, case)
        body = AnalyzeLectureInput(lecture_id=lecture_id)
        with case_transport(env, RecordingKey(SuiteName.RADAR, case.id)) as transport:
            run_job(env, db, JobKind.ANALYZE_LECTURE, body, transport)
        with Session(db.engine) as session:
            rows = session.exec(
                select(RadarHit)
                .where(RadarHit.lecture_id == lecture_id)
                .order_by(col(RadarHit.segment_index))
            )
            hits = [RadarHitRecord(r.segment_index, r.quote, r.topic, r.reason) for r in rows]
        segments = {
            index: segment.text
            for (owner, index), segment in db.segments().items()
            if owner == lecture_id
        }
        return hits, segments


def run_radar(env: EvalEnv, course: CourseSpec) -> list[CaseResult]:
    """Run and score every radar case of a course.

    Args:
        env: How to reach the AI service.
        course: The course.

    Returns:
        One result per case; a case that failed scores zero on recall and precision.
    """
    results: list[CaseResult] = []
    for case in load_radar_cases(course):
        evidence, error = attempt(lambda case=case: radar_evidence(env, course, case))
        hits, segments = evidence or NO_EVIDENCE
        results.append(
            CaseResult(case.id, course.slug, score_radar_case(case, hits, segments), error)
        )
    return results
