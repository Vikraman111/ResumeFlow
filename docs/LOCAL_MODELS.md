# Running the AI on your own laptop

A local model is free and keeps your data on your machine. ResumeFlow only uses AI for open-ended questions, so even a small model works well. The same guide is in **Settings → Run a model on your laptop**.

## Pick a model for your RAM

| RAM | Ollama model | Notes |
|---|---|---|
| 8 GB | `llama3.2:3b` or `qwen2.5:3b` | Fast; good for yes/no and short answers |
| 16 GB | `llama3.1:8b` or `qwen2.5:7b` | Recommended |
| 32 GB+ | `qwen2.5:14b` or `gemma2:27b` | Best answers, slower |

## Option A — Ollama

1. Install from https://ollama.com/download (macOS also: `brew install ollama`).
2. Download a model:
   ```bash
   ollama pull llama3.1:8b
   ```
3. **Allow browser extensions to call Ollama.** By default Ollama refuses requests from extensions (you get a 403 / "refused the request"). Set `OLLAMA_ORIGINS`, then restart Ollama:
   - macOS (then quit and reopen the Ollama app):
     ```bash
     launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"
     ```
   - Windows (PowerShell; then quit Ollama from the tray and start it again):
     ```powershell
     setx OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"
     ```
   - Linux (systemd): run `sudo systemctl edit ollama`, add the lines below, then `sudo systemctl restart ollama`:
     ```ini
     [Service]
     Environment="OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*"
     ```
   - Any OS, just for one session:
     ```bash
     OLLAMA_ORIGINS="chrome-extension://*,moz-extension://*" ollama serve
     ```
4. ResumeFlow **Settings → AI provider → Ollama** → **Load models** → pick the model → **Test connection** → **Save**.

## Option B — LM Studio

1. Install https://lmstudio.ai and download e.g. *Llama 3.1 8B Instruct* or *Qwen2.5 7B Instruct* from **Discover**.
2. In the **Developer** tab, load the model and click **Start server** (port 1234). Turn on **Enable CORS**.
3. ResumeFlow **Settings → AI provider → LM Studio** → **Load models** → **Test connection** → **Save**.

## Other servers

llama.cpp `llama-server`, Jan, vLLM, LocalAI and others expose an OpenAI-compatible API. Choose **Custom OpenAI-compatible server** and enter the base URL ending in `/v1` (for example `http://localhost:8080/v1`).

## Troubleshooting

| Message | Fix |
|---|---|
| *Cannot reach Ollama at http://localhost:11434/v1* | Ollama isn't running. Open the app or run `ollama serve`. |
| *Ollama refused the request from the extension* | Do step 3 above, then fully restart Ollama. |
| *Model "…" not found* | Click **Load models** and pick one you have, or `ollama pull <model>`. |
| *took too long to answer* | The first request loads the model into memory. Try again, or use a smaller model. |
| *did not return valid JSON* | Very small models sometimes ramble. Use a 7B/8B model or larger. |
