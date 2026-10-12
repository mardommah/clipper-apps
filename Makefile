.DEFAULT_GOAL := help
# install-deps puts yt-dlp/deno/bun in ~/.local/bin; make sure every target sees them.
export PATH := $(HOME)/.local/bin:$(PATH)

.PHONY: help install install-deps install-autoframe check-deps check-env dev build start compile check test vapid-keys service-install pm2-config deploy-pm2 tunnel clean

help: ## Show available targets
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies
	bun install

install-deps: ## Install/update ffmpeg (apt), yt-dlp, deno, bun into ~/.local/bin (checksum-verified)
	scripts/install-deps.sh

install-autoframe: ## install-deps + OpenCV venv for shorts "Follow faces" (adds FACE_PYTHON to .env)
	scripts/install-deps.sh --autoframe

check-deps: ## Verify yt-dlp, deno, ffmpeg (with libass) are installed
	@command -v yt-dlp >/dev/null || { echo "yt-dlp not found: make install-deps"; exit 1; }
	@command -v deno >/dev/null || { echo "deno not found (yt-dlp needs it for YouTube's JS challenges): make install-deps"; exit 1; }
	@command -v ffmpeg >/dev/null || { echo "ffmpeg not found: make install-deps"; exit 1; }
	@ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' ass ' || { echo "ffmpeg built without libass (needed for subtitles)"; exit 1; }
	@echo "yt-dlp $$(yt-dlp --version), $$(ffmpeg -version | head -1)"
	@$${FACE_PYTHON:-python3} -I -c "import cv2" 2>/dev/null && echo "auto-framing on (OpenCV $$($${FACE_PYTHON:-python3} -I -c 'import cv2; print(cv2.__version__)'))" || echo "auto-framing off: no OpenCV for $${FACE_PYTHON:-python3} (optional, see .env.example)"

ENV_FILE ?= .env
# own      = this repo's clipper-tunnel.service, token in .env.tunnel.
# existing = a cloudflared already running on this machine routes the hostname to 127.0.0.1:3000.
# Set per command (make service-install TUNNEL=existing) or once: export TUNNEL=existing in ~/.bashrc.
TUNNEL ?= own
TUNNEL_ENV := $(if $(filter own,$(TUNNEL)),.env.tunnel)

check-env: ## Verify production .env (Google sign-in keys, https PUBLIC_URL, no AUTH=off). Never prints values
	@test -f $(ENV_FILE) || { echo "$(ENV_FILE) missing: cp .env.example .env and fill it in"; exit 1; }
	@missing=""; for k in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET PUBLIC_URL ALLOWED_EMAILS; do \
		grep -Eq "^$$k=[^\"'[:space:]]" $(ENV_FILE) || missing="$$missing $$k"; done; \
		test -z "$$missing" || { echo "Empty or missing in $(ENV_FILE):$$missing (server refuses to start without sign-in config)"; exit 1; }
	@grep -Eq '^PUBLIC_URL=https://' $(ENV_FILE) || { echo "PUBLIC_URL must start with https:// in production (tunnel hostname)"; exit 1; }
	@! grep -Eq '^AUTH=off' $(ENV_FILE) || { echo "AUTH=off in $(ENV_FILE): sign-in disabled, refusing to deploy"; exit 1; }
	@! grep -Eq '^TUNNEL_TOKEN=' $(ENV_FILE) || { echo "TUNNEL_TOKEN is in $(ENV_FILE): move it to .env.tunnel (the app and its child processes must not see it)"; exit 1; }
	@case "$(TUNNEL)" in own|existing) ;; *) echo "TUNNEL must be own or existing, got '$(TUNNEL)'"; exit 1;; esac
	@test "$(TUNNEL)" = existing || grep -Eq "^TUNNEL_TOKEN=[^\"'[:space:]]" .env.tunnel 2>/dev/null || { echo ".env.tunnel missing or TUNNEL_TOKEN empty (use TUNNEL=existing if this machine already runs cloudflared)"; exit 1; }
	@echo "$(ENV_FILE) ok, tunnel: $(TUNNEL)"

dev: check-deps ## Run API (watch) + Vite dev server
	bun run dev

build: ## Build Svelte frontend into dist/web
	bun run build

start: build ## Build frontend and run production server
	bun run start

compile: ## Build frontend + single-file server binary (dist/clipper)
	bun run compile

check: ## Type-check server + Svelte
	bun run check

test: ## Run unit tests
	bun test

vapid-keys: ## Generate Web Push keys into .env (never printed)
	bun scripts/vapid-keys.ts

service-install: check-deps check-env install compile ## Install + start clipper (+ clipper-tunnel unless TUNNEL=existing) systemd services (edit deploy/*.service first)
	chmod 600 .env $(TUNNEL_ENV)
	mkdir -p data && chmod 700 data
	sudo cp deploy/clipper.service $(if $(TUNNEL_ENV),deploy/clipper-tunnel.service) /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable --now clipper $(if $(TUNNEL_ENV),clipper-tunnel)

pm2-config: ## Generate PM2 config for the compiled server
	@mkdir -p dist
	@printf '%s\n' \
		'const path = require("node:path");' \
		'const root = path.resolve(__dirname, "..");' \
		'module.exports = { apps: [{ name: "clipper", cwd: root, script: path.join(root, "dist/clipper"), interpreter: "none", exec_mode: "fork", instances: 1 }] };' \
		> dist/ecosystem.config.cjs

deploy-pm2: ## Pull, install, verify (deps, .env, types, tests), compile, start PM2 daemon, enable boot
	@command -v bun >/dev/null || { echo "bun not found"; exit 1; }
	@command -v pm2 >/dev/null || { echo "pm2 not found"; exit 1; }
	@git diff --quiet && git diff --cached --quiet && test -z "$$(git ls-files --others --exclude-standard)" || { echo "Working tree not clean; commit or stash changes before deploy"; exit 1; }
	git pull --ff-only
	bun install --frozen-lockfile
	$(MAKE) check-deps check-env check test
	chmod 600 .env $(TUNNEL_ENV)
	$(MAKE) compile
	$(MAKE) pm2-config
	@if command -v systemctl >/dev/null && { systemctl is-enabled --quiet clipper.service 2>/dev/null || systemctl is-active --quiet clipper.service 2>/dev/null; }; then sudo systemctl disable --now clipper.service; fi
	@if command -v systemctl >/dev/null && ! systemctl is-enabled --quiet "pm2-$$(id -un).service" 2>/dev/null; then sudo env "PATH=$$PATH" "$$(command -v pm2)" startup systemd -u "$$(id -un)" --hp "$$HOME"; fi
	pm2 startOrReload dist/ecosystem.config.cjs --update-env
	pm2 save

tunnel: ## Run Cloudflare Tunnel in foreground (TUNNEL_TOKEN from .env.tunnel)
	@test -f .env.tunnel || { echo ".env.tunnel missing: echo 'TUNNEL_TOKEN=...' > .env.tunnel && chmod 600 .env.tunnel"; exit 1; }
	@set -a; . ./.env.tunnel; set +a; test -n "$$TUNNEL_TOKEN" || { echo "TUNNEL_TOKEN empty in .env.tunnel"; exit 1; }; \
		cloudflared tunnel --no-autoupdate run

# Keeps data/clipper.db: sessions (everyone stays signed in), queued jobs and the 30-day AI cache (tokens already paid).
clean: ## Remove build output and cached clips/subtitles (keeps the database)
	rm -rf dist data/clips data/subs data/work
