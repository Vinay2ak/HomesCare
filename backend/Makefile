# First run: copy .env.example to .env
COMPOSE := docker compose

.PHONY: up down logs migrate-all test-all seed openapi \
        test-core-api test-escrow-service test-ai-media-service test-shared

up:
	$(COMPOSE) up --build -d --wait

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f --tail=100

migrate-all:
	$(COMPOSE) run --rm --build core-api alembic upgrade head
	$(COMPOSE) run --rm --build escrow-service alembic upgrade head
	$(COMPOSE) run --rm --build ai-media-service alembic upgrade head

test-all: test-shared test-core-api test-escrow-service test-ai-media-service

test-core-api test-escrow-service test-ai-media-service: test-%:
	$(COMPOSE) run --rm --build $*-test
	$(COMPOSE) rm -sf postgres-test

test-shared:
	docker build --target test -t homecare-core-api-test -f services/core-api/Dockerfile .
	docker run --rm -w /srv/shared homecare-core-api-test

# Bengaluru demo data. Run migrate-all first; safe to run again.
seed:
	$(COMPOSE) run --rm --build demo-seed

# Saves each service's API schema to docs/openapi/. Needs bash.
openapi:
	bash scripts/export_openapi.sh
