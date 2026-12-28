# HIPS for Pi

[HIPS](https://hips.com) is an AI inference marketplace on a distributed GPU network. This package adds it to Pi as a model provider.

## Install

Not published yet. The install command comes with the first release.

Create your API key at <https://console.hips.com/keys>. Set it as `HIPS_API_KEY`, or run `/login` in Pi and pick HIPS.

```sh
pi --model hips/deepseek-v4.1-flash
```

## What you get

- Open-weight chat models with tool use, their context limits and their prices
- Thinking levels per model

## What it sends

- Your requests to `https://ai.hips.com/v1`, with your HIPS API key.
- Requests run in the Certified pool, with fallback off. See [Security at HIPS](https://hips.com/docs/security).
- The package itself sends no telemetry.

Docs: <https://hips.com/docs>. MIT license.
