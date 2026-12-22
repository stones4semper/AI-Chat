# StoneContext AI · Independent desktop application

A local-first Tauri 2 desktop workspace using React, TypeScript and Rust, with selectable local Ollama and LM Studio plus optional cloud OpenAI, Claude/Anthropic and DeepSeek. The browser edition is separate. No cloud account is needed for local chat.

## Install and start on Linux

Install the normal Tauri 2 system prerequisites for your distribution (including WebKitGTK 4.1/GTK development libraries, Rust, a current Node.js/npm), and run Ollama locally. See the official Tauri prerequisites: https://v2.tauri.app/start/prerequisites/.

From the desktop directory:
```bash
npm ci
npm run tauri dev
```

### Provider setup

- Ollama: start Ollama and load/install a model. The app discovers exact tags at `http://127.0.0.1:11434/api/tags`.
- LM Studio: enable its Developer local server on default port 1234, with a model available; discovery uses `http://127.0.0.1:1234/v1/models`. This edition assumes the loopback server does not require an API key.
- OpenAI, Claude/Anthropic, DeepSeek: choose Provider settings, enter each provider's own API key, then select the provider and refresh the model catalog. This is the ordinary provider API; a chat subscription alone may not include an API key or API usage balance. Cloud discovery and chat use only the official HTTPS API endpoints. No custom URL or provider fallback. Ollama known remote/cloud tags and remote metadata are excluded. Local mode only contacts loopback, but you remain responsible for the local server configuration (a custom/server-side proxy could forward requests).
- Exact returned model identifiers are listed, including tags. Some catalog models are not text-chat compatible; if the provider rejects a model, choose a different listed text-chat model. A refreshed catalog expires inside the native request path after two minutes, and errors invalidate it. No provider keys or live cloud calls are used in tests.
- API keys are written to native process memory only, never to browser storage, plaintext files, or settings outputs. They are cleared when removed or when the process exits. This is session-only, not an OS credential vault. OS-level memory access can still expose secrets.
- Switching local models/providers preserves the conversation and selected workspace. Switching to a cloud provider with context offers Continue with history, Start new thread, or Cancel. Starting fresh archives the old thread in memory (Threads menu) while keeping the workspace selected. Chat/build use a bounded recent history and build mode includes workspace file names and native audit progress; previous attachment bodies are not automatically resent. Only the currently explicitly selected attachment content is included. Every cloud chat/build request has its own native dialog, separate from workspace permissions. The dialog names the provider, exact model, endpoint, text message count/size, and warns about possible project-context/data transfer and API charges. Cloud responses are capped at 8,192 output tokens per request; input charges and model pricing vary. No implicit fallback or paid retry.
- Build plan asks the selected model for JSON and still validates drafts locally; JSON enforcement varies with provider/model. Invalid, refused or truncated structured plans are not applied.

