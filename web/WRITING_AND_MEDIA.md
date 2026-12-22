# Writing and media

StoneContext supports separate generated text drafts when a chat model follows the explicit fenced format, for example:

````text
Here is a short draft.

```artifact:email
Subject: Project update

Hi David,

The first milestone is complete.
```

You can change the greeting if needed.
````

Supported types: story, script, screenplay, email, article, letter, poem, speech, lyrics, document, prompt, report, post, other. Text inside the block appears in a distinct card. **Copy** copies only that draft and **Download** saves only its plain UTF-8 text. Incomplete model-fenced drafts cannot be copied/downloaded as completed artifacts. Standard Markdown prose and separately copyable code and terminal blocks remain unchanged. Model compliance varies; ask for an artifact block if the model emits ordinary prose. Text content is escaped and never executed as HTML or JavaScript. The original fenced response remains in conversation history.

## Generate media

Choose the image/media icon in the composer. Media creation is a separate explicit request; typing a media prompt in standard chat alone does not generate an actual file.

- **Speech:** StoneContext checks local Ollama at 127.0.0.1:11434. Only an installed model whose `/api/show` reports speech support appears. Ollama's current documented `/v1/audio/speech` endpoint generates playable WAV audio (input up to 4096 characters; output bounded). The selected model, installed Ollama version and hardware must all support speech. A text-only model, unsupported Linux version, or absent speech model cannot produce an audio file. No automatic downloads or remote fallback. See [Ollama speech](https://docs.ollama.com/capabilities/speech) and [speech API](https://docs.ollama.com/api/audio-speech).
- **Image:** GPT Image via the official OpenAI Image API requires a configured OpenAI key, supported model access, and explicit acknowledgment for every request that the prompt is sent to OpenAI and usage may be billed. One PNG per request using a fixed supported model/size/quality. No chat history, attachments or keys sent in the prompt. The API key stays on the loopback server. The generated image can be previewed/downloaded. Closing the panel aborts waiting; submitted requests may still incur provider charges. See [official image API](https://developers.openai.com/api/reference/resources/images/methods/generate).
- **Video:** not implemented. A chat model can write a storyboard/script or video prompt, but cannot supply an actual video file. A future dedicated local or cloud media adapter is required.

Generated blobs are retained only in an open media panel, not silently stored in conversation history; use Download to save files. Actual media availability is determined by the provider, hardware and account. These features were checked with synthetic provider responses; no real model was downloaded and no paid API request was made during testing.
