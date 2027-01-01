# HIPS for Pi

[HIPS](https://hips.com) is an AI inference marketplace on a distributed GPU network. This package adds it to Pi as a model provider.

## Install

```sh
pi install npm:@hips-ai/pi-provider-hips
```

Create your API key at <https://console.hips.com/keys>. Set it as `HIPS_API_KEY`, or run `/login` in Pi and pick HIPS.

```sh
pi --model hips/deepseek-v4.1-flash
```

## What you get

- Every chat model on HIPS with tool use, open-weight and proprietary, with context limits and prices
- Thinking levels per model
- New models and prices at start, without an update
- Image models to make and edit pictures from Pi's codemode, billed per image

## What it sends

- Your requests to `https://ai.hips.com`, with your HIPS API key.
- At start, a read of `https://hips.com/api/models`, without your key, unless Pi is offline. If it fails, the list in the package is used.
- Models with a Certified pool run in it, with fallback off. Proprietary models run on their maker's terms. See [Security at HIPS](https://hips.com/docs/security).
- The package itself sends no telemetry.

Docs: <https://hips.com/docs>. MIT license.
