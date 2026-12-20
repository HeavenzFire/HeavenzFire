"""Offline-first curriculum and assessment primitives; Python standard library only."""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any


class CurriculumError(ValueError):
    """Raised when a curriculum is malformed or references are invalid."""


class LearningSystem:
    def __init__(self, curriculum_dir: Path):
        self.curriculum_dir = Path(curriculum_dir)

    def _load(self, course_id: str) -> dict[str, Any]:
        if not course_id or Path(course_id).name != course_id or course_id in {".", ".."}:
            raise CurriculumError("Invalid course identifier")
        path = self.curriculum_dir / f"{course_id}.json"
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CurriculumError(f"Cannot load course: {course_id}") from exc
        self._validate(data, course_id)
        return data

    @staticmethod
    def _validate(data: Any, expected_id: str) -> None:
        if not isinstance(data, dict) or data.get("course_id") != expected_id:
            raise CurriculumError("Course object or course_id is invalid")
        if not isinstance(data.get("title"), str) or not data["title"].strip():
            raise CurriculumError("Course title is required")
        modules = data.get("modules")
        if not isinstance(modules, list) or not modules:
            raise CurriculumError("At least one module is required")
        seen = set()
        for module in modules:
            if not isinstance(module, dict):
                raise CurriculumError("Module must be an object")
            mid = module.get("module_id")
            if not isinstance(mid, str) or not mid or mid in seen:
                raise CurriculumError("Module IDs must be unique non-empty strings")
            seen.add(mid)
            if not isinstance(module.get("objectives"), list) or not module["objectives"]:
                raise CurriculumError(f"Module {mid} needs learning objectives")
            if not isinstance(module.get("lesson"), str) or not module["lesson"].strip():
                raise CurriculumError(f"Module {mid} needs lesson text")
            questions = module.get("assessment")
            if not isinstance(questions, list) or not questions:
                raise CurriculumError(f"Module {mid} needs assessment questions")
            qids = set()
            for question in questions:
                if not isinstance(question, dict):
                    raise CurriculumError("Question must be an object")
                qid = question.get("question_id")
                options = question.get("options")
                answer = question.get("answer")
                if (not isinstance(qid, str) or not qid or qid in qids
                        or not isinstance(options, dict) or len(options) < 2
                        or answer not in options):
                    raise CurriculumError(f"Invalid assessment item in {mid}")
                qids.add(qid)
            threshold = module.get("pass_percent")
            if not isinstance(threshold, int) or not 1 <= threshold <= 100:
                raise CurriculumError(f"Invalid pass threshold in {mid}")

    def list_courses(self) -> list[dict[str, str]]:
        result = []
        for path in sorted(self.curriculum_dir.glob("*.json")):
            data = self._load(path.stem)
            result.append({"course_id": data["course_id"], "title": data["title"],
                           "version": str(data.get("version", "1.0"))})
        return result

    def get_lesson(self, course_id: str, module_id: str) -> dict[str, Any]:
        data = self._load(course_id)
        for module in data["modules"]:
            if module["module_id"] == module_id:
                return {k: module[k] for k in
                        ("module_id", "title", "level", "objectives", "lesson", "assessment")
                        if k in module}
        raise CurriculumError(f"Unknown module: {module_id}")

    def assess(self, course_id: str, module_id: str,
               answers: dict[str, str]) -> dict[str, Any]:
        if not isinstance(answers, dict):
            raise CurriculumError("Answers must be a mapping")
        data = self._load(course_id)
        module = next((m for m in data["modules"] if m["module_id"] == module_id), None)
        if module is None:
            raise CurriculumError(f"Unknown module: {module_id}")
        questions = module["assessment"]
        correct = sum(1 for q in questions if answers.get(q["question_id"]) == q["answer"])
        score = round(100 * correct / len(questions))
        return {
            "course_id": course_id,
            "module_id": module_id,
            "correct": correct,
            "total": len(questions),
            "score_percent": score,
            "pass_percent": module["pass_percent"],
            "passed": score >= module["pass_percent"],
            "status": "passed" if score >= module["pass_percent"] else "needs_review",
        }

    @staticmethod
    def record_result(path: Path, learner_id: str, course_id: str,
                      module_id: str, result: dict[str, Any]) -> None:
        """Persist a minimal result locally; caller chooses destination and pseudonymous ID."""
        if not all(isinstance(v, str) and v.strip()
                   for v in (learner_id, course_id, module_id)):
            raise ValueError("Learner, course, and module IDs are required")
        if not isinstance(result, dict) or result.get("course_id") != course_id or result.get("module_id") != module_id:
            raise ValueError("Result does not match course/module")
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        records = []
        if path.exists():
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(loaded, list):
                raise ValueError("Progress file must contain a JSON list")
            records = loaded
        records.append({"learner_id": learner_id, "course_id": course_id,
                        "module_id": module_id, "result": result})
        fd, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(records, stream, ensure_ascii=False, indent=2)
                stream.write("\n")
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp_name, path)
        finally:
            if os.path.exists(temp_name):
                os.unlink(temp_name)
