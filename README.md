# PS Cloud AI Painting Plugin

English | [简体中文](README.zh-CN.md)

An open-source Photoshop 2026 UXP plugin that brings AI-assisted line art cleanup, flat coloring, and style rendering into a painter's layer-based workflow.

> [!IMPORTANT]
> This is an independent, experimental project. It is not affiliated with or endorsed by Adobe, OpenAI, Google, Midjourney, or any relay provider. You bring your own API credentials and are responsible for provider fees, terms, and uploaded content.

## Highlights

- Runs as a native Photoshop UXP panel and never modifies the source layer.
- Accepts the active layer, the visible composite, and the current Photoshop selection.
- Includes 12 editable presets for line art, flat colors, and rendering styles.
- Supports a completely custom prompt without choosing a preset.
- Adds up to four reference images from local files or Photoshop layers when the selected provider supports them.
- Shows generated results before import, with optional automatic import.
- Imports the result as a new pixel layer and reapplies the selection as a layer mask.
- Supports cancellation, retry classification, task recovery, and local result caching.
- Stores credentials in UXP Secure Storage rather than source files or ordinary preferences.

## Supported providers

| Provider | Default model | Reference images | Selection mask | Notes |
| --- | --- | ---: | ---: | --- |
| OpenAI official API | `gpt-image-2` | Up to 4 | Yes | Uses the Images Edit API |
| Google Gemini official API | `gemini-3.1-flash-image` | Up to 4 | Yes | Nano Banana 2; 1K preview and up to 4K final output |
| Aixoras relay | User-configurable | No | Reapplied on import | Optional third-party relay for compatible GPT Image or Gemini models |

Midjourney automation is deliberately not included. This project will only add it if an official or explicitly authorized API becomes available.

## Requirements

- Adobe Photoshop 2026 / version 27 or later
- Adobe UXP Developer Tool for development loading
- Node.js 20 or later
- A provider API key:
  - OpenAI API key with access to `gpt-image-2`, or
  - Google AI Studio / Gemini API key, or
  - an optional compatible Aixoras relay key

A ChatGPT, Codex, or Gemini consumer subscription is not an API credential and does not include API usage for this plugin.

## Quick start

1. Clone and build the plugin:

   ```bash
   git clone https://github.com/lajibi/ps-cloud-ai-painting-plugin.git
   cd ps-cloud-ai-painting-plugin
   npm ci
   npm run build
   ```

2. Enable developer mode in Photoshop.
3. Open Adobe UXP Developer Tool, choose **Add Plugin**, and select `dist/manifest.json`.
4. Select the plugin in UXP Developer Tool and click **Load**.
5. In Photoshop, open **Plugins → PS Cloud AI Painting Plugin**.
6. Open **Settings**, choose a provider, enter its key, and validate it.

Keep UXP Developer Tool running while using a development build. The generated ZIP/CCX artifacts are development packages; public production distribution requires Adobe's normal packaging and signing process.

## Painting workflow

1. Open a Photoshop document and select the source layer.
2. Choose **Current layer** or **Visible composite**.
3. If a selection exists, decide whether to process only that area.
4. Choose an AI provider.
5. Choose one of the 12 presets, or switch to the custom-prompt workflow.
6. Optionally open Reference Manager and add up to four reference images.
7. Review the final prompt and output size, then start generation.
8. Inspect the result preview and import it as a new Photoshop layer.

The imported layer is named with the action, provider, preset, and time. Failed or cancelled jobs do not create empty layers.

## Built-in presets

| Group | Presets |
| --- | --- |
| Line art | Rough sketch cleanup, pencil-to-ink, extract line art from color |
| Flat colors | Clean general flats, Japanese animation palette, game concept base colors |
| Rendering | Japanese cel shading, anime painterly, Chinese illustration, Western concept design, cinematic realism, 3D character render |

Preset prompts remain editable. A modified prompt can be saved as a local custom preset.

## Privacy and security

The plugin has no project-operated backend. Image data is sent directly from Photoshop to the provider selected by the user.

Network permissions are restricted in the UXP manifest to:

- `https://api.openai.com`
- `https://generativelanguage.googleapis.com`
- `https://api.aixoras.com`

API keys are written to UXP Secure Storage. They are not stored in this repository, bundled into builds, or printed by the normal application flow. The repository also ignores environment files, credential files, runtime preferences, logs, build output, and packaged artifacts.

Before using a third-party relay, review its privacy policy, retention policy, pricing, and model compatibility. Selecting Aixoras means the source image and prompt are uploaded to that third party.

If a credential has ever been pasted into a chat, issue, screenshot, or log, revoke it and create a new one even if it never entered the Git repository.

## Development

```bash
npm ci
npm run check
npm run package:zip
```

Useful commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run typecheck` | Run TypeScript checks |
| `npm test` | Run the mocked unit and integration test suite |
| `npm run build` | Build the UXP plugin into `dist/` |
| `npm run check` | Type-check, test, build, and validate the package |
| `npm run package:zip` | Create local development ZIP/CCX artifacts |

The automated tests use mocked provider responses and do not consume real API credits.

## Project structure

```text
src/
  core/        Generation orchestration, presets, sizing, errors
  photoshop/   Photoshop imaging, selection, layer import, codecs
  providers/   OpenAI, Gemini, and optional Aixoras adapters
  storage/     Secure credentials, preferences, task and result cache
public/        Manifest v5 and UXP entry files
tests/         Unit and mocked integration tests
tools/         Packaging, validation, and UXP development helpers
docs/          Public development and regression notes
```

## Known limitations

- Midjourney is not implemented.
- The optional relay currently accepts only the primary image; extra references are disabled.
- Relay selection masks are reapplied during Photoshop import rather than uploaded.
- Flat-color output is a single pixel layer, not automatically separated into semantic color layers.
- Extremely unusual aspect ratios may require cover scaling and edge cropping when a provider cannot return the canvas ratio.
- A development-loaded plugin must be reloaded after Photoshop or the UXP service restarts.

## Documentation

- [UXP development notes](docs/UXP_DEVELOPMENT_NOTES.md)
- [Photoshop regression checklist](docs/PHOTOSHOP_REGRESSION.md)
- [Preset qualification checklist](docs/PRESET_QUALIFICATION.md)
- [Adobe Photoshop UXP Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps_reference/media/imaging/)
- [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation)
- [Gemini image generation guide](https://ai.google.dev/gemini-api/docs/image-generation)

## Contributing and security

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Please report vulnerabilities privately according to [SECURITY.md](SECURITY.md), and never include a real API key or private artwork in a public issue.

## License

Released under the [MIT License](LICENSE).
