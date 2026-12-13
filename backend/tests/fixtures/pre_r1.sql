-- A database made by the backend at commit 629f0f5 (before R1, synthetic data), dumped with
-- sqlite3 iterdump; the FTS5 internals are replaced by its CREATE and INSERT statements.
BEGIN TRANSACTION;
CREATE TABLE attempt (
	id INTEGER NOT NULL, 
	question_id INTEGER NOT NULL, 
	correct BOOLEAN NOT NULL, 
	chosen_index INTEGER, 
	answered_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(question_id) REFERENCES question (id) ON DELETE CASCADE
);
CREATE TABLE course (
	name VARCHAR(80) NOT NULL, 
	code VARCHAR(20) NOT NULL, 
	semester VARCHAR(20) NOT NULL, 
	exam_date DATE, 
	id INTEGER NOT NULL, 
	PRIMARY KEY (id)
);
INSERT INTO "course" VALUES('Demo','DEMO-1','2027A',NULL,1);
CREATE TABLE job (
	id INTEGER NOT NULL, 
	kind VARCHAR(14) NOT NULL, 
	status VARCHAR(7) NOT NULL, 
	course_id INTEGER, 
	attempt INTEGER NOT NULL, 
	worker VARCHAR, 
	lease_until DATETIME, 
	available_at DATETIME NOT NULL, 
	started_at DATETIME, 
	input JSON NOT NULL, 
	result JSON, 
	error VARCHAR, 
	created_at DATETIME NOT NULL, 
	finished_at DATETIME, 
	PRIMARY KEY (id), 
	FOREIGN KEY(course_id) REFERENCES course (id) ON DELETE CASCADE
);
INSERT INTO "job" VALUES(1,'GENERAL_ANSWER','DONE',NULL,1,NULL,NULL,'2026-12-01 10:00:00.000000','2026-12-01 10:00:00.000000','{"question": "What is Docker?"}','{"answer": "An app"}',NULL,'2026-12-01 10:00:00.000000','2026-12-01 10:00:00.000000');
INSERT INTO "job" VALUES(2,'ASK_LECTURE','DONE',1,1,NULL,NULL,'2026-12-01 10:00:00.000000','2026-12-01 10:00:00.000000','{"question": "What does Docker run?", "lecture_id": null}','{"supported": true, "answer": "Containers", "general_answer": null, "citations": [{"lecture_id": 1, "lecture_title": "Lecture 1", "seg_index": 0, "start_sec": 0.0, "end_sec": 10.0, "speaker": "\u05de\u05e8\u05e6\u05d4", "quote": "runs containers"}]}',NULL,'2026-12-01 10:00:00.000000','2026-12-01 10:00:00.000000');
INSERT INTO "job" VALUES(3,'ASK_LECTURE','FAILED',1,3,NULL,NULL,'2026-12-01 11:00:00.000000','2026-12-01 11:00:00.000000','{"question": "What is a volume?", "lecture_id": null}','null','ai_unavailable','2026-12-01 11:00:00.000000','2026-12-01 11:00:00.000000');
CREATE TABLE jobevent (
	id INTEGER NOT NULL, 
	job_id INTEGER NOT NULL, 
	seq INTEGER NOT NULL, 
	type VARCHAR(40) NOT NULL, 
	data JSON NOT NULL, 
	at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (job_id, seq), 
	FOREIGN KEY(job_id) REFERENCES job (id) ON DELETE CASCADE
);
INSERT INTO "jobevent" VALUES(1,1,1,'queued','{"position": 1}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(2,1,2,'attempt_started','{"attempt": 1}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(3,1,3,'ai_request_sent','{"model": "test"}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(4,1,4,'chars_received','{"chars": 6}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(5,1,5,'answer_saved','{"chars": 6}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(6,2,1,'queued','{"position": 1}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(7,2,2,'attempt_started','{"attempt": 1}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(8,2,3,'segments_retrieved','{"segments": 1, "lectures": 1}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(9,2,4,'ai_request_sent','{"model": "test", "mode": "lecture"}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(10,2,5,'chars_received','{"chars": 10}','2026-12-01 10:00:00.000000');
INSERT INTO "jobevent" VALUES(11,2,6,'answer_saved','{"supported": true, "citations": 1, "chars": 10, "quotes_dropped": 0}','2026-12-01 10:00:00.000000');
CREATE TABLE lecture (
	title VARCHAR(200) NOT NULL, 
	held_on DATE, 
	id INTEGER NOT NULL, 
	course_id INTEGER NOT NULL, 
	source_format VARCHAR(9) NOT NULL, 
	segments JSON NOT NULL, 
	duration_sec FLOAT NOT NULL, 
	sha256 VARCHAR(64) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (course_id, sha256), 
	FOREIGN KEY(course_id) REFERENCES course (id) ON DELETE CASCADE
);
INSERT INTO "lecture" VALUES('Lecture 1',NULL,1,1,'TEXT','[{"start_sec": 0.0, "end_sec": 10.0, "speaker": "\u05de\u05e8\u05e6\u05d4", "text": "Docker runs containers"}, {"start_sec": 10.0, "end_sec": 20.0, "speaker": "\u05e1\u05d8\u05d5\u05d3\u05e0\u05d8/\u05d9\u05ea", "text": "What is an image?"}, {"start_sec": 20.0, "end_sec": 30.0, "speaker": "\u05dc\u05d0 \u05d9\u05d3\u05d5\u05e2", "text": "Noise"}]',30.0,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','2026-12-01 10:00:00.000000');
CREATE TABLE material (
	kind VARCHAR(9) NOT NULL, 
	filename VARCHAR(200) NOT NULL, 
	id INTEGER NOT NULL, 
	course_id INTEGER NOT NULL, 
	text VARCHAR NOT NULL, 
	page_count INTEGER, 
	sha256 VARCHAR(64) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	UNIQUE (course_id, sha256), 
	FOREIGN KEY(course_id) REFERENCES course (id) ON DELETE CASCADE
);
CREATE TABLE question (
	type VARCHAR(9) NOT NULL, 
	prompt VARCHAR(500) NOT NULL, 
	id INTEGER NOT NULL, 
	course_id INTEGER NOT NULL, 
	lecture_id INTEGER, 
	options JSON NOT NULL, 
	correct_index INTEGER, 
	answer VARCHAR(1500), 
	explanation VARCHAR(1500), 
	source_quote VARCHAR(300), 
	PRIMARY KEY (id), 
	FOREIGN KEY(course_id) REFERENCES course (id) ON DELETE CASCADE, 
	FOREIGN KEY(lecture_id) REFERENCES lecture (id) ON DELETE CASCADE
);
CREATE TABLE task (
	title VARCHAR(200) NOT NULL, 
	kind VARCHAR(8) NOT NULL, 
	due_at DATETIME, 
	weight_pct INTEGER, 
	status VARCHAR(5) NOT NULL, 
	id INTEGER NOT NULL, 
	course_id INTEGER NOT NULL, 
	origin VARCHAR(8) NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(course_id) REFERENCES course (id) ON DELETE CASCADE
);
CREATE INDEX ix_lecture_course_id ON lecture (course_id);
CREATE INDEX ix_task_course_id ON task (course_id);
CREATE INDEX ix_material_course_id ON material (course_id);
CREATE INDEX ix_job_course_id ON job (course_id);
CREATE INDEX ix_job_status_available ON job (status, available_at, id);
CREATE INDEX ix_question_lecture_id ON question (lecture_id);
CREATE INDEX ix_question_course_id ON question (course_id);
CREATE INDEX ix_jobevent_job_id ON jobevent (job_id);
CREATE INDEX ix_attempt_question_id ON attempt (question_id);
CREATE VIRTUAL TABLE segment_fts USING fts5(
    text,
    course_id UNINDEXED,
    lecture_id UNINDEXED,
    seg_index UNINDEXED,
    tokenize='trigram'
);
INSERT INTO segment_fts (text, course_id, lecture_id, seg_index) VALUES ('Docker runs containers', 1, 1, 0);
INSERT INTO segment_fts (text, course_id, lecture_id, seg_index) VALUES ('What is an image?', 1, 1, 1);
INSERT INTO segment_fts (text, course_id, lecture_id, seg_index) VALUES ('Noise', 1, 1, 2);
COMMIT;
