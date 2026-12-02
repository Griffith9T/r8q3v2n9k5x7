# NANA TV CCloud Source

A Hibiki-compatible source extension for the NANA TV Android app.

## Add to NANA TV

Add this repository in **Sources → Repositories**:

\`\`\`
https://raw.githubusercontent.com/Griffith9T/r8q3v2n9k5x7/main/repository/index.json
\`\`\`

## Playback metadata in 1.4.2

- The provider identity remains `CCloud` in `playerName`.
- The API's original resolution is kept unchanged in `quality` (for example `1080p`); the source no longer appends a made-up fallback server label such as `Stream`.

## Playback changes in 1.4.0

- CCloud catalogue calls go directly to the CCloud API hosts through NANA TV's native extension HTTP bridge. Browser CORS does not apply to this native request path.
- Video URLs are no longer wrapped in the external \`workers.dev/proxy?url=\` endpoint. That wrapper could break relative HLS playlist references unless the Worker rewrote every URI and forwarded byte ranges correctly.
- Direct URLs and media types are returned to NANA TV. On Android, NANA TV's internal stream proxy can pass Range requests and redirects for the browser player; CCloud links are also routed to the native Media3 player for better device codec compatibility.
- HLS and DASH are classified separately; progressive media containers (including MKV/WebM) use Hibiki's `DIRECT_MP4` link type. NANA TV infers the actual container MIME type from the URL for native Android playback. Non-media/download links are not offered as playable links.

The source still uses the primary CCloud API host and the two fallback hosts that appear in the public CCloud Android client's \`BaseRepository.kt\`.

## Important limitations

- The CCloud API backend and CDN are third-party services. Their availability, usage permissions, stream origins and codec profile cannot be verified from this source repository alone.
- No transcoding is performed. Media3 selects device-supported decoders, but if the upstream stream uses an unsupported codec/profile, the source must provide another rendition or the service operator must transcode it.
- HTTP CDN hosts may still be blocked by Android cleartext network policy. Only add a specific hostname to the APK allowlist after observing it in a real API response and checking that it is an authorized media host.
- The source does not include embed-page extraction or DRM/paywall bypass.

## Development

\`\`\`bash
node --check extensions/v8q2m9.js
node scripts/test-source.mjs
\`\`\`
