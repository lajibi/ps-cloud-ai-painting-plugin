# Contributing

Thank you for helping improve PS Cloud AI Painting Plugin.

## Before you start

- Search existing issues before opening a new one.
- Keep bug reports free of API keys, private artwork, personal file paths, and provider billing details.
- Use a small synthetic or publicly shareable test image when reproduction needs an image.
- For security vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Local development

Requirements:

- Node.js 20 or later
- Photoshop 2026 / version 27 or later for host testing
- Adobe UXP Developer Tool

```bash
npm ci
npm run check
```

Load `dist/manifest.json` with UXP Developer Tool after a successful build.

## Pull requests

1. Create a focused branch from `main`.
2. Keep the change limited to one bug or feature where practical.
3. Add or update tests for changed behavior.
4. Run `npm run check`.
5. Describe the user-facing effect, test evidence, and any Photoshop host testing performed.

Do not commit:

- API keys, tokens, cookies, or credentials of any kind
- `.env` files, logs, local preferences, screenshots containing private artwork, or generated build packages
- copied code, prompts, or assets without a compatible license and attribution

## Provider changes

Provider integrations must:

- use an official or explicitly authorized API;
- declare only the minimum required network domains in the UXP manifest;
- keep credentials in UXP Secure Storage;
- provide mocked tests that do not consume real credits;
- clearly disclose what image and prompt data leaves Photoshop.

Midjourney browser/Discord automation and unverified third-party automation are out of scope.

## UI changes

The panel must remain usable at narrow Photoshop panel widths. Preserve:

- one bounded main scroll region;
- a visible status and action area;
- explicit heights and colors for UXP text fields;
- clear separation between preview, save, regenerate, and PSD import actions;
- keyboard focus and readable labels.

Test UI changes at approximately 320×420, 340×760, and 380×820.

By submitting a contribution, you agree that it may be distributed under the project's MIT License.
