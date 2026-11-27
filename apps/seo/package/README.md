# Marketing

Connect an existing SEO Agent account for its sites, statistics and social MCP tools. Stable app ID `seo` preserves existing data. Local catalog version 1.2.2 is not an online release.

## Connect SEO Agent

Requires the Girru host `marketingCredentials` capability. Set operator-controlled `BACKEND_URL` to the Girru backend origin. Open Marketing from its existing SEO Store entry in Girru. The Overview loads your sites; Analytics and Keywords show reports for the selected site and period. Settings manages the connection and lists available MCP tools. Callback is `/api/ext/seo/marketing/callback`. OAuth uses PKCE, expiring state and a browser nonce. Tokens are stored with the host per-user encrypted credential manager; never paste them into chat. Default access is read-only; publication is a separate consent option.

The bridge targets `https://seo-agent.net`; explicit `SEO_AGENT_ALLOW_LOCAL=true` permits a loopback development origin. New `marketing_*` tools forward to that account's MCP, including site statistics, social account listing, prepared publication and the guarded YouTube upload workflow. Tool installation does not grant agent access or publication approval. Mutations require explicit approval and host permission/feature gates. An interrupted publication is not retried automatically.

Facebook/Instagram use the SEO Agent registry publishing adapters; LinkedIn is text-only. TikTok and X publication are unavailable. YouTube retains the SEO Agent plan and quota checks. Backend capability, migration and feature activation require separate review before real use. No real publication was used to validate this integration.

## Preserved legacy keyword tools

The historical local tools and tables below remain available. Their GSC report sync is unfinished and is not the source for the new hosted SEO Agent statistics.

### Legacy keyword tracker

An app for Girru: track where your sites rank for the keywords you choose, check search results through the search APIs you add, and follow your competitors' positions.

## What it does

- **Keyword tracking**: positions over time, per device and country.
- **Search result checks**: through one of nine search APIs (Serper, SerpApi, ValueSERP, SearchApi, Serply, ScrapingAnt, ScrapingRobot, SpaceSerp, HasData). When one fails, the next one with a key is tried.
- **Competitors**: their positions for your tracked keywords.
- **Google Search Console**: connect a site with Google sign-in (read-only access). Syncing its reports is not ready yet.
- **Agent tools**: `seo_track_keyword`, `seo_analyze_serp`, `seo_research_keywords`, `seo_competitor_analysis`, `seo_get_stats`, `seo_show_rankings`. Adding the app never gives these tools to an agent by itself.

## Setup

1. Add the app from the Girru Store and start Girru again.
2. Save at least one search API key in Girru's credentials, named `<api>-api-key`, for example `serper-api-key` (https://serper.dev) or `serpapi-api-key` (https://serpapi.com).
3. Optional, for Google Search Console: create OAuth credentials (Web application) in the Google Cloud console with the Search Console API turned on, add the redirect address `<your Girru address>/api/ext/seo/oauth/google/callback`, and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `BACKEND_URL` for the backend.

## What it reaches

- The search APIs you saved a key for, with the keyword, device and country you track.
- Google sign-in and token addresses (accounts.google.com, oauth2.googleapis.com) only when you connect Search Console.
- Your search API keys in Girru's credentials, read when it calls the API.

ScrapingAnt and ScrapingRobot require Girru’s `htmlToText` host capability. Without it, these providers refuse before making a paid request. Parsed titles and snippets remain untrusted text; they must never be rendered as trusted HTML.

## Its data

Its own tables only, all named `app_seo__...`:

- `app_seo__seo_domains`: your sites
- `app_seo__seo_keywords`: tracked keywords and their history
- `app_seo__seo_scraper_jobs`: search checks
- `app_seo__seo_search_analytics`: Search Console data
- `app_seo__seo_gsc_sync_log`: Search Console syncs
- `app_seo__seo_settings`: your settings

## API

Under `/api/ext/seo/`, for signed-in users; each user sees only their own sites:
`GET/POST /domains`, `PUT/DELETE /domains/:id`, `GET/POST /keywords`, `PUT/DELETE /keywords/:id`, `POST /scrape/:id`, `POST /scrape-all`, `GET /jobs`, `GET/PUT /settings`, `GET /oauth/google/authorize`, `GET /oauth/google/callback`, `POST /oauth/google/revoke/:domain_id`.

## Licence

MIT.

## Social studio host integration

The updated Girru host embeds the registry Agent Connect studio in the existing
Marketing Social tab. Account metadata comes from the connected SEO Agent workspace
through its social-read MCP tool. Existing platform connections remain on SEO Agent;
no provider token is copied to Girru. This requires server `read:social` capability
and user consent; the historical live server may not yet expose it. No account
is silently reconnected or disconnected.

Status includes a non-secret connection identifier used by the host to isolate
local-only drafts per Girru user and OAuth connection. Publication, scheduling,
provider mutations and media upload remain disabled in this integration. The host
uses the package's editor/previews/account view, without demo fixtures. Marketing
can also be opened and pinned from My apps/the footer after installation.

Continuation: [Marketing integration handoff](../../../docs/MARKETING_HANDOFF.md).
