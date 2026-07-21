# Photoshop 2026 Host Regression Checklist

Use this checklist before publishing a release. Record the plugin commit, Photoshop version, UXP version, operating system, and provider/model used. Never attach real credentials or private artwork.

## Installation and persistence

- [ ] `npm run check` passes from a clean install.
- [ ] UXP Developer Tool validates and loads `dist/manifest.json`.
- [ ] The panel opens from Photoshop's Plugins menu without a blank or black frame.
- [ ] The panel is usable at 320×420, 340×760, and 380×820.
- [ ] There is one reachable main scroll region and the bottom actions are never covered.
- [ ] Settings and result dialogs cover the workspace correctly and have their own bounded content.
- [ ] Reloading the development plugin does not lose ordinary preferences.
- [ ] Restarting Photoshop preserves credentials, provider, auto-import, and custom presets.
- [ ] Manifest network permissions contain only documented provider origins.

## Canvas input

- [ ] Generating with no open document shows an actionable message and creates no layer.
- [ ] Current-layer input captures the active layer without changing its pixels or name.
- [ ] Visible-composite input captures the rendered document without changing visibility.
- [ ] A rectangular selection limits the result to the original bounds.
- [ ] A feathered selection is restored as a grayscale user mask.
- [ ] Transparent layers are captured without invalid bounds or crashes.
- [ ] Layers that extend outside the canvas are clipped safely during capture and written back at the correct coordinates.
- [ ] RGB and CMYK documents at 8/16/32 bits keep their original mode and bit depth.
- [ ] A canvas above 6000px does not show persistent memory growth after image buffers are disposed.

## Reference Manager

- [ ] A local file can be added and displays filename, role, thumbnail, and dimensions.
- [ ] The current Photoshop layer can be added without crashing Photoshop.
- [ ] Layer capture clips bounds to the document and limits preview size.
- [ ] Up to four references can be reordered or removed.
- [ ] Removing a reference immediately updates the count and outgoing request.
- [ ] Provider limitations are shown before generation.
- [ ] Closing and reopening Reference Manager preserves the current in-memory list.

## Generation and import

- [ ] OpenAI uses `/v1/images/edits`, places the primary image first, and includes supported references and a same-size mask.
- [ ] Gemini uses `/v1beta/interactions` with `gemini-3.1-flash-image`.
- [ ] The optional relay uses only its manifest-approved origin and user-configured model names.
- [ ] The first click immediately shows accepted/running status and elapsed time.
- [ ] Double-clicking Generate submits only one billable request.
- [ ] Cancel aborts the request and creates no Photoshop layer.
- [ ] 401, 429, 5xx, moderation rejection, timeout, and empty-image responses show distinct actionable messages.
- [ ] Retried requests follow the configured retry limit and remain visible.
- [ ] A successful result opens a preview with clear Save, Regenerate, and Import actions.
- [ ] Clicking the preview itself does not import.
- [ ] Manual import creates one pixel layer above the source and leaves the source unchanged.
- [ ] Automatic import creates one result layer only.
- [ ] The result layer follows `AI-action-provider-preset-time` naming.
- [ ] A selection mask hides everything outside the original selection.
- [ ] The same cached result cannot be imported twice accidentally.
- [ ] Restarting the plugin can restore the latest successfully cached result.
- [ ] An interrupted in-flight task is marked interrupted on the next start, never left looking active.

## Provider matrix

Use a synthetic image for at least:

- one line-art preset on OpenAI and Gemini;
- one flat-color preset on OpenAI and Gemini;
- one rendering preset on OpenAI and Gemini;
- custom prompt mode;
- zero and four reference images;
- preview and final output modes.

Real provider tests may consume credits. Obtain authorization before running them and record only model, size, duration, outcome, and a sanitized error category.

## Release evidence

Retain safe screenshots for:

1. narrow panel at the top and bottom of its scroll range;
2. Reference Manager with four synthetic references;
3. generating, retrying, and cancelled states;
4. result preview and an imported layer;
5. a feathered selection mask;
6. one sanitized provider error.
