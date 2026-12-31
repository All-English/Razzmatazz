<p align="center">
  <img width="450" height="120" align="center" src=".github/logo.svg">
  <br>
  <div align="center">
    <img alt="Visitor Badge" src="https://api.visitorbadge.io/api/visitors?path=All-English.Razzmatazz&countColor=%23FF9900">
    <img src="https://img.shields.io/github/license/All-English/Razzmatazz?style=for-the-badge&color=FF9900" alt="License">
  </div>
</p>

## What is this project?

**Razzmatazz** is a straightforward, open-source scrambled sentence builder game. It lets teachers and hosts run interactive, real-time multiplayer quizzes where players piece sentences back together chunk by chunk.

### The Backstory: Why Razzmatazz?
I teach English to students in Korea, and one of the biggest hurdles my students face is **sentence structure**. They know the vocabulary, but putting the words together in the correct order is a constant challenge. 

I was inspired by a feature in a popular language-learning app (you know, the one with the green owl!) where you see a translation and have to build the sentence in the target language. I wanted a way for my students to practice exactly that—but in a fun, interactive, multiplayer classroom environment. 

After searching for a good starting point, I found **Razzia** (a fantastic open-source quiz game) and decided to adapt and redesign it to fit this sentence-building pedagogy. Thus, Razzmatazz was born!

> [!NOTE]
> 🛠️ **Built with AI (Vibe Coded)**
> Just a heads up: This project was built with the help of AI pair-programming (aka vibe coding). It works wonderfully in the classroom and has a polished UI, but since I am an English teacher and not a professional developer, you might spot some "creative" code structures under the hood!

<p align="center">
  <img width="30%" src=".github/previews/1.png" alt="Login">
  <img width="30%" src=".github/previews/2.png" alt="Manager Dashboard">
  <br>
  <img width="30%" src=".github/previews/3.png" alt="Question Screen">
  <img width="30%" src=".github/previews/4.png" alt="Game Lobby">
</p>

## Razzmatazz vs. Razzia

