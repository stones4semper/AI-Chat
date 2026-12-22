# StoneContext AI Web: chat, source projects and local memory

## Run locally

1. Start your own Ollama server and install at least one model using Ollama. The app does not automatically download or install a model.
2. From the `web` folder run `npm ci`, then `npm run dev`. Open the URL printed by Vite.
3. For a production preview, run `npm run build` and `npm run preview`. Both Vite servers proxy the local provider requests and securely handle cloud API keys through the local server middleware. See PROVIDERS.md. A hosted static build needs an appropriate server-side proxy instead; don't expose your unauthenticated Ollama port to the internet.

Choose a model by its exact installed name and tag. The app checks the actual model list and does not substitute an invented model. A missing model in an existing conversation is flagged instead of silently changing its identity. The chat supports Markdown fenced source and terminal command blocks: each has its own copy button, which copies code and whitespace rather than the whole answer. Generated HTML is shown as escaped source, not inserted into the application DOM.

## Generate a project

Type a description in the normal composer, then choose **Build source project**, or enter `/project <description>`. You can also open the builder with a blank prompt. Select an installed coding model, write or edit the request, then click **Generate source files**. Example: “Create a three-page company profile site with Home, About and Contact HTML pages, a shared stylesheet and README instructions.”

The app asks the selected local or cloud model for a complete JSON project manifest; it validates every file path, detects duplicate/case collisions and file-directory conflicts, caps the result to 48 text files, 256 KiB each and 2 MiB overall, and retains only the last valid completed result. It rejects malformed/partial JSON, unsafe paths and invalid Unicode. If the model fails to follow the format, shorten the request, try the Retry/Generate again action, or use a capable installed model. You can stop generation. No invalid or partial archive is produced.

Preview the list/tree paths and select each file to inspect and individually copy it. Click **Download ZIP** to create a standard uncompressed ZIP in your browser. The download contains the generated project folder with exactly the validated files. Generated source is not executed, compiled, installed, deployed, or tested by the browser. A ZIP is not proof that generated software builds; review dependencies and run tests locally before using it. There is no backend command execution in the web app.

Unsaved builder output remains available only for the current session. Save project to memory to retain the source, notes, decisions, progress and associated chats in IndexedDB. The standard ZIP remains an independent source backup. Chat history remains stored locally when storage is available. If browser storage is full/disabled or history cannot be read, the UI shows a warning.

## Verification

```bash
npm run build
node --test tests/*.test.ts
```

Regression tests use exact model identifiers, streaming parsing, valid and malformed manifests, file limits, path traversal and collisions, ZIP header/CRC roundtrip, and verbatim copy behavior. A synthetic Ollama HTTP fixture validates project generation through the Vite production-preview proxy; the resulting archive passes an independent `unzip -t`. No real model was pulled or run in the test environment.

For live testing, use installed Ollama models on your own machine. The response quality and JSON support depend on the selected model.

An actual headless Chromium/Playwright smoke run also passed against the production preview and mock local Ollama: opened the builder, generated four files, selected About, copied exact file content, downloaded the ZIP, and verified independent archive integrity. Regular chat copied the shell and PHP blocks individually (including the shell comment); no browser page errors occurred.

To repeat the optional UI test, use a separate test environment where port 11434 is **not** occupied by your real Ollama server. Install Playwright and a compatible Chromium browser in a temporary tooling directory or as a separate development tool. Start `node tests/mock-ollama.mjs`, then `npm run preview -- --host 127.0.0.1 --port 4180` in another terminal. Run:

```bash
# Set PLAYWRIGHT_MODULE to the installed Playwright JS module path if not in this project's dependencies.
# Optionally set CHROMIUM_EXECUTABLE to the standalone Chromium executable.
node tests/browser-smoke.mjs
unzip -t ai-chat-smoke-download.zip
```

The smoke test uses synthetic data only. Stop the mock server before restarting the real Ollama server.

The model dropdown is anchored to its trigger in a document-level overlay so chat cards cannot obscure it. It stays inside the viewport, scrolls long lists, and closes on Escape/outside click. The smoke test checks the lower model entry with browser hit-testing over existing assistant messages, changes the active model, and verifies bounds at 420×800.


## Project memory, preview and edits

Open **Build source project**, generate or open a saved project, enter a project name, notes, decisions and progress, and select **Save project to memory**. Saved projects remain on this browser profile (not synchronized, not external ChatGPT history). Store limits: 25 projects, 5 source checkpoints per project, 32 MiB overall. If full, explicitly delete an unneeded checkpoint or project. Browser clearing and private mode may remove all records; download ZIPs for backups.

Choose an HTML file under **Static website preview**. The generated HTML is reconstructed and shown in an isolated sandboxed frame with no scripts, network, forms or external navigation. Local linked CSS is supported. Dynamic JS, PHP and backend applications cannot run in this preview.

Select a file and choose **Edit selected file**, then **Apply edit and checkpoint** for a durable validated change. To request a model-assisted repair, describe the issue for the selected file and choose **Propose file repair**. Review the replacement and apply or discard; code is not executed or tested. Selected-file context is sent only as requested, optionally include all current source by checking the project context box; cloud requests have separate confirmation. Restore an earlier saved checkpoint or explicitly delete checkpoints if space is needed. The complete ZIP always uses the currently validated project source.

Choose the **book icon (Open project memory)** in the composer, search for a project name or conversation topic, select bounded snippets, and attach the exact selected context to the next prompt. A cloud provider requires an additional confirmation before sending this recalled material. The model doesn't automatically see every stored conversation or any external ChatGPT messages.

## Chat-first workspace redesign

Use **New conversation** for a standalone chat, or the **+** next to Projects to create a named local conversation group. Each group can contain multiple conversations; use the plus beside a folder name to add one. The sidebar search filters project names, conversation titles and recent message text; use the row ellipsis to pin, rename, move, archive or remove metadata. Removing a group keeps its conversations in Recents; archiving hides it until you expand Archived projects (or search). Groups live in local browser storage independently of source project memory. Group membership alone does not send other chats or files to a model. Use the explicit Project memory recall or source context controls to share additional context. This web version has no direct access to local folders or unrestricted shell.

The conversation ellipsis opens a floating context menu with Pin, Rename, Move to project, Archive/Restore and Delete. Archived conversations are hidden from normal groups and Recents; expand Archived conversations to open or restore them. Removing a project group does not delete its chats. Delete asks for confirmation. Lock hides the chat from Recents, project lists, general search, bookmarks and automatic memory recall, including memory projects associated with that chat. It preserves chat text, project association and prior pin/archive flags. Expand Locked chats under Projects to open or unlock. This is convenience-only visibility, not password protection or encryption.
