-- A database made by the EX1 backend at commit 6b86c18 (courses, lectures and tasks only): the
-- DDL its models create, with one synthetic row per table. Never regenerate it from today's models.
BEGIN TRANSACTION;
CREATE TABLE course (
	name VARCHAR(80) NOT NULL,
	code VARCHAR(20) NOT NULL,
	semester VARCHAR(20) NOT NULL,
	exam_date DATE,
	id INTEGER NOT NULL,
	PRIMARY KEY (id)
);
INSERT INTO course VALUES('Alg','ALG-1','2027A',NULL,1);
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
INSERT INTO lecture VALUES('L1',NULL,1,1,'TEXT','[{"start_sec": 0.0, "end_sec": 60.0, "speaker": "מרצה", "text": "Graphs"}]',60.0,'abc','2026-12-01 10:00:00.000000');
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
INSERT INTO task VALUES('EX1','HOMEWORK','2026-12-10 23:59:00.000000',20,'DOING',1,1,'MANUAL');
CREATE INDEX ix_lecture_course_id ON lecture (course_id);
CREATE INDEX ix_task_course_id ON task (course_id);
COMMIT;