Razzmatazz is built on top of the open-source **Razzia** quiz platform (originally developed by [Ralex91](https://github.com/Ralex91/Razzia)). While it shares Razzia's robust real-time communication foundation, Razzmatazz has been heavily adapted and redesigned for language education.

Here are the key improvements and additions in Razzmatazz:

### Core Gameplay & Formats
* **Scrambled Sentence Builder**: Instead of traditional multiple-choice questions, Razzmatazz is custom-built for language reconstruction. Players click or tap scrambled word chunks in sequence to build sentences.
* **Practice Mode**: A relaxed, self-paced study mode with an optional soft session timer so students can build sentences at their own pace and check answers as they go.
* **Versus Mode**: A competitive multiplayer game mode. Students race against each other in real-time to build sentences, tracking points and streaks.
* **Classroom Mini-Games**: Interactive, equal-footing arcade breaks between quiz rounds in Versus mode (plus support for live Practice mode projector widgets), complete with end-of-session awards.

### Redesigned Manager Experience
* **New Manager Dashboard**: A brand new, full-screen dashboard for quiz management.
* **Library Folders & Organization**: Easily sort quizzes by name, group them into folders, and toggle favorites.
* **Game Lobby**: A brand new, full-screen lobby for game management.
* **AI-Assisted Story Import**: Paste any paragraph or story, and use AI integration to automatically translate all sentences to generate translation prompts instantly.

### Player-Facing Polish
* **Customizable Characters & Accessories**: Players pick from 28 built-in cartoon characters and 14 accessories in the waiting room—shown in the lobby, on the podium, and animated inside Canvas mini-games.
* **Slideshow Waiting Room**: Instead of a simple spinning loading circle, players waiting in the lobby see a smooth slideshow showing the quiz's sentences one by one so they can start previewing the material.
* **7 Interface Languages**: Full UI localization in English, Korean, Japanese, Spanish, French, German, and Italian.
* **State Restoration**: Robust reconnection handling that preserves active game modes (e.g., Versus mode and Early End buttons) if the manager or player gets disconnected and rejoins mid-game.

## Classroom Mini-Games

Razzmatazz now includes a built-in mini-game plugin system so classes can break up quiz sessions with fast, real-time arcade rounds. Every student plays on **equal footing** (quiz scores, streaks, and response speed never grant gameplay boosts or advantages), the **projector** renders the shared arena with optional music and sound effects while student phones stay silent as responsive touch controllers, and round winners are celebrated in the end-of-session **Award Ceremony**.

Mini-games can run between quiz questions in **Versus Mode** (including **Party Mix** random rotation) or as live projector widgets alongside **Practice Mode**.

### Available Mini-Games

| Mini-Game | Mode & Type | Summary | Awards |
| :--- | :--- | :--- | :--- |
| **Floor Is Lava** | Versus (Intermission) | 3 escalating rounds across 12 crumbling volcanic arenas. Dodge shrinking molten floor tiles and collect Ruby and Gold magma gems to survive. | *Lava Survivor*, *Close Call*, *Marathon Runner*, *Gem Hunter* |

### Build Your Own Mini-Games

You don't need a separate server, a new WebSocket library, or extra npm packages to add a classroom mini-game. Every mini-game lives in a self-contained plugin folder under `packages/minigames/src/games/<your-game-id>/` and rides Razzmatazz's existing Socket.IO bridge and single Docker build:

1. **Create a plugin folder** starting from [`packages/minigames/src/games/_template/`](packages/minigames/src/games/_template/):
   * `manifest.ts` — Metadata (`id`, `name`, `description`, `kind`, mode flags, `devOnly`).
   * `server.ts` — Pure Node/TypeScript game loop and authoritative state (no React or browser imports).
   * `client.tsx` — React views for the projector (`HostView`), student phones (`PlayerView`), and optional `PracticeHostView`.
2. **Register it in two lines** in [`packages/minigames/src/server-registry.ts`](packages/minigames/src/server-registry.ts) (wrapped with `eraseServerPlugin(...)`) and [`packages/minigames/src/client-registry.ts`](packages/minigames/src/client-registry.ts).
3. **Test in the built-in Sandbox**: Keep `devOnly: true` while developing, then open `/manager/sandbox` to test solo, spawn bots, simulate Practice answers, preview awards, and join from real phones before flipping `devOnly: false` to publish the game to live classroom lobbies.

**Build by hand or with an AI coding assistant:** You can write a mini-game manually or describe your game idea to an AI coding assistant and have it build one for you. Point your assistant to:
* [`MINIGAME_SDK.md`](MINIGAME_SDK.md) — Complete SDK reference, starter templates, guardrails, and a ready-to-copy prompt template.
* [`.agents/skills/razzmatazz-minigames/SKILL.md`](.agents/skills/razzmatazz-minigames/SKILL.md) — Concise repository skill checklist covering classroom design rules, avatar rendering, projector-only audio, and verification steps.
* [`packages/minigames/src/games/_template/`](packages/minigames/src/games/_template/) — Working reference plugin to copy from.

## Getting Started

Choose your preferred deployment method below:

### Option A: Using Docker (Recommended)

**Prerequisites:** Docker and Docker Compose

Using Docker Compose is the easiest way to run Razzmatazz.

1. Download the [compose.yml](https://raw.githubusercontent.com/All-English/Razzmatazz/main/compose.yml) file to a new folder.
2. In the same folder, create a `.env` file and set your custom manager password (required to access the manager dashboard):
   ```env
   MANAGER_PASSWORD=your_secure_password
   ```
3. Run the container:
   ```bash
   docker compose up -d
   ```

Or using Docker directly:

```bash
docker run -d \
  --name razzmatazz \
  --restart unless-stopped \
  --init \
  -p 3050:3000 \
  -e MANAGER_PASSWORD=your_secure_password \
  -v razzmatazz-config:/app/config \
  ghcr.io/all-english/razzmatazz:latest
```

> **Configuration Volume:** The Docker setups automatically mount a configuration volume to persist your game settings and quizzes. The volume will be initialized automatically on first run with an example quiz to get you started.

The application will be available at http://localhost:3050.

### Option B: Without Docker (Node.js)

**Prerequisites:** Node.js v22+ and PNPM v10.16+

1. First, clone the repository and navigate into the project directory:
```bash
git clone https://github.com/All-English/Razzmatazz.git
cd ./Razzmatazz
```

2. Install dependencies:
```bash
pnpm install
```

3. Build and start the application:
```bash
# Development mode
pnpm run dev

# Production mode
pnpm run build
pnpm start
```

The application will be available at http://localhost:3000.

### Option C: Static Frontend + Convex + Hosted Socket Server (Optional)

Razzmatazz supports a dual-mode architecture when you want a globally hosted static frontend and cloud-synced library instead of a single local container:

* **Default (Local / Docker Mode):** When `VITE_CONVEX_URL` and `CONVEX_URL` are unset, Razzmatazz runs in self-hosted Local/Docker mode exactly as described in Options A and B.
* **Cloud / Dual Mode:** When those variables are set, quizzes, folders, trash, reports, and settings live in your own **Convex** deployment (`convex-backend/`), the frontend (`packages/web`) deploys to **Netlify, Cloudflare Pages, Vercel, or any static host**, and `packages/socket` runs as a lightweight stateless container ([`Dockerfile.socket`](Dockerfile.socket)) for live multiplayer rooms and 20 fps mini-games.

> **Privacy Note:** Raw AI API keys entered for Story Import stay strictly in your browser's `localStorage` and are never synced to Convex. Never put secrets in `VITE_*` variables, because Vite inlines them into the public client bundle.

#### 1. Configure Environment Variables

See [`.env.example`](.env.example) for a complete template. Set these variables in each service:

**Static Frontend (`packages/web`):**

| Variable | Required | Description |
| :--- | :---: | :--- |
| `VITE_CONVEX_URL` | Yes | Your Convex deployment URL (e.g. `https://<your-deployment>.convex.cloud`). Enables Convex mode in the web app. |
| `VITE_SOCKET_URL` | Yes | Public URL of your deployed socket server (e.g. `https://razzmatazz-socket.example.com`). |
| `VITE_APP_DOMAIN` | No | Public origin for PWA deep-linking (e.g. `https://razzmatazz.example.com`). |
| `VITE_SYNC_COOKIE_NAME` | No | Cookie name used for shared sync state across subdomains (defaults to `razzmatazz_sync`). |
| `VITE_SYNC_COOKIE_DOMAIN` | No | Parent cookie domain (e.g. `.example.com`). Requires a custom domain (default subdomains like `*.netlify.app`, `*.pages.dev`, and `*.vercel.app` are on the Public Suffix List). |

**Socket Server (Container Host / `packages/socket`):**

| Variable | Required | Description |
| :--- | :---: | :--- |
| `CONVEX_URL` | Yes | Your Convex deployment URL (e.g. `https://<your-deployment>.convex.cloud`). Enables Convex mode server-side. |
| `PORT` | No | Listening port (default `8080` in `Dockerfile.socket`, `3001` when run directly; injected automatically by most platforms). |
| `ALLOWED_ORIGINS` | Yes | Comma-separated allowed browser origins or wildcard patterns (e.g. `https://your-site.example.com,https://*.example.com,https://my-app-*.netlify.app`). |

#### 2. Deploy the Convex Backend

Follow [`convex-backend/README.md`](convex-backend/README.md) — it covers both creating a **standalone** Convex project and dropping the snippets into an **existing** Sync-Code Convex backend. Copy the resulting `https://<your-deployment>.convex.cloud` URL into both your static frontend (`VITE_CONVEX_URL`) and the socket server (`CONVEX_URL`).

#### 3. Deploy the Static Frontend

Connect this repository to **Netlify, Cloudflare Pages, Vercel, or any static host** using these settings:

* **Build command:** `pnpm --filter @razzia/web build`
* **Publish / output directory:** `packages/web/dist`
* **Node version:** `22`
* **SPA fallback:** Rewrite `/*` → `/index.html` with status `200`
* **Build environment variables:** Add the `VITE_*` variables from Step 1 (and trigger a rebuild after changing them)

A root [`netlify.toml`](netlify.toml) is included for automatic Netlify configuration (including SPA fallback and cache headers for `/assets/*`, `/index.html`, and `/sw.js`); Cloudflare Pages, Vercel, and other static hosts use the same build, publish, and SPA settings above.

#### 4. Deploy the Socket Server (`Dockerfile.socket`)

**Works on any container or Node host:**
* Platform-agnostic container ([`Dockerfile.socket`](Dockerfile.socket)) listening on `0.0.0.0:$PORT` (default `8080`) with `GET /health` → `200 OK`.
* Requires `CONVEX_URL` and `ALLOWED_ORIGINS` environment variables.
* **Important:** Keep scaled to **1 instance** so all players entering a Game PIN connect to the same in-memory game room.
* **Keep frontend & socket in sync:** Unlike the all-in-one Docker image in Option A, split deployments run the frontend and socket server separately. Whenever you add or update a mini-game or change `packages/socket`, `packages/minigames`, or `packages/common`, redeploy the socket server alongside the static frontend.

##### Google Cloud Run

Because the repo root also has `./Dockerfile` (the full all-in-one image), `gcloud run deploy --source .` would build the wrong container (and neither `gcloud run deploy` nor `gcloud builds submit` accepts a `--dockerfile` flag). Build `Dockerfile.socket` first, push to Artifact Registry, then deploy by `--image`:

```bash
PROJECT_ID="<your-gcp-project-id>"
REGION="asia-northeast3" # Seoul — or any preferred Cloud Run region
IMAGE="${REGION}-docker.pkg.dev/${PROJECT_ID}/razzmatazz/razzmatazz-socket:latest"

docker build -f Dockerfile.socket -t "$IMAGE" .
docker push "$IMAGE"

gcloud run deploy razzmatazz-socket \
  --image="$IMAGE" \
  --region="$REGION" \
  --max-instances=1 \
  --timeout=3600 \
  --allow-unauthenticated \
  --set-env-vars="CONVEX_URL=https://<your-deployment>.convex.cloud,ALLOWED_ORIGINS=https://your-site.example.com"
```

* `--max-instances=1` keeps all lobbies and 20 fps mini-game loops on one instance; `--timeout=3600` extends WebSockets up to 60 minutes.
* If your GCP organization enforces **Domain Restricted Sharing** (blocking `allUsers` on `roles/run.invoker`), replace `--allow-unauthenticated` with `--no-invoker-iam-check`.

<details>
<summary><b>Build via Cloud Build (<code>cloudbuild.yaml</code>) instead of local Docker</b></summary>

Create a temporary `cloudbuild.yaml`:

```yaml
steps:
  - name: "gcr.io/cloud-builders/docker"
    env: ["DOCKER_BUILDKIT=1"]
    args: ["build", "-f", "Dockerfile.socket", "-t", "${_IMAGE}", "."]
images:
  - "${_IMAGE}"
```

Submit the build and deploy the image:

```bash
gcloud builds submit --config=cloudbuild.yaml --substitutions="_IMAGE=${IMAGE}" .

gcloud run deploy razzmatazz-socket \
  --image="$IMAGE" \
  --region="$REGION" \
  --max-instances=1 \
  --timeout=3600 \
  --allow-unauthenticated \
  --set-env-vars="CONVEX_URL=https://<your-deployment>.convex.cloud,ALLOWED_ORIGINS=https://your-site.example.com"
```

</details>

<details>
<summary><b>Auto-deploy to Cloud Run on push via GitHub Actions</b></summary>

[`.github/workflows/deploy-socket-cloudrun.yml`](.github/workflows/deploy-socket-cloudrun.yml) automatically builds `Dockerfile.socket` and redeploys Cloud Run on pushes to `main` touching socket, mini-game, common, or workspace lockfile paths (frontend-only commits are skipped).

The job is **safely skipped on forks** unless you opt in:

1. Create a GCP Workload Identity Federation pool/provider locked to your fork and a deployer service account with these resource-scoped roles:
   * `roles/iam.workloadIdentityUser` on the deployer service account for your GitHub repo
   * `roles/artifactregistry.writer` on your Artifact Registry repository
   * `roles/run.developer` on your Cloud Run service
   * `roles/iam.serviceAccountUser` on your Cloud Run runtime service account
2. Add these repository variables under **Settings → Secrets and variables → Actions → Variables**:

| Variable | Required | Default / Example |
| :--- | :---: | :--- |
| `GCP_PROJECT_ID` | Yes | Your GCP project ID |
| `GCP_WIF_PROVIDER` | Yes | `projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>` |
| `GCP_DEPLOYER_SA` | Yes | `github-socket-deployer@<project>.iam.gserviceaccount.com` |
| `GCP_REGION` | No | `asia-northeast3` |
| `GAR_REPOSITORY` | No | `razzmatazz` |
| `CLOUD_RUN_SERVICE` | No | `razzmatazz-socket` |

</details>

##### Other Hosts

* **Fly.io:**
  ```bash
  fly launch --dockerfile Dockerfile.socket --no-deploy
  fly secrets set CONVEX_URL="https://<your-deployment>.convex.cloud" ALLOWED_ORIGINS="https://your-site.example.com"
  fly deploy --ha=false # single machine
  ```
* **Railway / Render:** Connect your repo, set the Dockerfile path to `Dockerfile.socket` (or build/start `@razzia/socket`), set `CONVEX_URL` and `ALLOWED_ORIGINS`, keep **1 instance**, and copy the public URL into your frontend's `VITE_SOCKET_URL`.
* **Your own Docker server / homelab:**
  ```bash
  docker build -f Dockerfile.socket -t razzmatazz-socket .
  docker run -d --name razzmatazz-socket --restart unless-stopped \
    -p 3001:8080 \
    -e CONVEX_URL="https://<your-deployment>.convex.cloud" \
    -e ALLOWED_ORIGINS="https://your-site.example.com" \
    razzmatazz-socket
  ```
  Expose port `3001` over HTTPS/WSS using Nginx, Caddy, or a Cloudflare Tunnel, then set `VITE_SOCKET_URL` on your static host.

## How to Play

Once you have Razzmatazz running (either via Docker or Node.js):

1. Access the manager interface at `http://<your-ip>:3050/manager` (or `:3000/manager` if not using Docker).
2. Enter the manager password (by default, it is `"PASSWORD"`, see configuration instructions below).
3. Open a quiz from your library and click the **Host** button.
4. Share the game URL and PIN code displayed in the lobby with participants.
5. Wait for players to join and pick a character on their devices, then click **Start Game** to begin!

## ⚙️ Configuration

### 1. Setting the Manager Password

For security, the manager interface requires a password. The application determines the password using this priority:
1. **Environment Variable (`MANAGER_PASSWORD`)** (Overrides file config)
2. **Configuration File (`config/game.json`)** -> `"managerPassword"`
3. **Default Value (`"PASSWORD"`)** (Access is blocked if left as default)

Here is how to set the password based on your installation type:

#### With Docker (Recommended)
You can set the password directly via environment variables.

* **Using Docker Compose**:
  You can set this in one of two ways:
  * **Option 1 (Recommended)**: Create a `.env` file in the same directory as your `compose.yml` and define your password:
    ```env
    MANAGER_PASSWORD=your_secure_password
    ```
    Docker Compose will automatically detect and inject it.
  * **Option 2**: Directly edit the `compose.yml` file and hardcode your password in the `environment` section:
    ```yaml
    environment:
      - MANAGER_PASSWORD=your_secure_password
    ```

* **Using Docker CLI**:
  Pass the password as an environment variable using the `-e` flag:
  ```bash
  docker run -d \
    --name razzmatazz \
    --restart unless-stopped \
    --init \
    -p 3050:3000 \
    -e MANAGER_PASSWORD=your_secure_password \
    -v razzmatazz-config:/app/config \
    ghcr.io/all-english/razzmatazz:latest
  ```

#### Without Docker (Bare Metal)
If you run the app directly on your host system:

* **Using the Configuration File (Recommended for Production)**:
  Edit the configuration file at `config/game.json` on your local filesystem:
  ```json
  {
    "managerPassword": "your_secure_password"
  }
  ```

* **Using a `.env` File (Recommended for Development)**:
  Create a `.env` file in the root of the repository and specify the password:
  ```env
  MANAGER_PASSWORD=your_secure_password
  ```

### 2. Managing Quizzes (`config/quizz/*.json`)

Quizzes can be created and managed in two ways:

* **Via the Quiz Editor (Recommended)**: Use the built-in, intuitive UI editor available right in the manager dashboard.
* **Via JSON files**: Manually create or edit JSON files directly in the `config/quizz/` directory.

<details>
<summary><b>Click here to view the raw JSON Quiz format structure</b></summary>

Example quiz configuration (`config/quizz/example.json`):

```json
{
  "subject": "Example Quiz",
  "questions": [
    {
      "prompt": "그것은 큰 가스 덩어리야.",
      "scrambledChunks": ["of gas.", "It", "a big ball", "is"],
      "correctChunks": ["It", "is", "a big ball", "of gas."],
      "correctSentence": "It is a big ball of gas.",
      "cooldown": 5,
      "time": 30
    },
    {
      "prompt": "나는 학교에 갑니다.",
      "scrambledChunks": ["go", "I", "school.", "to"],
      "correctChunks": ["I", "go", "to", "school."],
      "correctSentence": "I go to school.",
      "cooldown": 5,
      "time": 30
    },
    {
      "prompt": "그녀는 빨간 사과를 좋아해요.",
      "scrambledChunks": ["red apples.", "She", "likes"],
      "correctChunks": ["She", "likes", "red apples."],
      "correctSentence": "She likes red apples.",
      "media": {
        "type": "image",
        "url": "https://placehold.co/600x400.png"
      },
      "cooldown": 5,
      "time": 30
    }
  ]
}
```

**Quiz Options:**
- `subject`: Title/topic of the quiz
- `questions`: Array of question objects containing:
  - `prompt`: The prompt, clue, or translation shown to the players
  - `scrambledChunks`: Array of scrambled word/phrase chunks presented to players to build the sentence
  - `correctChunks`: Array of the chunks in the correct sequence
  - `correctSentence`: The full correct sentence reconstructed by the chunks
  - `media`: Optional media object displayed with the question (`type`: `"image"`, `"video"`, or `"audio"`, and `url`)
  - `cooldown`: Time in seconds before players can start building the sentence (3-15)
  - `time`: Time in seconds allowed to build the sentence (5-120, or 9999 for Study Mode/no time limit)
</details>

### 3. PWA Deep-Linking (Advanced Configuration)

If you install Razzmatazz as a Progressive Web App (PWA) on your tablets or devices, you can configure it to automatically open direct links — such as when scanning a game lobby QR code with the device's native camera app — directly inside the installed PWA window, rather than a standard browser tab.

**To enable this:**
1. Set the `APP_DOMAIN` environment variable to your actual hosting domain (e.g., `APP_DOMAIN=https://razzmatazz.myhomelab.net` or `APP_DOMAIN=http://192.168.1.100`).
   * **With Docker**: Set this inside `compose.yml` under `environment:`, or via `-e APP_DOMAIN=...` in `docker run`. The verification file will be served automatically.
   * **Without Docker**: Set this variable **before running the build step** (e.g., `APP_DOMAIN=... pnpm run build`) so it is embedded into the app at compile time.
2. If you are using a reverse proxy (e.g., Nginx, Cloudflare Tunnels, Caddy), ensure your proxy is configured to pass requests for `/.well-known/web-app-origin-association` through to the container, as some proxies block dotfile paths by default.
