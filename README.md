# HIPS for Pi

[HIPS](https://hips.com) is an AI inference marketplace on a distributed GPU network. This package adds it to Pi as a model provider.

## Install

Not published yet. The install command comes with the first release.

Create your API key at <https://console.hips.com/keys>. Set it as `HIPS_API_KEY`, or run `/login` in Pi and pick HIPS.

```sh
pi --model hips/deepseek-v4.1-flash
```

## What you get

- Every chat model on HIPS with tool use, open-weight and proprietary, with context limits and prices
- Thinking levels per model
- Image models to make and edit pictures from Pi's codemode, billed per image

## What it sends

- Your requests to `https://ai.hips.com`, with your HIPS API key.
- Models with a Certified pool run in it, with fallback off. Proprietary models run on their maker's terms. See [Security at HIPS](https://hips.com/docs/security).
- The package itself sends no telemetry.

Docs: <https://hips.com/docs>. MIT license.
