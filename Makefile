.DEFAULT_GOAL := help

.PHONY: help install check-deps dev build start compile check test vapid-keys service-install pm2-config deploy-pm2 tunnel clean

help: ## Show available targets
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies
	bun install

check-deps: ## Verify yt-dlp + ffmpeg (with libass) are installed
	@command -v yt-dlp >/dev/null || { echo "yt-dlp not found"; exit 1; }
	@command -v ffmpeg >/dev/null || { echo "ffmpeg not found"; exit 1; }
	@ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' ass ' || { echo "ffmpeg built without libass (needed for subtitles)"; exit 1; }
	@echo "yt-dlp $$(yt-dlp --version), $$(ffmpeg -version | head -1)"
	@$${FACE_PYTHON:-python3} -I -c "import cv2" 2>/dev/null && echo "auto-framing on (OpenCV $$($${FACE_PYTHON:-python3} -I -c 'import cv2; print(cv2.__version__)'))" || echo "auto-framing off: no OpenCV for $${FACE_PYTHON:-python3} (optional, see .env.example)"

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

service-install: compile ## Install + start clipper & tunnel systemd services (edit deploy/*.service first)
	chmod 600 .env
	sudo cp deploy/clipper.service deploy/clipper-tunnel.service /etc/systemd/system/
	sudo systemctl daemon-reload
	sudo systemctl enable --now clipper clipper-tunnel

pm2-config: ## Generate PM2 config for the compiled server
	@mkdir -p dist
	@printf '%s\n' \
		'const path = require("node:path");' \
		'const root = path.resolve(__dirname, "..");' \
		'module.exports = { apps: [{ name: "clipper", cwd: root, script: path.join(root, "dist/clipper"), interpreter: "none", exec_mode: "fork", instances: 1 }] };' \
		> dist/ecosystem.config.cjs

deploy-pm2: ## Pull, install, compile, generate PM2 config, start daemon, enable boot
	@command -v bun >/dev/null || { echo "bun not found"; exit 1; }
	@command -v pm2 >/dev/null || { echo "pm2 not found"; exit 1; }
	@git diff --quiet && git diff --cached --quiet && test -z "$$(git ls-files --others --exclude-standard)" || { echo "Working tree not clean; commit or stash changes before deploy"; exit 1; }
	git pull --ff-only
	bun install --frozen-lockfile
	$(MAKE) compile
	$(MAKE) pm2-config
	@if command -v systemctl >/dev/null && { systemctl is-enabled --quiet clipper.service 2>/dev/null || systemctl is-active --quiet clipper.service 2>/dev/null; }; then sudo systemctl disable --now clipper.service; fi
	@if command -v systemctl >/dev/null && ! systemctl is-enabled --quiet "pm2-$$(id -un).service" 2>/dev/null; then sudo env "PATH=$$PATH" "$$(command -v pm2)" startup systemd -u "$$(id -un)" --hp "$$HOME"; fi
	pm2 startOrReload dist/ecosystem.config.cjs --update-env
	pm2 save

tunnel: ## Run Cloudflare Tunnel in foreground (TUNNEL_TOKEN from .env)
	@test -f .env || { echo ".env missing: cp .env.example .env and set TUNNEL_TOKEN"; exit 1; }
	@set -a; . ./.env; set +a; test -n "$$TUNNEL_TOKEN" || { echo "TUNNEL_TOKEN empty in .env"; exit 1; }; \
		cloudflared tunnel --no-autoupdate run

clean: ## Remove build output and cached clips/subtitles
	rm -rf dist data
