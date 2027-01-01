-- A database as version 0.3.2 left it, with made-up people. Never edited: every later version has to open it.
PRAGMA foreign_keys = OFF;
BEGIN TRANSACTION;
CREATE TABLE ai_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, created INTEGER NOT NULL) STRICT, WITHOUT ROWID;
CREATE TABLE ai_connections (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('key', 'app')), client TEXT, history INTEGER NOT NULL,
  created INTEGER NOT NULL, used INTEGER
, weight INTEGER NOT NULL DEFAULT 0) STRICT, WITHOUT ROWID;
INSERT INTO "ai_connections" VALUES('DPtY1N4JQ6YFLiwe','b2bba5da-3bb3-4186-9b9c-aa4749be5116','Test AI','key',NULL,1,1798104543831,NULL,0);
CREATE TABLE ai_tokens (
  hash BLOB PRIMARY KEY, connection TEXT NOT NULL REFERENCES ai_connections ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('key', 'access', 'refresh')), expires INTEGER, rotated INTEGER
) STRICT, WITHOUT ROWID;
INSERT INTO "ai_tokens" VALUES(X'5B057BD6310A908C4681F94B4FD87B03D4CEB7C63050BE2257D7ED9E58EDE8FD','DPtY1N4JQ6YFLiwe','key',NULL,NULL);
CREATE TABLE coaches (
  id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  coach TEXT NOT NULL REFERENCES users ON DELETE CASCADE, history INTEGER NOT NULL, since INTEGER NOT NULL, weight INTEGER NOT NULL DEFAULT 0, hurts_since INTEGER,
  UNIQUE (person, coach), CHECK (person <> coach)
) STRICT, WITHOUT ROWID;
INSERT INTO "coaches" VALUES('Yx6HDVIoZ1Yc5jDX','b2bba5da-3bb3-4186-9b9c-aa4749be5116','79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d',1,1798104543827,0,NULL);
CREATE TABLE emails (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, address TEXT NOT NULL UNIQUE, since INTEGER NOT NULL,
  shut INTEGER NOT NULL DEFAULT 0           -- until then it brings no new password: somebody else was in the mailbox
) STRICT, WITHOUT ROWID;
CREATE TABLE emails_before (
  address TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, until INTEGER NOT NULL,
  code BLOB NOT NULL
) STRICT, WITHOUT ROWID;
CREATE TABLE "feedback" (
  n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, -- user: null for a report from outside
  at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL, about TEXT, exercise TEXT, moment REAL,
  text TEXT NOT NULL, app TEXT NOT NULL, seen TEXT, done_at INTEGER, movement TEXT, -- app, seen and movement: JSON
  nameless INTEGER NOT NULL DEFAULT 0, UNIQUE (user, id)
) STRICT;
INSERT INTO "feedback" VALUES(1,'b2bba5da-3bb3-4186-9b9c-aa4749be5116','aaaaaaaa1',1798107163542,0,'app',NULL,NULL,NULL,'try','{}',NULL,NULL,NULL,0);
INSERT INTO "feedback" VALUES(2,'79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','petr-0001',1798100000000,1,'app',NULL,NULL,NULL,'Done before details','{}','{"facts":{"webgl":true}}',1798100000000,NULL,0);
CREATE TABLE "feedback_pictures" (
  n INTEGER PRIMARY KEY REFERENCES "feedback" ON DELETE CASCADE, jpeg BLOB NOT NULL
) STRICT;
INSERT INTO "feedback_pictures" VALUES(1,X'FFD8FFE0');
CREATE TABLE friends (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL UNIQUE,
  minutes INTEGER NOT NULL, since INTEGER NOT NULL -- minutes: from UTC to the person's own day
) STRICT, WITHOUT ROWID;
INSERT INTO "friends" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','friend-eva',60,1798100000000);
CREATE TABLE googles (
  sub TEXT PRIMARY KEY, user TEXT NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE, since INTEGER NOT NULL,
  shut INTEGER NOT NULL DEFAULT 0           -- until then it opens no new device, for the same reason
) STRICT, WITHOUT ROWID;
CREATE TABLE gym_edits (
  n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE,
  user TEXT REFERENCES users ON DELETE SET NULL, at INTEGER NOT NULL,
  field TEXT NOT NULL, key TEXT, was TEXT NOT NULL, now TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0
, state TEXT NOT NULL DEFAULT 'done' CHECK (state IN ('waits', 'done', 'dropped')), how TEXT NOT NULL DEFAULT 'free' CHECK (how IN ('free', 'alone', 'agreed', 'slow'))) STRICT;
INSERT INTO "gym_edits" VALUES(1,'e1','example','b2bba5da-3bb3-4186-9b9c-aa4749be5116',1798104543830,'part','smith','null','"here"',0,'done','free');
CREATE TABLE gym_fresh (
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, part TEXT NOT NULL, user TEXT REFERENCES users ON DELETE SET NULL,
  PRIMARY KEY (gym, part)
) STRICT, WITHOUT ROWID;
CREATE TABLE gym_hidden (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  against TEXT NOT NULL REFERENCES users ON DELETE CASCADE, gym TEXT NOT NULL, at INTEGER NOT NULL,
  UNIQUE (user, against), CHECK (user <> against)
) STRICT, WITHOUT ROWID;
CREATE TABLE gym_reports (
  n INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, id TEXT NOT NULL, at INTEGER NOT NULL,
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, edit TEXT, why TEXT NOT NULL, text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0, done_at INTEGER, UNIQUE (user, id)
) STRICT;
CREATE TABLE gym_undone (
  gym TEXT NOT NULL REFERENCES gyms ON DELETE CASCADE, against TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  by TEXT NOT NULL REFERENCES users ON DELETE CASCADE, at INTEGER NOT NULL, shut INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE gyms (id TEXT PRIMARY KEY, rev INTEGER NOT NULL UNIQUE, body TEXT NOT NULL) STRICT, WITHOUT ROWID;
INSERT INTO "gyms" VALUES('example',2,'{"id":"example","name":"Example Gym","place":"Example Street 1","private":false,"answers":{"smith":"here"},"bars":[{"id":"barbell","part":"barbell","kg":20.0},{"id":"ez-bar","part":"ez-bar","kg":10.0},{"id":"trap-bar","part":"trap-bar","kg":25.0}],"empty":{},"ratio":{},"removed":false}');
CREATE TABLE hevy_keys (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, sealed BLOB NOT NULL, since INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE TABLE hevy_sent (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, repeat TEXT NOT NULL, body BLOB NOT NULL,
  at INTEGER NOT NULL, answer TEXT, PRIMARY KEY (user, repeat)
) STRICT, WITHOUT ROWID;
CREATE TABLE invites (
  hash BLOB PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('join', 'recover', 'coach')),
  user TEXT REFERENCES users ON DELETE CASCADE,
  maker TEXT REFERENCES users ON DELETE SET NULL, -- shown to whoever opens it
  owner INTEGER NOT NULL DEFAULT 0, history INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL
, weight INTEGER NOT NULL DEFAULT 0, n INTEGER, starts INTEGER, stopped INTEGER NOT NULL DEFAULT 0) STRICT, WITHOUT ROWID;
INSERT INTO "invites" VALUES(X'926FF74A7EC2BC8C40649CBD94D79277492F2A58D8AFE60E8C1870C9E14CD1FC','join',NULL,'b2bba5da-3bb3-4186-9b9c-aa4749be5116',0,0,1798709343832,0,1,NULL,0);
CREATE TABLE known (
  hash BLOB PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, session TEXT NOT NULL UNIQUE,
  used INTEGER NOT NULL, back TEXT REFERENCES returns ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
CREATE TABLE later (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, what TEXT NOT NULL, arg TEXT NOT NULL,
  device TEXT NOT NULL, at INTEGER NOT NULL, due INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
INSERT INTO "meta" VALUES('epoch','H_GBI7iezZP7qB2l');
INSERT INTO "meta" VALUES('first_gym','added');
INSERT INTO "meta" VALUES('invites','1');
CREATE TABLE notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0, undone INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL, who TEXT NOT NULL, coach TEXT, template TEXT, template_name TEXT,
  rev_before INTEGER, rev_after INTEGER
) STRICT;
INSERT INTO "notices" VALUES(1,'b2bba5da-3bb3-4186-9b9c-aa4749be5116',1798104543827,0,0,'coach_joined','Petr',NULL,NULL,NULL,NULL,NULL);
INSERT INTO "notices" VALUES(2,'b2bba5da-3bb3-4186-9b9c-aa4749be5116',1798104543828,0,0,'coach_edit','Petr','79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','t','Legs by Petr',4,7);
INSERT INTO "notices" VALUES(3,'b2bba5da-3bb3-4186-9b9c-aa4749be5116',1798104543831,0,0,'ai_joined','Test AI',NULL,NULL,NULL,NULL,NULL);
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  name TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER
, back TEXT REFERENCES returns ON DELETE SET NULL, proof TEXT) STRICT, WITHOUT ROWID;
INSERT INTO "passkeys" VALUES('AQEBAQEBAQEBAQEBAQEBAQ','b2bba5da-3bb3-4186-9b9c-aa4749be5116','Phone','{"cred":{"cred_id":"AQEBAQEBAQEBAQEBAQEBAQ","cred":{"type_":"ES256","key":{"EC_EC2":{"curve":"SECP256R1","x":"b_A7lJJBzh2t1DUZ5pYOCoW0GmmgXDKBA6orzhWUyhY","y":"PE91OlW_AdxT9sCwx-7ni0DG_30lqW4igrmJzvccFEo"}}},"counter":0,"transports":null,"user_verified":true,"backup_eligible":false,"backup_state":false,"registration_policy":"required","extensions":{"cred_protect":"Ignored","hmac_create_secret":"NotRequested","appid":"NotRequested","cred_props":"Ignored"},"attestation":{"data":"None","metadata":"None"},"attestation_format":"none"}}',1798104543809,NULL,NULL,NULL);
INSERT INTO "passkeys" VALUES('AgICAgICAgICAgICAgICAg','79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','Phone','{"cred":{"cred_id":"AgICAgICAgICAgICAgICAg","cred":{"type_":"ES256","key":{"EC_EC2":{"curve":"SECP256R1","x":"VQ9HEAPz35fD31Bqx5f2ch-xoft7j2-D0iRJimXIjiQ","y":"E2CT1wEuUJpzcVy9CwCjzA_0tcAbP_oZarH7MnA2uOY"}}},"counter":0,"transports":null,"user_verified":true,"backup_eligible":false,"backup_state":false,"registration_policy":"required","extensions":{"cred_protect":"Ignored","hmac_create_secret":"NotRequested","appid":"NotRequested","cred_props":"Ignored"},"attestation":{"data":"None","metadata":"None"},"attestation_format":"none"}}',1798104543812,NULL,NULL,NULL);
CREATE TABLE passwords (
  id INTEGER PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, hash TEXT NOT NULL, created INTEGER NOT NULL,
  back TEXT REFERENCES returns ON DELETE SET NULL,
  proof TEXT                                -- as in passkeys
) STRICT;
CREATE TABLE proposals (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, who TEXT NOT NULL,
  connection TEXT, at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'open', decided INTEGER,
  kind TEXT NOT NULL, template TEXT, base INTEGER, name TEXT NOT NULL, gym TEXT NOT NULL, items TEXT NOT NULL, reason TEXT NOT NULL
, detail TEXT) STRICT, WITHOUT ROWID;
CREATE TABLE records (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL,
  rev INTEGER NOT NULL, base INTEGER NOT NULL, body TEXT, by TEXT NOT NULL, session TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (user, kind, id)
) STRICT, WITHOUT ROWID;
INSERT INTO "records" VALUES('79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','workout','w1',1,0,'{"bodyKg":81.5,"end":1700003600000,"gym":"example","id":"w1","items":[{"coach":"slow","ex":"dip","id":"i1","sets":[{"done":1700000000001,"kg":20,"n":8},{"done":1700000000002,"kg":20,"n":6,"rir":1}]}],"name":"Upper","secretField":"private","start":1700000000000}','me','7OXCM6ygw--m1x54',1798104543825);
INSERT INTO "records" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','note','dip',5,0,'{"text":"Handle 3, žluté"}','me','sdrnWRWicVMPD8jN',1798104543821);
INSERT INTO "records" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','settings','me',6,0,'{"bodyKg":81.5,"gymId":"example"}','me','sdrnWRWicVMPD8jN',1798104543823);
INSERT INTO "records" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','template','t',7,0,'{"id":"t","items":[{"ex":"dip","sets":3}],"name":"Legs by Petr"}','coach',NULL,1798104543828);
INSERT INTO "records" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','workout','w1',2,1,'{"bodyKg":81.5,"end":1700003600000,"gym":"example","id":"w1","items":[{"coach":"slow","ex":"back-squat","id":"i1","sets":[{"done":1700000000001,"kg":20,"n":8},{"done":1700000000002,"kg":20,"n":6,"rir":1}]}],"name":"Upper, corrected","secretField":"private","start":1700000000000}','me','sdrnWRWicVMPD8jN',1798104543815);
INSERT INTO "records" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','workout','w2',3,0,'{"bodyKg":81.5,"end":1700203600000,"gym":"example","id":"w2","items":[{"coach":"slow","ex":"dip","id":"i1","sets":[{"done":1700200000001,"kg":20,"n":8},{"done":1700200000002,"kg":20,"n":6,"rir":1}]}],"name":"Upper","secretField":"private","start":1700200000000}','me','sdrnWRWicVMPD8jN',1798104543817);
CREATE TABLE return_records (
  back TEXT NOT NULL REFERENCES returns ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL,
  hurt INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (back, kind, id)
) STRICT, WITHOUT ROWID;
CREATE TABLE returns (
  id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  how TEXT NOT NULL CHECK (how IN ('spare', 'link', 'password', 'mail', 'google')), device TEXT NOT NULL,
  at INTEGER NOT NULL, until INTEGER NOT NULL,
  -- settled: nobody objected, or a second older way in was shown. refused: "This wasn't me". Both are kept for 30 days
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'settled', 'refused')),
  seq INTEGER NOT NULL,                     -- where the person's records stood. A new sign-in pushes out nothing older
  spare BLOB                                -- the hash of the spare key that was used
) STRICT, WITHOUT ROWID;
CREATE TABLE rules_accepted (
  user TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE, version TEXT NOT NULL, day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE TABLE sessions (
  hash BLOB PRIMARY KEY, id TEXT NOT NULL UNIQUE, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
  device TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL,
  passkey_at INTEGER                        -- last time a passkey was used in it, null after pairing
, back TEXT REFERENCES returns ON DELETE SET NULL, way TEXT, proof TEXT) STRICT, WITHOUT ROWID;
INSERT INTO "sessions" VALUES(X'A1D2F3654C7A333D76088795C36AFC46F3405D69AA9354F2BBB5C95E0DD15C97','7OXCM6ygw--m1x54','79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','Phone',1798104543812,1798104543812,1798104543812,NULL,NULL,NULL);
INSERT INTO "sessions" VALUES(X'F2330CB3E46E84F4128A8638461D6EE90DDDE55CAD73717997D10BB7F8E587BA','sdrnWRWicVMPD8jN','b2bba5da-3bb3-4186-9b9c-aa4749be5116','Phone',1798104543809,1798104543809,1798104543809,NULL,NULL,NULL);
CREATE TABLE spare_keys (
  hash BLOB PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, created INTEGER NOT NULL,
  doubtful INTEGER NOT NULL DEFAULT 0,      -- came back with an older copy of the database, and may have been replaced since
  back TEXT REFERENCES returns ON DELETE SET NULL
, proof TEXT) STRICT, WITHOUT ROWID;
CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0            -- counts every change to this person's records
, paused INTEGER, last_day INTEGER, signed_out INTEGER) STRICT, WITHOUT ROWID;
INSERT INTO "users" VALUES('79c2ec0a-0f8c-49aa-81e9-fffcdd2d371d','Petr',0,1798104543812,1,NULL,NULL,NULL);
INSERT INTO "users" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','Eva',1,1798104543809,7,NULL,NULL,NULL);
CREATE TABLE versions (
  user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, kind TEXT NOT NULL, id TEXT NOT NULL,
  rev INTEGER NOT NULL, body TEXT, by TEXT NOT NULL, at INTEGER NOT NULL, replaced INTEGER NOT NULL,
  PRIMARY KEY (user, kind, id, rev)
) STRICT, WITHOUT ROWID;
INSERT INTO "versions" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','template','t',4,'{"id":"t","items":[{"ex":"back-squat","sets":3},{"ex":"dip","sets":3}],"name":"Legs"}','me',1798104543819,1798104543828);
INSERT INTO "versions" VALUES('b2bba5da-3bb3-4186-9b9c-aa4749be5116','workout','w1',1,'{"bodyKg":81.5,"end":1700003600000,"gym":"example","id":"w1","items":[{"coach":"slow","ex":"back-squat","id":"i1","sets":[{"done":1700000000001,"kg":20,"n":8},{"done":1700000000002,"kg":20,"n":6,"rir":1}]}],"name":"Upper","secretField":"private","start":1700000000000}','me',1798104543814,1798104543815);
CREATE INDEX passkeys_user ON passkeys (user);
CREATE INDEX sessions_user ON sessions (user);
CREATE UNIQUE INDEX records_rev ON records (user, rev);
CREATE INDEX versions_replaced ON versions (replaced);
CREATE INDEX gym_edits_gym ON gym_edits (gym, n);
CREATE INDEX gym_edits_user ON gym_edits (user);
CREATE INDEX coaches_coach ON coaches (coach);
CREATE INDEX notices_user ON notices (user, id);
CREATE INDEX ai_connections_user ON ai_connections (user);
CREATE INDEX ai_tokens_connection ON ai_tokens (connection);
CREATE INDEX proposals_user ON proposals (user, at);
CREATE INDEX hevy_sent_at ON hevy_sent (at);
CREATE INDEX gym_edits_waits ON gym_edits (gym, field, key) WHERE state = 'waits';
CREATE INDEX gym_undone_gym ON gym_undone (gym, against);
CREATE INDEX gym_undone_against ON gym_undone (against);
CREATE INDEX gym_undone_by ON gym_undone (by);
CREATE TRIGGER sessions_ended AFTER DELETE ON sessions BEGIN
  UPDATE users SET last_day = max(coalesce(last_day, 0), old.used - old.used % 86400000),
    signed_out = unixepoch() / 86400 * 86400000 WHERE id = old.user;
END;
CREATE UNIQUE INDEX invites_n ON invites (n);
CREATE INDEX spare_keys_user ON spare_keys (user);
CREATE INDEX sessions_back ON sessions (back) WHERE back IS NOT NULL;
CREATE INDEX passkeys_back ON passkeys (back) WHERE back IS NOT NULL;
CREATE INDEX spare_keys_back ON spare_keys (back) WHERE back IS NOT NULL;
CREATE INDEX returns_user ON returns (user);
CREATE INDEX passwords_user ON passwords (user);
CREATE INDEX passwords_back ON passwords (back) WHERE back IS NOT NULL;
CREATE INDEX known_user ON known (user);
CREATE INDEX known_back ON known (back) WHERE back IS NOT NULL;
CREATE INDEX later_user ON later (user);
CREATE UNIQUE INDEX feedback_outside ON feedback (id) WHERE user IS NULL;
CREATE INDEX gym_reports_gym ON gym_reports (gym, edit);
CREATE INDEX gym_hidden_against ON gym_hidden (against);
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('notices',3);
INSERT INTO "sqlite_sequence" VALUES('feedback',7);
COMMIT;
PRAGMA user_version = 14;