Official API references: [Ollama](https://docs.ollama.com/api/tags), [LM Studio](https://lmstudio.ai/docs/developer/openai-compat), [OpenAI](https://developers.openai.com/api/reference/resources/models/methods/list), [Claude](https://platform.claude.com/docs/en/api/models/list), [DeepSeek](https://api-docs.deepseek.com/api/list-models/).

To create a release package with your platform's required dependencies and any signing setup:
```bash
npm run tauri build
```

Linux-first. The Rust core and Linux native build are checked in the development environment; macOS/Windows packaging/signing and platform GUI behavior need local verification. Windows command execution is intentionally disabled in this initial version.

## Workflow

1. Select a specific local project folder using the native system dialog. The app does not accept an AI-supplied project root.
2. Choose a provider and a discovered model by its exact name/tag. Chat mode renders Markdown and per-block copy controls. For project creation, switch to Build plan and describe the desired software.
3. The model returns a small structured proposal (files and finite command identifiers). It is only a proposal, not an executed project. Choose a draft, inspect the before and after panels, and approve the specific change. Existing files are not implicitly shared with the model; use **Attach to chat** to include the selected editor contents in the next message.
4. Use the approved terminal to review the precise command, arguments and working directory, then launch it. It supports only standardized npm install/ci/build/test/lint/dev, Cargo check/build/test (offline), Python pytest and Python localhost static preview operations. Npm install/ci pass `--ignore-scripts`; this is not an absolute security guarantee.
5. View output, exit status and stop a tracked process. For a website, start an approved localhost development server and enter its exact numeric loopback URL (e.g. `http://127.0.0.1:8765/`). Approve opening that URL in your system browser. This is not automated browser testing.

### Permission modes

- **Ask every time** is the default. Native dialogs independently require approval for writing and running a specific proposed command.
- **Scoped session** is chosen and approved by the person using the app, lasts at most 30 minutes, and is scoped to the current project. It permits a bounded set of routine source/document writes and ordinary build/check/test/lint operations without a second native prompt. The app still shows the proposed actions. The user may explicitly apply the eligible drafts as one batch. Large reductions, empty replacement contents, sensitive/build/config/dependency files, package installation, starting dev servers and opening the browser always require separate native approval or are blocked. Switching the workspace and revoking the grant end it. The model cannot grant permissions or edit the permission policy.
- The latest 32 existing-file before/after revisions are retained in memory for the selected workspace session. Use Permission history to restore a previous version, which requires separate native confirmation and refuses to overwrite a file that changed after the applied edit. New files are not automatically deleted. The audit is in memory and not durable; it records selected workspace, session changes, write/restore results and command starts/stop requests. The terminal shows actual exit status.

### Security and limits

- Workspace paths are relative, validated, checked against canonical project root, and symlink/hardlink/special files are rejected. Hidden/sensitive/generated files are excluded. Reads/writes are restricted to bounded UTF-8 text (512 KiB) and the file list is capped. No arbitrary shell input, AI-controlled command execution, privilege escalation, file deletion or workspace-external write API.
- Existing-file drafts are bound to their original contents; changed files require a fresh proposal. Writes use temporary files with atomic replacement or no-clobber creation. This reduces accidental corruption, but is not a defense against a hostile local process racing filesystem mutations.
- Commands execute as your own OS account, **not in an OS sandbox**. Approved project scripts can run code with your normal permissions, read external files or access the network. Only approve trusted projects. The runner filters inherited environment variables, caps output, bounds runtime (Cargo operations use --offline; this does not constrain scripts), tracks a single active job, and on supported Unix systems requests process-group termination. A deliberately detached process may escape tracking; no kernel sandbox is claimed. Python preview runs a fail-closed preflight rejecting a project that contains hidden/protected/generated entries, symlinks, hardlinks, special files or exceeds the scan limit. It still serves the selected directory, including files created after approval, and cannot identify every secret by its name or contents. Use a separate non-sensitive static export folder and stop after previewing.
- Local model output is untrusted: the app never auto-executes a generated plan. The structured format may fail on weaker models. In that case retry with a smaller request or another installed model. The desktop chat currently waits for a non-streamed response and supports no model-side generation cancellation. Generated project files are not claimed correct until you test them.
- The app supports exact loopback browser preview URLs only; it cannot automate real browser login, click through sites, or install system packages.
- Chat history, approvals, audit and undo records are session-only in this version.

## Verify

```bash
npm test
npm run build
cd src-tauri
cargo test --locked --no-default-features --lib
cargo test --locked --no-default-features --features provider-http --lib
cargo check --locked
```

A safe temporary npm fixture validates the actual process launcher; no generated code, real user files, or installs were used in tests. The local model and native chooser/approval interaction still need a manual test on your machine. Use the app's own output to judge generated projects, rather than relying on the model's claim that tests passed.

Provider fixtures cover model catalogs (including Claude pagination), request shapes, responses, API-key separation, cache expiry, and no-fallback endpoint maps. Native HTTP request-header tests use synthetic keys and construct requests only; no live cloud API usage.

### Durable project memory and repair
Project memory is explicit, local, searchable and exportable. Save reviewed notes, decisions, progress and optionally a bounded conversation excerpt. The private native app-data subdirectory contains an owner-only JSON file on Unix, not a credential store. Records persist across app restarts, can be searched by project name, reviewed, selected for one next request, removed, cleared or exported to a newly chosen file. Do not put secrets in notes. Nothing is imported from other chat accounts or sent silently. When explicitly selected memory crosses a cloud-provider boundary, the ordinary native cloud request approval still applies.

Build/test & repair requires the scoped 30-minute workspace session. Select one routine finite command and one to six existing files to include in the repair context, then start. A maximum of three command runs and two model repair passes uses actual native exit codes/output. Repairs cannot add files, change unselected paths, install dependencies, run model-proposed commands, or bypass routine eligibility. Stops on success, timeout, cancellation, missing approval or unsupported proposal; use session activity to review/restore prior file versions (latest 32). Repair may transmit selected file text and bounded build output to the selected model; each cloud request asks independently.

Live website preview opens a separately labeled webview without workspace permissions, restricted to the same approved numeric-loopback origin and refusing new windows (or opens the default browser). A trusted local dev server can hot reload while the editor is open. This is visual preview only, not automated browser control or a network/OS sandbox. Previewed page content can make its own network requests. Review edits in the before/after dialog and recover via session rollback.

### Chat attachments and optional project editor
The composer paperclip opens the system file chooser. Select up to five UTF-8 source/text files (48 KiB each and 96 KiB combined); remove unwanted attachments before Send. The file bodies are included only in your explicitly selected next request, not automatically resent as prior attachment contents. Cloud sends still require native consent. Binary PDF, images, archives and protected credential files are not accepted by this text-only desktop attachment flow. Select a project file, open a generated draft with Edit, or click Editor in the chat toolbar to open the optional right panel; close it to focus on chat.

### Redesigned project and conversation workspace
The desktop now opens to a conversation-first workspace. The narrow independently scrolling sidebar holds named projects, nested conversations, general conversations and a compact recent list. Create a project by naming it, selecting an initial source folder with the native picker, and confirming access when creating the project. Reopening a saved project or its conversation repeats native folder selection and confirmation; saved metadata never grants access. Project row actions can move, rename or remove metadata (not project files); project details contain scope permissions, activity and rollback.
The local native private app-data folder now also holds a bounded project and conversation history (up to 150 records, recent 60 text messages per thread), separate from curated project memory. It saves project names/folder paths and chat text, never separate raw selected attachment bodies, plan file bodies, draft input or API keys. Clear it from Settings. This local history is not encrypted, so do not type secrets into chats. Nothing is sent automatically on reopening a saved conversation.
The composer owns mode (chat/build), model and provider selection, attachments and a contextual Action menu. Build proposals still require review. File editor, scoped preview and command review appear only when selected; build/test/repair remains limited to a granted routine session and selected files. Permission history and rollback are under Project details. No OS sandbox or unrestricted shell was added.

A project may store up to 12 additional source-folder associations from its local settings. These are organizational paths, not authority: the native backend keeps exactly one working folder, and a switch asks the user to choose and confirm the target again, revoking the previous session scope. Remove an inactive secondary association with a clear warning that its local chat records are removed, never the real files. The primary folder remains the project anchor; remove the project metadata if you no longer want it. Project pin and archived-chat state persist locally.

Conversation actions appear in each conversation row's ellipsis (hover or keyboard focus): pin/unpin, rename, move between projects or general chat, archive/restore, and delete with confirmation. Pin and title persist in local history. Moving transfers conversation text only; pending file proposals, selected attachments and unsent drafts are detached. Moving does not grant folder access; reopening a project conversation still requires the native folder grant. Deleting or archiving a conversation never deletes project files or curated memories.
Lock is a local organizational privacy flag, **not** password protection or encryption. Locking removes the conversation from normal and pinned lists, recents and search; the separately expandable Locked chats section is the only ordinary navigation path to it. Unlock restores the existing project association. Local conversation storage remains readable by the device's owner.

### System assistant (contextual composer mode)
Open the composer mode menu → System assistant. A model may propose only typed tasks from the finite native catalog. Browse system tasks directly even without a connected model. Every executable system task shows the fixed operation and asks a separate native approval, regardless of any project routine-session permission. There is no arbitrary system shell, script execution, password field, silent sudo, automatic approval, or exploit/security-tool execution.

- Debian and Ubuntu: locally check package installation, root filesystem usage/memory totals, fixed service status; install curated packages (Apache, PHP and PHP/MySQL connector, MariaDB, Debian default MySQL-compatible server, Git, distribution Node/npm, Python, Firefox ESR if available, Gedit, VLC). Package commands use APT with unauthenticated/insecure repositories disabled and no automatic confirmation. Review the configured package sources and APT dependency prompt in the external terminal. Package maintainer scripts may start/configure services; the explicit Apache/MariaDB start task is separately approved and does not enable boot startup. Software launch tasks use fixed executable paths and report only launch requested.
- VS Code: Debian/Ubuntu update checks the installed `code` package and official Microsoft HTTPS APT candidate from existing configured sources, then runs only approved `apt-get install --only-upgrade -- code` with no new repositories. Windows may check/update the installed exact `Microsoft.VisualStudioCode` ID through the protected DesktopAppInstaller WinGet executable if accessible (new console, exact winget source, no force or auto agreement); if inaccessible the UI gives manual guidance. macOS may check/update an installed `visual-studio-code` cask if standard Homebrew path is verified, through a fixed Terminal.app request (OS automation confirmation may appear). Save work before updates; no forced application shutdown. Other Windows/macOS admin actions remain manual guidance, not native execution. 
- Android Studio: official platform installation guide only. Android virtual devices: detect the existing emulator in standard Android SDK paths; read-only list via `-list-avds`; explicitly select one validated existing AVD name and confirm native launch. Reports startup requested, not boot readiness. No physical phone or ADB control. ADB, emulator automation, and app deployment/testing on real devices are not implemented in this system adapter.
- Cron: guidance/planning only, no crontab modification. Project build/test: existing bounded build plan, per-file review/checkpoints, approved finite project commands; routine session supports a maximum of three command runs/two repair attempts using actual exit status and selected routine files. Package installation/repository changes are separate approvals; no unrestricted shell, no general OS-level sandbox.
- Local diagnostic result messages remain local history (a persistent local-only flag stops automatic inclusion in provider requests). To discuss one, deliberately choose Discuss result, review the text and send it. Every cloud request still needs native approval.

No installation, service change, emulator boot, live provider request, or real OS-administration action was executed during development testing. Mock-native browser checks and JavaScript regressions validate interactions; the Rust adapter includes non-mutating pure command/validation tests, but native compilation and actual Windows/macOS execution require verification on those platforms.

### Auto conversation routing (default)
Use one composer for ordinary answers, local project work, and supported system tasks. Every outgoing message is semantically routed by the selected model through a strict, validated response shape; the app never treats keywords, quoted code or a shortcut click as authorization to execute. Ordinary questions answered in Chat even immediately after choosing a Build/System shortcut. Shortcuts are one-request hints and reset to Auto on send, and manual catalog/editor/terminal buttons remain available for explicit review.

- **Chat / clarify:** the model supplies a normal answer or a clarifying question. No project/OS commands are invoked.
- **Build:** a validated build intent starts a second bounded planning request with the existing reviewed workspace context. If no working folder is granted, choose an existing named project or create one from the contextual prompt; the native folder selection and access confirmation occur before the original conversation continues. Project filenames/audit context are not added to the initial routing request. On cloud providers the initial request and second request each require the existing native cloud approval. A denied grant or cancelled cloud request produces no file edits or commands.
- **System:** a validated plan may contain only finite supported task IDs. Each proposed action still needs individual review and native confirmation. No new automatic privilege escalation, arbitrary shell, unapproved installs or exploit execution. Local-only diagnostic output does not reenter the model history without deliberate user inclusion.
- Invalid or unsupported routing results fail closed and display an explanation without taking action. Models must support the requested structured response; behavior can vary across models. A manual shortcut hints at the next request but does not override the actual meaning of the latest message.
- Existing scoped project file-review, finite commands and bounded repair loop remain unchanged. They are contextual follow-up controls, not automatically executed by the router.

Auto routing and folder continuation were verified using tests and synthetic model/native IPC responses against the real React app. No live model call, actual software install, privileged command, or native folder mutation was performed during verification.

### Written deliverables and optional real media generation
StoneContext asks the selected chat model to wrap finished written deliverables in typed Markdown fences (for example ```artifact:story, ```artifact:email or ```artifact:script). The app parses complete allowlisted artifact blocks into separate plain-text cards, preserves ordinary Markdown/code blocks, and copies the exact artifact body. Incomplete artifact blocks have no copy/save button until completed; arbitrary HTML is never executed. Save uses an explicit native choose-file dialog, creates a new .txt only, and refuses to overwrite existing files. Model output may vary; plain prose remains safe.

Auto may propose a media request; review the text and select an actual supported model before sending anything. The contextual Generate media shortcut opens the same review dialog.
- **Speech narration:** local Ollama only, from installed exact models that explicitly report `speech` via `/api/show`. Native loopback `/v1/audio/speech` requests bounded 24 kHz 16-bit PCM, converts the completed actual bytes to a standard WAV, and displays a real audio player. Ollama speech was documented for Apple Silicon macOS; other platforms are dependent on the installed runtime's actual capability and may not support it. No auto pull or model install, no music synthesis. Reference: https://docs.ollama.com/capabilities/speech
- **Images:** optional configured OpenAI API key only. Native model catalog must list an exact documented GPT Image 2.6/2.5 Sunburst or Flare model. Each individually approved API request generates one 1024 × 1024 low-quality PNG via official /v1/images/generations, may incur billing, and sends only reviewed prompt (not project context or conversation history). No fallback, retry, untrusted URL, SVG or script execution. Reference: https://developers.openai.com/api/docs/guides/image-generation
- **Video and music:** no supported generation adapter in this edition. The UI explains that no video was created; scripts, prompts and storyboards are supported as written content instead. No retired speech/video endpoints or untrusted local workflow execution.
- Generated media files are real binary output in up to four in-memory session records; use explicit Save to create a new WAV/PNG via native file chooser. They are not automatically persisted as binary chat history and disappear on exit or eviction. Text chat history keeps only ordinary response/proposal text; generated bytes are not sent back to models.

No live Ollama/paid API calls or model downloads were made in development; browser smoke used explicit binary fixtures to test UI rendering, review gating, and unsupported capability behavior. Native build/runtime validation remains required on the user's own supported platform; the source includes strict native capability and binary validation tests.
