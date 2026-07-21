# Security Policy

## Supported version

Security fixes are applied to the latest version on the `main` branch.

## Reporting a vulnerability

Use GitHub's **Security → Report a vulnerability** flow for this repository. Do not open a public issue for a vulnerability that could expose credentials, private images, local files, or provider accounts.

Include:

- affected version or commit;
- Photoshop and UXP versions;
- a concise reproduction using dummy credentials and non-private images;
- expected and actual behavior;
- the potential impact.

Do not send a real API key. If a real credential was exposed during testing, revoke it before reporting the problem.

## Credential handling

The plugin stores provider keys with UXP Secure Storage. The repository must never contain production credentials, personal access tokens, cookies, private keys, or relay account secrets.

The following are treated as security-sensitive changes:

- adding a network domain to `public/manifest.json`;
- changing Secure Storage behavior;
- logging request headers, images, prompts, or provider responses;
- allowing downloads or redirects from a new origin;
- changing how image data is cached on disk.

Please allow maintainers reasonable time to investigate a private report before public disclosure.
