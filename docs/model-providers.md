# Add your model API to Girru

> You can prepare your entry and open a pull request now. Users see listed providers in Girru versions that have **Store › Model providers**; that version is not released yet.

For companies that run a hosted model API or a model router. If your API speaks the OpenAI chat completions format, you write **one manifest file and no code**. Girru's own client does the talking.

## Does it fit?

| Your API must | Detail |
|---|---|
| Use one public `https` host | No IP address, no custom port. The user's key is sent to this host only |
| Accept an API key, a sign-in, or both | Key: `Authorization: Bearer <key>`, or the key in `x-api-key` or `api-key`. Sign-in: see [Sign-in button](#sign-in-button) |
| Stream chat | `POST <baseUrl>/chat/completions` with `stream: true`, as `text/event-stream`, closed by a `finish_reason` or `data: [DONE]` |
| List models | `GET <baseUrl>/models` returning `{ "data": [{ "id": "…" }] }`, or a fixed list in the manifest |
| Answer errors with HTTP status codes | 401 or 403 wrong key, 402 no credit, 429 too many requests, 5xx your side |
| Answer from a public address | Girru refuses a host that resolves to a private or local address |
| Not redirect | Girru does not follow redirects, so a key never reaches another host |

Something missing, such as another API format? Open a [provider issue](https://github.com/Dpro-at/girru-store/issues) before writing anything. Extra code is accepted only when the API cannot work without it, and a maintainer agrees first.

If you offer an MCP server or an app instead of a model API, see the Store [README](../README.md).

## Steps

You need Git and Node.js 24. There is nothing to install.

1. Fork [Dpro-at/girru-store](https://github.com/Dpro-at/girru-store) and create a branch, for example `providers/acme-router`.
2. Copy the sample folder and name it after your permanent id:

   ```sh
   mkdir -p providers
   cp -R provider-kit/example-router providers/acme-router
   ```

3. Edit `manifest.json` (delete `signIn` if you only take keys) and replace the logo files (see [Logo](#logo)). Your folder holds nothing else.
4. Check the manifest:

   ```sh
   node provider-kit/validate.mjs providers/acme-router
   ```

5. Check your real API with a key of your own account. This makes about five small calls, which your account pays for:

   ```sh
   read -rs GIRRU_PROVIDER_TEST_KEY && export GIRRU_PROVIDER_TEST_KEY
   node provider-kit/live-check.mjs providers/acme-router
   unset GIRRU_PROVIDER_TEST_KEY
   ```

   The key stays on your computer and is never printed. **Never put a key in the pull request**, not even a test key.

   If you offer a sign-in, check it too. It prints the address of your page; open it and allow Girru:

   ```sh
   node provider-kit/live-check.mjs providers/acme-router --sign-in
   ```

6. Run `node scripts/build-index.mjs` and commit your folder with the updated `providers.json`. Do not edit any `.sig.json` file: a maintainer signs after merging.
7. Open a pull request with the provider template, and paste the output of steps 4 and 5. One provider per pull request.

## Logo

Girru shows your logo large in the Store and very small in the model picker and next to an agent's picture. One picture cannot do both well, so send each size:

| File | Exact size | Used for |
|---|---|---|
| `logo.png` | 512 x 512 px, at most 100 KB | Store card and provider page |
| `logo-small.png` | 96 x 96 px, at most 20 KB | Model picker, settings, chat, agent badge: shown at about 12 to 32 px |
| `logo-dark.png`, `logo-small-dark.png` | same sizes | Optional, both together: when your logo is hard to see on a dark background |

- PNG, not animated, transparent background. SVG is not accepted, because it can carry code.
- Use your symbol only, without the company name written out: letters cannot be read at 12 px. Draw the small one simpler if needed.
- Leave a small empty margin, and do not round the corners or add a shadow. Girru does that.
- Look at the small one at 12 px on white and on black before you send it.
- Send only a logo you own.

## The manifest

[`provider-1.schema.json`](../provider-kit/provider-1.schema.json) is the full contract, and [the sample](../provider-kit/example-router/manifest.json) is a complete example. Unknown fields are refused.

| Field | What to write |
|---|---|
| `id` | Lowercase letters, digits and hyphens, same as the folder. It can never change, because users' settings point to it |
| `name`, `summary`, `maker` | Your product name, one factual sentence, and the company that runs the API |
| `version`, `updated` | Version and date of this manifest. Raise both with every change |
| `website`, `docsUrl`, `supportUrl`, `statusUrl` | Public pages, without `?` or `#`. `statusUrl` is optional |
| `api.baseUrl` | The part before `/chat/completions`, for example `https://api.acme-router.com/v1` |
| `api.auth` | `bearer`, or `header` with the header name, plus `keyPageUrl` where users create a key |
| `api.auth.signIn` | Optional: the [sign-in button](#sign-in-button). With it, you may leave out `keyPageUrl` when users cannot use a key |
| `models` | `"source": "api"` reads your list. `"source": "manifest"` uses the `list` you write here |
| `capabilities` | What most of your chat models can do: `tools`, `imageInput`, `reasoning`. Girru does not send what you set to `false` |
| `limits` | Optional: requests per minute, and how many seconds the first piece of an answer may take |
| `privacy` | Policy and terms, where requests are processed, training on user data, days kept, and whether prompts go on to other companies. Most routers forward, so they set `forwardsToOthers: true` and link the list of those companies |
| `pricing` | `free`, `free_plan`, `usage` or `paid`, and your price page. You bill your users; Girru takes no part |
| `test.model` | A small, cheap model for step 5 |

Model ids may use letters, digits and `_ . : @ / -`, up to 80 characters. Others are left out of the list.

## Sign-in button

With `api.auth.signIn`, users click **Sign in** and allow Girru on your own page instead of pasting a key. If you offer both, Girru shows the button first and keeps the key one click away. It uses standard OAuth 2.0; there is no code to write for Girru.

| | `"flow": "browser"` | `"flow": "code"` |
|---|---|---|
| Standard | Authorization code with PKCE, `S256` | Device authorization (RFC 8628) |
| The user | Allows Girru on your page, and Girru goes on by itself | Types a short code on your page |
| You give | `authorizeUrl`, `tokenUrl` | `deviceUrl`, `pageUrl`, `tokenUrl` |

What to set up on your side:

1. Register **Girru as a public client** and put its id in `clientId`. There is no client secret: Girru is open source and runs on the user's computer, so it cannot keep one.
2. For `browser`, allow exactly this address to return to, with your own provider id: `http://127.0.0.1:53682/acme-router`. Do not allow it with another id. That keeps one provider from passing off its page as yours.
3. Show the user that they are giving access to **Girru**, and give only what chat and the model list need. List those rights in `scopes`.
4. Send a `refresh_token` and `expires_in`, so users stay signed in. You may give a new `refresh_token` each time; Girru saves it at once. Without one, users sign in again when the access ends.
5. Add `revokeUrl` (RFC 7009) if you have it. When a user removes you, Girru ends the sign-in there after a short time for Undo.

Girru sends the access as `Authorization: Bearer`, whatever `api.auth.type` says for keys. Answer 401 when it is no longer valid: Girru renews it once and then asks the user to sign in again. All sign-in addresses must be `https`, on the domain of your `website` (such as `login.acme-router.com` for `acme-router.com`), written without `?` or `#`. It must be a domain of your own, not a page on shared hosting such as `github.io`. `baseUrl` must be on that domain too, so the access only goes to the company that gave it. If a sign-in service hosts your page, use its custom domain feature. A page of another company, such as a Google or GitHub account page, is refused as an address; your own page may of course offer those buttons.

## What Girru does with it

- **Off by default.** A merged and signed provider only appears in **Store › Model providers**, without waiting for a new Girru version. Each user first sees your privacy answers and price link, then signs in or adds their own key, and turns it on.
- **Turning on sends one tiny message.** Girru checks the key or sign-in with one very short message to `test.model` (at most 16 tokens) and stops it as soon as you start to answer. The user pays for it.
- **Keys and sign-ins stay with the user.** They are stored in the user's Girru Vault, encrypted on their computer. A key only goes to the host in `baseUrl`; a sign-in goes to your token address, and the access it gives to `baseUrl`. Agents and models never see them, and Girru never sees the user's password. After the user opened the Vault once, both stay ready until Girru closes.
- **What you receive.** The conversation the user sends to your model, plus tool definitions and tool results when tools are used. Girru adds no user id, email or tracking header; the only extra header is `User-Agent: Girru`.
- **Tools stay under Girru's rules.** Your model can ask for a tool that was offered. Girru's permissions decide whether it runs.
- **Errors.** Users see a fixed message for each kind of error, never your error text.
- **Too many requests.** Answer 429 with `Retry-After` (seconds or a date). When the wait is at most 60 seconds, Girru shows it and tries again by itself, up to three times. Other errors are not repeated.
- **The manifest is only data.** It cannot run code, install or download anything.

## Review

Automatic checks run first, then a maintainer reviews by hand. Nothing is merged automatically. We check that you represent the company, that the links and privacy answers are true, that the key and the sign-in go only to your hosts, and that your live check passed. A listing is not a recommendation or a partnership.

## Later changes

- **Change something:** open an issue with the new values. The Store lets people from outside add a new folder, and a maintainer changes existing ones. A new host in `baseUrl`, a new sign-in address or another `clientId` is reviewed like a new provider, and users must agree again before their key or sign-in goes there. The same happens when a privacy answer or the price model gets worse for them: the provider pauses until each user has read the change.
- **Leave:** open an issue, and we remove the folder. Users keep their key or sign-in in their own Vault.
- **Removal by us:** we may remove a provider that stops working, gives wrong privacy answers or puts users at risk.
