-- Runs once, when the Postgres volume is first initialised.
-- One database, three schemas, one login role per service. Each role owns its
-- schema and has no privileges on the others.
\set ON_ERROR_STOP on

\getenv core_password CORE_DB_PASSWORD
\getenv escrow_password ESCROW_DB_PASSWORD
\getenv ai_password AI_DB_PASSWORD

CREATE ROLE core_svc   LOGIN PASSWORD :'core_password';
CREATE ROLE escrow_svc LOGIN PASSWORD :'escrow_password';
CREATE ROLE ai_svc     LOGIN PASSWORD :'ai_password';

CREATE SCHEMA core   AUTHORIZATION core_svc;
CREATE SCHEMA escrow AUTHORIZATION escrow_svc;
CREATE SCHEMA ai     AUTHORIZATION ai_svc;

ALTER ROLE core_svc   SET search_path = core;
ALTER ROLE escrow_svc SET search_path = escrow;
ALTER ROLE ai_svc     SET search_path = ai;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO core_svc, escrow_svc, ai_svc;
